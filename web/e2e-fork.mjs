// Shared by the fork runs: the built site, a client for the local fork, and a browser wallet backed by an
// account the fork impersonates. No key is involved and nothing is broadcast.
//   anvil --fork-url https://testrpc.xlayer.tech --port 8546
//   NEXT_PUBLIC_RPC=http://127.0.0.1:8546 npm run build
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { chromium } from "playwright-core";
import { createTestClient, http, parseAbi, parseEther, publicActions, walletActions } from "viem";

export const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8546";
export const SHOTS = process.env.SHOTS ?? `${homedir()}/.cache/taurus-tmp/shots`;
export const deployments = (name) => JSON.parse(readFileSync(new URL(`../contracts/deployments/${name}.json`, import.meta.url)));

const chain = { id: 1952, name: "fork", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
export const client = createTestClient({ mode: "anvil", chain, transport: http(RPC) }).extend(publicActions).extend(walletActions);

export const as = async (address) => {
  await client.impersonateAccount({ address });
  await client.setBalance({ address, value: parseEther("10") });
  return address;
};

// A fork fetches every slot from upstream the first time it is read, and the pages read every launch at once.
// Reading them here first keeps the pages inside their time limits.
async function warm() {
  const { LaunchFactory, TokenMetadata, RuleHook } = deployments("1952-launch");
  const { StateView } = deployments("1952");
  const abi = parseAbi([
    "struct Launch { address token; address quote; address launcher; address auction; uint256 circuitId; bytes32 netlistHash; bytes32 poolId; }",
    "function count() view returns (uint256)", "function getLaunch(uint256) view returns (Launch)",
    "function name() view returns (string)", "function symbol() view returns (string)",
    "function get(uint256) view returns (bool, string, bytes, string, string)",
    "function getSlot0(bytes32) view returns (uint160, int24, uint24, uint24)",
    "function pools(bytes32) view returns (uint256, uint256, uint256, address, uint64, uint8, bool)",
  ]);
  const read = (address, functionName, args = []) => client.readContract({ address, abi, functionName, args });
  const count = Number(await read(LaunchFactory, "count"));
  for (let id = 0n; id < count; id++) {
    const l = await read(LaunchFactory, "getLaunch", [id]);
    await Promise.all([read(l.token, "name"), read(l.token, "symbol"), read(TokenMetadata, "get", [id]),
      read(StateView, "getSlot0", [l.poolId]), read(RuleHook, "pools", [l.poolId])]);
  }
}

/** The built site on a free port. */
export function serve() {
  const site = new URL("./out", import.meta.url).pathname;
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
  const server = createServer((req, res) => {
    let file = join(site, new URL(req.url, "http://x").pathname);
    if (existsSync(`${file}.html`)) file = `${file}.html`;
    else if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": types[extname(file)] ?? "text/plain" }).end(readFileSync(file));
  }).listen(0);
  return server;
}

export async function start(me, limit = 330_000) {
  // never hang: a wedged node or browser must end the run
  setTimeout(() => { console.error("e2e timed out"); process.exit(1); }, limit).unref();
  mkdirSync(SHOTS, { recursive: true });
  await warm();
  const server = serve();

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.addInitScript(([rpc, me]) => {
    window.ethereum = {
      request: async ({ method, params }) => {
        if (method === "eth_requestAccounts" || method === "eth_accounts") return [me];
        const r = await (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params ?? [] }) })).json();
        if (r.error) throw Object.assign(new Error(r.error.message), r.error);
        return r.result;
      },
      on() {},
      removeListener() {},
    };
  }, [RPC, await as(me)]);
  // anvil only mines on demand. Mined from here: anvil's own interval mining on a fork can wedge the node.
  const miner = setInterval(() => client.mine({ blocks: 1 }).catch(() => {}), 1500);

  return {
    page, problems, miner,
    url: `http://127.0.0.1:${server.address().port}`,
    // on a timeout, keep what the page was saying
    appears: (what, timeout = 60_000) =>
      what.first().waitFor({ timeout }).catch(async (e) => {
        await page.screenshot({ path: `${SHOTS}/stuck.png`, fullPage: true });
        console.log("PAGE:", (await page.locator("main").innerText()).split("\n").filter((l) => !l.startsWith("e.g.")).join(" / "));
        throw e;
      }),
    stop: async () => {
      clearInterval(miner);
      await browser.close();
      server.close();
    },
  };
}
