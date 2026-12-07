// The auction page in a headless browser against a local fork, bidding in TestUSDT0: approve and commit in the
// UI (with an RPC that lags behind the approval), reveal, settle with settle.js, claim. Needs `npm run build`, `forge build`, anvil at RPC, and a web build made with
// NEXT_PUBLIC_RPC=<RPC>. Env: RPC, CHAIN_ID, CHROMIUM (browser binary), SHOTS (screenshot folder).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { createPublicClient, createWalletClient, http, parseAbi, parseEther, toFunctionSelector } from "viem";
import { chromium } from "playwright-core";
import { RPC, HUB, client, account, deployer, deploy, send, read } from "./chain.js";
import { openOpening, proverPublicKey } from "../web/app/auction/seal.ts";
import { commitBid, commitmentOf, newOpening, relayAbi, revealBid, routeFor } from "../web/app/auction/bidder.ts";

const { CHROMIUM, SHOTS = new URL("./out/shots", import.meta.url).pathname } = process.env;
mkdirSync(SHOTS, { recursive: true });
const site = new URL("../web/out", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".txt": "text/plain" };
const server = createServer((req, res) => {
  let file = join(site, new URL(req.url, "http://x").pathname);
  if (existsSync(`${file}.html`)) file = `${file}.html`;
  else if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
}).listen(0);

const PROVER_SECRET = `0x${"42".repeat(32)}`;
const verifier = await deploy("ClearingVerifier.sol", "ClearingVerifier");
const poseidon = await deploy("PoseidonT5.sol", "PoseidonT5");
const LOT = 10n ** 18n, supply = 300n;
const token = await deploy("LaunchToken.sol", "LaunchToken", ["Sale", "SALE", supply * LOT, deployer.address]);
// the testnet stablecoin (6 decimals, anyone can mint it): a price step of 0.0001
const usd = {
  address: JSON.parse(readFileSync(new URL("../contracts/deployments/1952.json", import.meta.url))).TestUSDT0,
  abi: parseAbi(["function mint(address, uint256)", "function balanceOf(address) view returns (uint256)"]),
};
const TICK = 100n;
const now = (await client.getBlock()).timestamp;
const auction = await deploy("OpeningAuction.sol", "OpeningAuction", [{
  token: token.address, currency: usd.address, seller: deployer.address,
  verifier: verifier.address, proverKey: proverPublicKey(PROVER_SECRET), lot: LOT, tick: TICK, supplyLots: supply,
  reservePrice: 10n, minDepositTicks: 100n, forfeitBps: 1000n,
  commitEnd: now + 3600n, proveEnd: now + 7200n, revealEnd: now + 93600n, voidAt: now + 180000n,
}], { PoseidonT5: poseidon.address });
await send(deployer, token, "transfer", [auction.address, supply * LOT]);
const fromBlock = await client.getBlockNumber();

// three bidders using the bidder module directly
const publicClient = createPublicClient({ chain: client.chain, transport: http(RPC) });
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const others = [];
for (const [price, qty] of [[90, 100], [60, 130], [20, 200]]) {
  const who = await account();
  const clients = { client: publicClient, wallet: createWalletClient({ account: who, chain: client.chain, transport: http(RPC) }), account: who };
  const opening = newOpening(who.address, price, qty);
  await send(deployer, usd, "mint", [who.address, BigInt(price * qty) * TICK]);
  await commitBid(clients, auction.address, opening, BigInt(price * qty) * TICK, memory(), "k");
  others.push({ clients, opening, index: others.length });
}

// the fourth bidder is the browser, with a wallet backed by an unlocked account on the fork
const me = "0x00000000000000000000000000000000000b1dde";
await client.impersonateAccount({ address: me });
await client.setBalance({ address: me, value: parseEther("10") });
await send(deployer, usd, "mint", [me, 10n ** 6n]);

