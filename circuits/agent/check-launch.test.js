import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { checkLaunch, TESTNET } from "./check-launch.js";
import { build } from "../rules/rules.js";
import { check } from "../checker/check.js";
import { card } from "../checker/card.js";

const word = (v) => BigInt(v).toString(16).padStart(64, "0");
// a chain with one launch of `bytes`, answering by function selector
function chainWith(bytes, { hash, processorImpl = 0, nIn = 18 } = {}) {
  const sha = hash ?? createHash("sha256").update(bytes).digest("hex");
  const hexed = Buffer.from(bytes).toString("hex");
  const answers = {
    "0x5930d3ce": word(1) + word(0) + word(2) + word(0) + word(1) + sha + word(3), // getLaunch
    "0xce1b1d43": word(0xaaaa), "0x7f5a7c7b": word(0x2844), "0xdc4c90d3": word(0xcccc), // processor, hook, poolManager
    "0x3fc4be56": word(32) + word(bytes.length) + hexed.padEnd(Math.ceil(hexed.length / 64) * 64, "0"), // netlist
    "0x166823eb": word(32) + word(0), // claimsOf: none
    "0x084d60f1": word(nIn) + word(4) + word(3) + word(102), // circuitInfo
  };
  globalThis.fetch = async (url, { body }) => {
    const { method, params } = JSON.parse(body);
    let result = "0x1";
    if (method === "eth_getStorageAt") result = "0x" + word(params[0].endsWith("aaaa") && params[1].startsWith("0x3608") ? processorImpl : 0);
    if (method === "eth_call") {
      const a = answers[params[0].data.slice(0, 10)];
      if (!a) return { json: async () => ({ error: { message: "revert" } }) };
      result = "0x" + a;
    }
    return { json: async () => ({ result }) };
  };
}
const run = () => checkLaunch({ launchId: "0", rpc: "x" });

test("the honest rule is ok, with every line proved", async () => {
  chainWith(build().bytes);
  const r = await run();
  assert.equal(r.verdict, "ok", r.reasons.join("; "));
  assert.ok(r.card.every((l) => l.proved));
});

test("the trap is refused with its input", async () => {
  chainWith(build(true).bytes);
  const r = await run();
  assert.equal(r.verdict, "refuse");
  assert.match(r.reasons.join(" "), /90% fee.*For example: sell/);
});

test("refused: wrong bytes, replaceable processor, unknown factory, bad id, dead node", async () => {
  chainWith(build().bytes, { hash: word(5) });
  assert.match((await run()).reasons[0], /does not match/);
  chainWith(build().bytes, { nIn: 19 });
  assert.match((await run()).reasons[0], /not the rule schema's shape/);
  chainWith(build().bytes, { processorImpl: 0xdead });
  assert.match((await run()).reasons[0], /processor can still be changed/);
  assert.match((await checkLaunch({ launchId: "0", factory: "0x" + "1".repeat(40) })).reasons[0], /not a Taurus launch factory/);
  assert.equal((await checkLaunch({ launchId: "0; rm", rpc: "x" })).verdict, "refuse");
  globalThis.fetch = async () => { throw new Error("offline"); };
  assert.match((await run()).reasons[0], /offline/);
});

test("pin count honeypot: the bytes alone look perfect, the declared shape gives it away", async () => {
  const g = (a, b) => [0, 0, 0, a, 0, 0, b];
  const net = Uint8Array.from([g(0, 0), g(20, 20), g(2, 21), g(1, 1), g(1, 1), g(1, 1)].flat());
  assert.ok(card(check(net)).every((l) => l.ok)); // why the shape has to be read from chain
  chainWith(net, { nIn: 19 });
  const r = await run();
  assert.equal(r.verdict, "refuse");
  assert.match(r.reasons[0], /not the rule schema's shape/);
});

test("MCP: lists the tool and refuses through it", () => {
  const lines = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "taurus-check", arguments: { launchId: "0", factory: "0x" + "2".repeat(40) } } },
  ];
  const out = execFileSync(process.execPath, [new URL("./mcp.js", import.meta.url).pathname], { input: lines.map((l) => JSON.stringify(l)).join("\n") + "\n" });
  const replies = String(out).trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(replies.map((r) => r.id), [1, 2, 3]);
  assert.equal(replies[1].result.tools[0].name, "taurus-check");
  assert.equal(replies[2].result.structuredContent.verdict, "refuse");
});
