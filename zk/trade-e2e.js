// The trade page in a headless browser against a local fork: quote, buy, sell the whole balance, and the auction
// panel in the order panel's place. Needs anvil at RPC and a web build made with NEXT_PUBLIC_RPC=<RPC>.
// Env: RPC, CHAIN_ID, CHROMIUM, SHOTS.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { parseAbi, parseEther } from "viem";
import { chromium } from "playwright-core";
import { RPC, client, deployer, send } from "./chain.js";

const { CHROMIUM, SHOTS = new URL("./out/shots", import.meta.url).pathname } = process.env;
mkdirSync(SHOTS, { recursive: true });
const site = new URL("../web/out", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const server = createServer((req, res) => {
  let file = join(site, new URL(req.url, "http://x").pathname);
  if (existsSync(`${file}.html`)) file = `${file}.html`;
  else if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
}).listen(0);

const record = (name) => JSON.parse(readFileSync(new URL(`../contracts/deployments/${name}.json`, import.meta.url)));
const factory = {
  address: record("1952-launch").LaunchFactory,
  abi: parseAbi([
    "struct P { uint256 lot; uint256 tick; uint256 supplyLots; uint256 reservePrice; uint256 minDepositTicks; uint256 forfeitBps; uint256 commitEnd; uint256 proveEnd; uint256 revealEnd; uint256 voidAt; }",
    "function launch(string, string, uint256, uint256, address, int24) returns (uint256, address)",
    "function launchWithAuction(string, string, uint256, uint256, address, P) returns (uint256, address, address)",
    "function count() view returns (uint256)",
    "function getLaunch(uint256) view returns ((address token, address quote, address launcher, address auction, uint256 circuitId, bytes32 netlistHash, bytes32 poolId))",
  ]),
};
const NATIVE = "0x0000000000000000000000000000000000000000";
const honest = BigInt(record("1952").honestCircuitId);
const count = () => client.readContract({ ...factory, functionName: "count" });

const open = await count();
await send(deployer, factory, "launch", ["Terminal", "TERM", 10n ** 27n, honest, NATIVE, 138180]);
const closed = await count();
const now = (await client.getBlock()).timestamp;
await send(deployer, factory, "launchWithAuction", ["Sealed", "SEAL", 10n ** 24n, honest, NATIVE, {
  lot: 10n ** 21n, tick: 10n ** 10n, supplyLots: 300n, reservePrice: 100n, minDepositTicks: 1000n, forfeitBps: 1000n,
  commitEnd: now + 3600n, proveEnd: now + 7200n, revealEnd: now + 93600n, voidAt: now + 180000n,
}]);
const { token } = await client.readContract({ ...factory, functionName: "getLaunch", args: [open] });
const erc = parseAbi(["function balanceOf(address) view returns (uint256)"]);

const me = "0x00000000000000000000000000000000000b1dde";
await client.impersonateAccount({ address: me });
await client.setBalance({ address: me, value: parseEther("1") });
const held = () => client.readContract({ address: token, abi: erc, functionName: "balanceOf", args: [me] });

const browser = await chromium.launch({ executablePath: CHROMIUM });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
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
const url = `http://127.0.0.1:${server.address().port}/trade?id=`;
await page.goto(url + open);

const order = page.getByRole("form", { name: "Order" });
await order.waitFor({ timeout: 60000 });
await page.getByLabel(/Amount \(/).fill("0.001");
await page.getByRole("button", { name: "Get quote" }).click();
await page.getByRole("region", { name: "Quote" }).waitFor();
assert.equal(await held(), 0n, "quoting signs nothing");
await page.getByRole("button", { name: "Confirm buy" }).click();
await order.getByRole("status").filter({ hasText: "Done" }).waitFor({ timeout: 30000 });
const bought = await held();
assert.ok(bought > 0n);
// the trade shows in the column and the header
await page.getByRole("region", { name: "Trades" }).getByRole("link").first().waitFor({ timeout: 60000 });
await page.screenshot({ path: `${SHOTS}/trade-desktop.png`, fullPage: true });

await page.getByRole("radio", { name: "Sell" }).check();
await page.getByRole("button", { name: "100%" }).click();
await page.waitForFunction(() => document.querySelector('form[aria-label="Order"] input[inputmode="decimal"]').value !== "");
// the field is short to read; what gets signed is still the whole balance (checked below)
assert.ok((await page.getByLabel(/Amount \(/).inputValue()).replace(/\D/g, "").replace(/^0+/, "").length <= 6);
await page.getByRole("button", { name: "Get quote" }).click();
await page.getByRole("button", { name: "Confirm sell" }).click();
await order.getByRole("status").filter({ hasText: "Done" }).waitFor({ timeout: 30000 });
assert.equal(await held(), 0n, "100% sells the whole balance");
// the sale reaches the trades column even though the price is back where it started
await page.getByRole("region", { name: "Trades" }).getByRole("link").nth(1).waitFor({ timeout: 60000 });
assert.ok(await page.getByRole("link", { name: /^Audit: 0 warnings/ }).getAttribute("href") === `/token?id=${open}`);

await page.setViewportSize({ width: 390, height: 844 });
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no sideways scroll on a phone");
await page.screenshot({ path: `${SHOTS}/trade-phone.png`, fullPage: true });

// before the pool opens the auction takes the order panel's place
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(url + closed);
await page.getByRole("heading", { name: "Bidding is open" }).waitFor({ timeout: 60000 });
assert.equal(await order.count(), 0);
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "the auction fits its column");
await page.screenshot({ path: `${SHOTS}/trade-auction.png`, fullPage: true });
// a trap rule's auction says what is wrong above the bid form, in words
const trapped = await count();
await send(deployer, factory, "launchWithAuction", ["Trap", "TRAPA", 10n ** 24n, BigInt(record("1952").trapCircuitId), NATIVE, {
  lot: 10n ** 21n, tick: 10n ** 10n, supplyLots: 300n, reservePrice: 100n, minDepositTicks: 1000n, forfeitBps: 1000n,
  commitEnd: now + 3600n, proveEnd: now + 7200n, revealEnd: now + 93600n, voidAt: now + 180000n,
}]);
await page.goto(url + trapped);
const warning = page.getByRole("alert").filter({ hasText: "to read before you bid" });
await warning.waitFor({ timeout: 60000 });
await page.getByRole("button", { name: "Commit bid" }).waitFor();
assert.match(await warning.innerText(), /fee|blocked|sell/i);
assert.ok((await warning.boundingBox()).y < (await page.getByRole("button", { name: "Commit bid" }).boundingBox()).y, "warnings sit above the form");
await page.screenshot({ path: `${SHOTS}/trade-trap-auction.png`, fullPage: true });
// the standalone auction page says the same before its form
const trapAuction = (await client.readContract({ ...factory, functionName: "getLaunch", args: [trapped] })).auction;
await page.goto(`http://127.0.0.1:${server.address().port}/auction?a=${trapAuction}`);
await warning.waitFor({ timeout: 60000 });
await page.getByRole("button", { name: "Commit bid" }).waitFor();
await page.goto(url + trapped);
await warning.waitFor({ timeout: 60000 });

// when the rule cannot be read, no new bid is offered
await page.route(`${RPC}/**`, async (route) => {
  const calls = [route.request().postDataJSON()].flat();
  if (!calls.some((c) => c.method === "eth_call" && c.params[0].data?.startsWith("0x3fc4be56"))) return route.continue();
  const answers = [await (await route.fetch()).json()].flat().map((a) => {
    const call = calls.find((c) => c.id === a.id);
    return call?.params?.[0]?.data?.startsWith("0x3fc4be56") ? { jsonrpc: "2.0", id: a.id, error: { code: 3, message: "execution reverted" } } : a;
  });
  return route.fulfill({ json: Array.isArray(route.request().postDataJSON()) ? answers : answers[0] });
});
await page.reload();
await page.getByText("could not be checked, so nothing new is offered").waitFor({ timeout: 60000 });
assert.equal(await page.getByRole("button", { name: "Commit bid" }).count(), 0);
await page.unroute(`${RPC}/**`);

// opening the page asks the wallet for nothing
const fresh = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await fresh.addInitScript(() => {
  window.asked = 0;
  window.ethereum = { request: async ({ method }) => { if (method === "eth_requestAccounts") window.asked++; return method === "eth_chainId" ? "0x7a0" : []; }, on() {}, removeListener() {} };
});
await fresh.goto(url + open);
await fresh.getByRole("form", { name: "Order" }).waitFor({ timeout: 60000 });
await fresh.waitForTimeout(1000);
assert.equal(await fresh.evaluate(() => window.asked), 0);

// the page as the user sees it, both widths and both themes, with a quote on screen
for (const theme of ["light", "dark"]) {
  for (const [width, height] of [[1440, 900], [2560, 1440]]) {
    await page.setViewportSize({ width, height });
    await page.goto(url + open);
    await page.evaluate((t) => localStorage.setItem("theme", t), theme);
    await page.reload();
    await page.getByRole("form", { name: "Order" }).waitFor({ timeout: 60000 });
    await page.getByLabel(/Amount \(/).fill("0.001");
    await page.getByRole("button", { name: "Get quote" }).click();
    await page.getByRole("region", { name: "Quote" }).waitFor();
    await page.getByText(/All \d+ lines proved/).waitFor();
    await page.getByText(/Also verified on chain/).waitFor({ timeout: 90000 });
    assert.match(await page.getByRole("region", { name: "Quote" }).innerText(), /Rule fee\s+\d/);
    await page.getByRole("region", { name: "Trades" }).getByRole("link").nth(1).waitFor({ timeout: 60000 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `no sideways scroll at ${width}`);
    await page.waitForFunction(() => !document.querySelector('form[aria-label="Order"] button[type="submit"]').disabled);
    await page.getByRole("img", { name: /^Price from/ }).waitFor();
    // trade ages are figures, not placeholders, and the token's facts are listed
    assert.match(await page.getByRole("region", { name: "Trades" }).innerText(), /\d+[smhd]/);
    await page.getByRole("region", { name: "Token info" }).getByText(/#\d+/).waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${SHOTS}/trade-${width}-${theme}.png` });
  }
}
assert.deepEqual(problems, []);
console.log("trade e2e ok", SHOTS);
await browser.close();
server.close();
process.exit(0);
