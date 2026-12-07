// Refute a bonded claim from the launch page, on a local fork of testnet (no key, nothing is broadcast):
// the launcher bonds "fee never rises" on the trap launch, a browser wallet refutes it and receives half.
//   anvil --fork-url https://testrpc.xlayer.tech --port 8546
//   NEXT_PUBLIC_RPC=http://127.0.0.1:8546 npm run build && node e2e-bond.mjs
// Also: a rule whose pin counts differ from the schema is refused, with nothing shown as proved.
// Env: CHROMIUM (browser binary), SHOTS (screenshot folder), LAUNCH_ID (a launch with a false claim).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { chromium } from "playwright-core";
import { createTestClient, http, parseAbi, parseEther, publicActions, walletActions } from "viem";

const RPC = "http://127.0.0.1:8546";
setTimeout(() => { console.error("e2e timed out"); process.exit(1); }, 240_000).unref();
const SHOTS = process.env.SHOTS ?? `${homedir()}/.cache/taurus-tmp/shots`;
const launchId = BigInt(process.env.LAUNCH_ID ?? 1);
mkdirSync(SHOTS, { recursive: true });
const { LaunchFactory, LaunchBond } = JSON.parse(readFileSync(new URL("../contracts/deployments/1952-launch.json", import.meta.url)));

const site = new URL("./out", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((req, res) => {
  let file = join(site, new URL(req.url, "http://x").pathname);
  if (existsSync(`${file}.html`)) file = `${file}.html`;
  else if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[extname(file)] ?? "text/plain" }).end(readFileSync(file));
}).listen(0);

const chain = { id: 1952, name: "fork", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const client = createTestClient({ mode: "anvil", chain, transport: http(RPC) }).extend(publicActions).extend(walletActions);
const abi = parseAbi([
  "struct Launch { address token; address quote; address launcher; address auction; uint256 circuitId; bytes32 netlistHash; bytes32 poolId; }",
  "function getLaunch(uint256) view returns (Launch)",
  "function post(uint256 launchId, uint8 kind, uint16 param, address currency, uint256 amount) payable returns (uint256)",
]);

const as = async (address) => {
  await client.impersonateAccount({ address });
  await client.setBalance({ address, value: parseEther("10") });
  return address;
};
const { launcher } = await client.readContract({ address: LaunchFactory, abi, functionName: "getLaunch", args: [launchId] });
const amount = parseEther("0.002");
const posted = await client.writeContract({
  account: await as(launcher), address: LaunchBond, abi, functionName: "post",
  args: [launchId, 2, 0, "0x0000000000000000000000000000000000000000", amount], value: amount,
});
await client.waitForTransactionReceipt({ hash: posted });
const me = await as("0x00000000000000000000000000000000000b1dde");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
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
  }, [RPC, me]);
  // anvil only mines on demand, and "wait a block" needs blocks. Mined from here: anvil's own interval
  // mining on a fork can wedge the whole node.
  const miner = setInterval(() => client.mine({ blocks: 1 }).catch(() => {}), 1500);
  await page.goto(`http://127.0.0.1:${server.address().port}/launch?id=${launchId}`);

  // on a timeout, keep what the page was saying
  const appears = (what, timeout) =>
    what.waitFor({ timeout }).catch(async (e) => {
      await page.screenshot({ path: `${SHOTS}/stuck.png`, fullPage: true });
      console.log("PAGE:", (await page.locator("main").innerText()).split("\n").filter((l) => !l.startsWith("e.g.")).join(" / "));
      throw e;
    });
  await appears(page.getByText("you receive half; half is burned"), 60_000);
  await page.screenshot({ path: `${SHOTS}/bond-open.png`, fullPage: true });
  const burn = "0x000000000000000000000000000000000000dEaD";
  const [before, burned] = await Promise.all([client.getBalance({ address: me }), client.getBalance({ address: burn })]);
  await page.getByRole("button", { name: "Refute" }).click();
  await appears(page.getByText(/^Refuted\./), 120_000);
  await page.screenshot({ path: `${SHOTS}/bond-refuted.png`, fullPage: true });
  const gained = (await client.getBalance({ address: me })) - before;
  console.log("refuter's balance change, after gas:", gained.toString(), "wei of a", amount.toString(), "wei bond");
  assert.equal((await client.getBalance({ address: burn })) - burned, amount / 2n, "half is burned");
  assert.ok(gained > 0n && gained <= amount / 2n, "the refuter receives the other half, less gas");
  assert.equal(await page.getByRole("button", { name: "Refute" }).count(), 0);

  // the factory refuses to create such a launch, so the wrong pin count is put into the node's answer
  clearInterval(miner);
  await page.route(`${RPC}/**`, async (route) => {
    const body = route.request().postDataJSON();
    if (body.method !== "eth_call" || !body.params[0].data.startsWith("0x084d60f1")) return route.continue(); // circuitInfo
    const response = await route.fetch();
    const reply = await response.json();
    reply.result = "0x" + (19).toString(16).padStart(64, "0") + reply.result.slice(66);
    await route.fulfill({ response, json: reply });
  });
  await page.reload();
  await appears(page.getByText("this rule's pin counts don't match the schema"), 60_000);
  assert.equal(await page.getByText("Proved:").count(), 0, "nothing is shown as proved");
  assert.equal(await page.getByRole("heading", { name: "Trade" }).count(), 0, "no trading");
  await page.screenshot({ path: `${SHOTS}/refused.png`, fullPage: true });
  assert.deepEqual(problems, []);
  console.log("bond e2e ok", SHOTS);
} finally {
  await browser.close();
  server.close();
}