const browser = await chromium.launch({ executablePath: CHROMIUM });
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
// like a public RPC node that has not seen the approval yet: the first two simulations of commit revert
let lag = 2;
const commitSelector = toFunctionSelector("commit(uint256,uint256)");
await page.route(`${RPC}/**`, async (route) => {
  // the page batches its reads, so one request can hold several calls
  const hit = [route.request().postDataJSON()].flat()
    .find((c) => lag > 0 && c.method === "eth_call" && c.params[0].data?.startsWith(commitSelector));
  if (!hit) return route.continue();
  lag--;
  const answer = await (await route.fetch()).json();
  const failed = { jsonrpc: "2.0", id: hit.id, error: { code: 3, message: "execution reverted" } };
  return route.fulfill({ json: Array.isArray(answer) ? answer.map((a) => (a.id === hit.id ? failed : a)) : failed });
});
await page.goto(`http://127.0.0.1:${server.address().port}/auction?a=${auction.address}`);

await page.getByRole("heading", { name: "Bidding is open" }).waitFor();
await page.getByLabel(/Highest price/).fill("0.007"); // 70 ticks; a lot is one token
await page.getByLabel(/SALE to buy/).fill("120");
await page.getByLabel(/^Deposit/).fill("1");
await page.getByRole("button", { name: "Commit bid" }).click();
await page.getByText(/Bid committed and sealed to the prover/).waitFor();
await page.getByText("Bid #3").waitFor();
assert.equal(lag, 0, "the page retried past the lagging node");
await page.screenshot({ path: `${SHOTS}/commit.png`, fullPage: true });
assert.equal(await read(auction, "bidCount"), 4n);
// what the browser sent opens with the prover's key, and nothing on chain shows the price
const [sent] = await client.getContractEvents({ address: HUB, abi: relayAbi, eventName: "Sent", fromBlock });
const route = routeFor(client.chain.id, HUB, auction.address, sent.args.from, BigInt(sent.args.ref));
const opened = openOpening(PROVER_SECRET, route, sent.args.payload);
assert.deepEqual([opened.price, opened.qty], [70, 120]);

// the backup alone brings the bid back after the browser's storage is lost
const href = await page.getByRole("link", { name: "Download backup" }).getAttribute("href");
const backup = decodeURIComponent(href.slice(href.indexOf(",") + 1));
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.getByText("None yet.").waitFor();
await page.getByLabel("Restore a backup file").setInputFiles({ name: "bid.json", mimeType: "application/json", buffer: Buffer.from(backup) });
await page.getByRole("button", { name: "Restore", exact: true }).click();
await page.getByText("Bid #3").waitFor();
const warp = async (seconds) => { await client.increaseTime({ seconds }); await client.mine({ blocks: 1 }); };
await warp(7200);
await page.getByRole("button", { name: "Reveal bid #3" }).click({ timeout: 20000 });
await page.getByText("Revealed.", { exact: true }).waitFor();
await page.screenshot({ path: `${SHOTS}/reveal.png`, fullPage: true });
for (const b of others) await revealBid(b.clients, auction.address, b.index, b.opening);

await warp(86400);
const outsider = await account();
console.log(execFileSync("node", [new URL("./settle.js", import.meta.url).pathname, auction.address],
  { env: { ...process.env, RPC, KEY: outsider.key } }).toString().trim());

// 90 x 100 and 70 x 120 fill 220 of 300 lots; 60 takes the other 80 and sets the price
await page.getByText("Everyone pays 0.006 tUSDT0 per SALE").waitFor({ timeout: 20000 });
await page.getByText("You won 120 SALE.").waitFor();
await page.getByRole("button", { name: "Claim bid #3" }).click();
await page.getByText("Claimed bid #3.").waitFor();
await page.screenshot({ path: `${SHOTS}/settled.png`, fullPage: true });
assert.equal(await read(token, "balanceOf", [me]), 120n * LOT);
const bid = await read(auction, "bids", [3n]);
assert.equal(bid[3], true, "claimed");
assert.equal(bid[4], commitmentOf(JSON.parse(await page.evaluate(() => Object.entries(localStorage)[0][1]))[0]));
assert.deepEqual(problems, []);
console.log("web e2e ok", SHOTS);
await browser.close();
server.close();
process.exit(0);
