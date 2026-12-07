#!/usr/bin/env node
// MCP server over stdio with one tool, taurus-check. Newline-delimited JSON-RPC, no dependencies.
import { createInterface } from "node:readline";
import { checkLaunch } from "./check-launch.js";

const TOOL = {
  name: "taurus-check",
  description: "Check a Taurus token launch on X Layer testnet before buying. Reads the launch's trading rule from chain, " +
    "runs it on every possible input and returns a verdict with plain-language facts. Only buy if verdict is \"ok\"; " +
    "on \"refuse\", do not buy and tell the user the reasons.",
  inputSchema: {
    type: "object",
    properties: {
      launchId: { type: "string", description: "launch id on the factory, e.g. \"0\"" },
      factory: { type: "string", description: "launch factory address; leave out for the known Taurus factory" },
    },
    required: ["launchId"],
  },
};

async function handle({ method, params }) {
  if (method === "initialize") {
    return { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "taurus-check", version: "0.1.0" } };
  }
  if (method === "ping") return {};
  if (method === "tools/list") return { tools: [TOOL] };
  if (method === "tools/call" && params?.name === TOOL.name) {
    // the RPC is never taken from the caller: a chosen node could serve a chosen rule
    const { launchId, factory } = params.arguments ?? {};
    const result = await checkLaunch({ launchId, ...(factory && { factory }) });
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: false };
  }
  throw Object.assign(new Error(`unknown method ${method}`), { code: -32601 });
}

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }) + "\n");
    continue;
  }
  if (message.id === undefined) continue; // notification
  const reply = await handle(message).then((result) => ({ result }), (e) => ({ error: { code: e.code ?? -32603, message: e.message } }));
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, ...reply }) + "\n");
}
