// The auction page in a headless browser against a local fork, bidding in TestUSDT0: approve and commit in the
// UI (with an RPC that lags behind the approval), reveal, settle with settle.js, claim. Needs `npm run build`, `forge build`, anvil at RPC, and a web build made with
// NEXT_PUBLIC_RPC=<RPC>. Env: RPC, CHAIN_ID, CHROMIUM (browser binary), SHOTS (screenshot folder).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { createPublicClient, createWalletClient, http, parseAbi, parseEther, parseEventLogs, toFunctionSelector } from "viem";
import { chromium } from "playwright-core";
import { RPC, HUB, artifact, client, account, deployer, deploy, send, read } from "./chain.js";
import { StillLocked, lockedTo, roundFor, unlock } from "../web/app/auction/timelock.ts";
import { commitBid, commitmentOf, newOpening, relayAbi, revealBid } from "../web/app/auction/bidder.ts";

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

const record = (name) => JSON.parse(readFileSync(new URL(`../contracts/deployments/${name}.json`, import.meta.url)));
const { LaunchFactory } = record("1952-launch");
// the testnet stablecoin (6 decimals, anyone can mint it): a price step of 0.0001
const usd = {
  address: record("1952").TestUSDT0,
  abi: parseAbi(["function mint(address, uint256)", "function balanceOf(address) view returns (uint256)"]),
};
const LOT = 10n ** 18n, TICK = 100n, supply = 300n;
const factory = {
  address: LaunchFactory,
  abi: parseAbi([
    "struct P { uint256 lot; uint256 tick; uint256 supplyLots; uint256 reservePrice; uint256 minDepositTicks; uint256 forfeitBps; uint256 commitEnd; uint256 proveEnd; uint256 revealEnd; uint256 voidAt; }",
    "function launchWithAuction(string, string, uint256, uint256, address, P) returns (uint256, address, address)",
    "event Launched(uint256 indexed id, address indexed token, address indexed launcher, address auction, uint256 circuitId, bytes32 netlistHash)",
  ]),
};
const now = (await client.getBlock()).timestamp;
const window_ = { commitEnd: now + 3600n, proveEnd: now + 7200n, revealEnd: now + 93600n, voidAt: now + 180000n };
const terms = { lot: LOT, tick: TICK, supplyLots: supply, reservePrice: 10n, minDepositTicks: 100n, forfeitBps: 1000n, ...window_ };
const launched = await send(deployer, factory, "launchWithAuction",
  ["Sale", "SALE", 1000n * LOT, BigInt(record("1952").honestCircuitId), usd.address, terms]);
const [{ args }] = parseEventLogs({ abi: factory.abi, eventName: "Launched", logs: launched.logs });
const auction = { address: args.auction, abi: artifact("OpeningAuction.sol", "OpeningAuction").abi };
const token = { address: args.token, abi: parseAbi(["function balanceOf(address) view returns (uint256)"]) };
const fromBlock = launched.blockNumber;
// the same kind of contract, deployed by a stranger: the page must not touch it
const poseidon = await deploy("PoseidonT5.sol", "PoseidonT5");
const verifier = await deploy("ClearingVerifier.sol", "ClearingVerifier");
const fake = await deploy("OpeningAuction.sol", "OpeningAuction", [{
  token: token.address, currency: usd.address, seller: deployer.address, verifier: verifier.address,
  proverKey: `0x${"11".repeat(32)}`, ...terms,
}], { PoseidonT5: poseidon.address });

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
      if (method === "eth_requestAccounts" || method === "eth_sendTransaction") window.walletAsked = (window.walletAsked ?? 0) + 1;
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
const site_ = `http://127.0.0.1:${server.address().port}`;
await page.goto(`${site_}/auction?a=${fake.address}`);
await page.getByText("This address is not a Taurus auction.").waitFor();
assert.equal(await page.getByRole("button", { name: "Commit bid" }).count(), 0, "no bid form for a stranger's contract");
assert.equal(await page.evaluate(() => window.walletAsked ?? 0), 0, "no wallet call for a stranger's contract");
await page.goto(`${site_}/auction?a=${auction.address}`);

await page.getByRole("heading", { name: "Bidding is open" }).waitFor();
await page.getByLabel(/Highest price/).fill("0.007"); // 70 ticks; a lot is one token
await page.getByLabel(/SALE\W? to buy/).fill("120");
await page.getByLabel(/^Deposit/).fill("1");
await page.getByRole("button", { name: "Commit bid" }).click();
await page.getByText(/Bid committed and sealed to the prover/).waitFor();
await page.getByText("Bid #3").waitFor();
assert.equal(lag, 0, "the page retried past the lagging node");
await page.screenshot({ path: `${SHOTS}/commit.png`, fullPage: true });
assert.equal(await read(auction, "bidCount"), 4n);
// what the browser sent is time-locked to this auction's close: nobody can open it yet
const [sent] = (await client.getContractEvents({ address: HUB, abi: relayAbi, eventName: "Sent", fromBlock }))
  .filter((e) => e.args.from.toLowerCase() === me.toLowerCase());
assert.equal(lockedTo(sent.args.payload).round, roundFor(window_.commitEnd));
await assert.rejects(unlock(sent.args.payload, window_.commitEnd), StillLocked);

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
// token symbols sit inside direction isolates
await page.getByText(/Everyone pays 0\.006 tUSDT0 per \W?SALE/).waitFor({ timeout: 20000 });
await page.getByText(/You won 120 \W?SALE/).waitFor();
// the teaser runs the netlist on the revealed bids and must land on the price on chain
await page.getByText("Watch how the price is found").click();
await page.getByText("This auction's revealed bids").waitFor({ timeout: 30000 });
await page.getByRole("button", { name: "Show the result" }).click();
await page.getByText(/Everyone who gets something pays 0\.006 tUSDT0 per \W?SALE/).waitFor();
await page.screenshot({ path: `${SHOTS}/teaser.png`, fullPage: true });
// for someone who asked for less motion nothing plays by itself
await page.emulateMedia({ reducedMotion: "reduce" });
await page.getByRole("button", { name: /^Play/ }).waitFor({ state: "detached", timeout: 5000 });
await page.emulateMedia({ reducedMotion: "no-preference" });
await page.getByText("Watch how the price is found").click();
await page.getByRole("button", { name: "Claim bid #3" }).click();
await page.getByText("Claimed bid #3.").waitFor();
await page.screenshot({ path: `${SHOTS}/settled.png`, fullPage: true });
assert.equal(await read(token, "balanceOf", [me]), 120n * LOT);
const bid = await read(auction, "bids", [3n]);
assert.equal(bid[3], true, "claimed");
assert.equal(bid[4], commitmentOf(JSON.parse(await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith("taurus:openings:"))[1]))[0]));
assert.deepEqual(problems, []);
console.log("web e2e ok", SHOTS);
await browser.close();
server.close();
process.exit(0);
