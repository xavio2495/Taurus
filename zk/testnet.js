// Auctions on X Layer testnet, driven from the live site with throwaway bidders.
//   node testnet.js deploy             verifier and hash library (once) and the standalone demo auction
//   node testnet.js run                bid on the demo auction, the prover settles, claim, withdraw
//   node testnet.js journey            launch through the factory, sealed bids, settle, seed the pool, claim, sell
//   node testnet.js cloud              the same, but the deployed operator prover has to settle
//   node testnet.js stall | finish     the reveal fallback, a day apart: no prover, a stranger settles
//   node testnet.js sell <token>       only the sale, for a journey that stopped there
//   node testnet.js sweep              return the bidder keys' leftover funds (done at the end of a run)
// Keys are read from files and never printed: KEY_FILE (PRIVATE_KEY=…) pays; ~/.cache/taurus-keys/ holds the
// prover secret and the bidder keys. Run broadcasts under `flock ~/.cache/taurus-keys/keyB.lock`.
// `deploy` needs `npm run build` with the kept ZKEY and `forge build`.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  createPublicClient, createWalletClient, defineChain, formatEther, getAbiItem, http, parseAbi, parseEther,
  parseEventLogs, toFunctionSelector,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { chromium } from "playwright-core";
import { proverPublicKey } from "../web/app/auction/seal.ts";
import { lockedTo, roundFor } from "../web/app/auction/timelock.ts";
import { auctionAbi, erc20Abi, relayAbi } from "../web/app/auction/bidder.ts";
import { pricePerToken, tokensOf } from "../web/app/auction/data.ts";

const RPC = process.env.RPC ?? "https://testrpc.xlayer.tech";
const SITE = process.env.SITE ?? "https://taurus-pied.vercel.app";
const EXPLORER = "https://web3.okx.com/explorer/x-layer-testnet/tx/";
const KEYS = `${homedir()}/.cache/taurus-keys`;
const record = new URL("../contracts/deployments/1952.json", import.meta.url);
const deployments = () => JSON.parse(readFileSync(record));

const chain = defineChain({ id: 1952, name: "Testnet", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const client = createPublicClient({ chain, transport: http(RPC) });
const walletFor = (account) => createWalletClient({ account, chain, transport: http(RPC) });

const keyFile = process.env.KEY_FILE ?? `${homedir()}/projects/taurus/.env`;
const key = `0x${/^(?:PRIVATE_)?KEY=["']?(?:0x)?([0-9a-fA-F]{64})/m.exec(readFileSync(keyFile, "utf8"))[1]}`;
const deployer = privateKeyToAccount(key);

// a secret that is created on first use and then kept
function kept(name) {
  const file = `${KEYS}/${name}`;
  if (!existsSync(file)) writeFileSync(file, generatePrivateKey(), { mode: 0o600 });
  return readFileSync(file, "utf8").trim();
}

async function wait(hash) {
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`failed: ${EXPLORER}${hash}`);
  return receipt;
}

async function deploy(file, name, args = [], libraries = {}) {
  const { abi, bytecode } = JSON.parse(readFileSync(new URL(`../contracts/out/${file}/${name}.json`, import.meta.url)));
  let code = bytecode.object;
  for (const refs of Object.values(bytecode.linkReferences ?? {}))
    for (const [lib, places] of Object.entries(refs))
      for (const { start } of places) code = code.slice(0, 2 + start * 2) + libraries[lib].slice(2) + code.slice(2 + start * 2 + 40);
  const { contractAddress, transactionHash } = await wait(await walletFor(deployer).deployContract({ abi, bytecode: code, args }));
  console.log(name, contractAddress, EXPLORER + transactionHash);
  return contractAddress;
}
const save = (more) => writeFileSync(record, `${JSON.stringify({ ...deployments(), ...more }, null, 2)}\n`);

const TICK = 10n ** 10n, LOT = 10n ** 6n, SUPPLY = 300n;
const erc20 = parseAbi(["function mint(address,uint256)"]);

async function deployAll() {
  if (!deployments().ClearingVerifier) save({ ClearingVerifier: await deploy("ClearingVerifier.sol", "ClearingVerifier") });
  if (!deployments().PoseidonT5) save({ PoseidonT5: await deploy("PoseidonT5.sol", "PoseidonT5") });
  const d = deployments();
  const now = (await client.getBlock()).timestamp;
  const commitEnd = now + BigInt(process.env.COMMIT_SECONDS ?? 480);
  const auction = await deploy("OpeningAuction.sol", "OpeningAuction", [{
    token: d.TestUSDT0, currency: "0x0000000000000000000000000000000000000000", seller: deployer.address,
    verifier: d.ClearingVerifier, proverKey: proverPublicKey(kept("prover.secret")), lot: LOT, tick: TICK,
    supplyLots: SUPPLY, reservePrice: 100n, minDepositTicks: 1000n, forfeitBps: 1000n,
    commitEnd, proveEnd: commitEnd + 7200n, revealEnd: commitEnd + 93600n, voidAt: commitEnd + 180000n,
  }], { PoseidonT5: d.PoseidonT5 });
  await wait(await walletFor(deployer).writeContract({ address: d.TestUSDT0, abi: erc20, functionName: "mint", args: [auction, SUPPLY * LOT] }));
  save({ OpeningAuction: auction, openingAuctionBlock: Number(await client.getBlockNumber()) - 5 });
}

// price in ticks, quantity in lots, and the public deposit in OKB
const PLAN = [[900n, 100, "0.001"], [700n, 150, "0.0012"], [600n, 120, "0.0008"]];
const bidderKeys = () => PLAN.map((_, i) => privateKeyToAccount(kept(`bidder${i}.key`)));
const shots = new URL("./out/shots/", import.meta.url).pathname;

const links = [];
const link = (what, hash) => {
  links.push(`${what} ${EXPLORER}${hash}`);
  console.log(links.at(-1));
};
// the public RPC's nodes lag each other, so a call can be estimated against a state that misses the last one
async function retry(f, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i === tries) throw e;
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
}
const send = async (what, account, call) => {
  const hash = await retry(() => walletFor(account).writeContract(call));
  const receipt = await wait(hash);
  link(what, hash);
  return receipt;
};
const until = async (time) => {
  while ((await client.getBlock()).timestamp <= time) await new Promise((r) => setTimeout(r, 10000));
};

async function fund(accounts, amount) {
  for (const b of accounts) {
    const short = parseEther(amount) - (await client.getBalance({ address: b.address }));
    if (short > 0n) await wait(await walletFor(deployer).sendTransaction({ to: b.address, value: short }));
  }
}

// a browser on the live site for one bidder; signing happens here, so no key enters the browser
async function sitePage(browser, auction, account) {
  const page = await (await browser.newContext({ viewport: { width: 900, height: 900 } })).newPage();
  await page.exposeFunction("walletRequest", async (method, params) => {
    if (method === "eth_requestAccounts" || method === "eth_accounts") return [account.address];
    if (method === "eth_chainId") return "0x7a0";
    if (method !== "eth_sendTransaction") return client.request({ method, params });
    const [tx] = params;
    const hash = await walletFor(account).sendTransaction({ to: tx.to, data: tx.data, value: BigInt(tx.value ?? 0) });
    const what = tx.to.toLowerCase() === deployments().RelayHub.toLowerCase() ? "sealed-send" : names[tx.data.slice(0, 10)] ?? "tx";
    link(what, hash);
    return hash;
  });
  await page.addInitScript(() => {
    window.ethereum = { request: ({ method, params }) => window.walletRequest(method, params ?? []), on() {}, removeListener() {} };
  });
  await page.goto(`${SITE}/auction?a=${auction}`);
  return page;
}
const names = Object.fromEntries(["commit", "claim"].map((name) => [toFunctionSelector(getAbiItem({ abi: auctionAbi, name })), name]));

async function bidOnSite(browser, auction, bidders) {
  const { tick, lot, token } = await readConfig(auction);
  const tokenDecimals = await client.readContract({ address: token, abi: erc20Abi, functionName: "decimals" });
  const units = { tick, lot, tokenDecimals, quoteDecimals: 18 };
  const pages = [];
  for (const [i, [price, lots, deposit]] of PLAN.entries()) {
    const page = await sitePage(browser, auction, bidders[i]);
    await page.getByLabel(/Highest price/).fill(pricePerToken(price, units), { timeout: 30000 });
    await page.getByLabel(/ to buy/).fill(tokensOf(lots, units));
    await page.getByLabel(/^Deposit/).fill(deposit);
    await page.getByRole("button", { name: "Commit bid" }).click();
    await page.getByText(/Bid committed and sealed to the prover/).waitFor({ timeout: 120000 });
    pages.push(page);
  }
  return pages;
}

async function claimOnSite(page) {
  await page.getByText(/Everyone pays/).waitFor({ timeout: 120000 });
  for (let i = 0; i < PLAN.length; i++) {
    await page.getByRole("button", { name: `Claim bid #${i}` }).click({ timeout: 60000 });
    await page.getByText(`Claimed bid #${i}.`).waitFor({ timeout: 120000 });
  }
}

// settle.js as its own process: the prover when `prover` is true, otherwise a stranger with no secret
function settle(auction, key) {
  const env = { ...process.env, RPC, KEY: key, PROVER_SECRET: kept("prover.secret") };
  const out = JSON.parse(execFileSync("node", [new URL("./settle.js", import.meta.url).pathname, auction], { env }).toString());
  link("settle", out.hash);
}

// the public node can be a moment behind a launch
const readConfig = (auction) => retry(() => client.readContract({ address: auction, abi: auctionAbi, functionName: "getConfig" }), 8);
const withdrawAbi = parseAbi(["function withdraw()"]);

async function run() {
  const { OpeningAuction: auction } = deployments();
  const bidders = bidderKeys();
  await fund(bidders, "0.0018");
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const pages = await bidOnSite(browser, auction, bidders);
  await pages[0].screenshot({ path: `${shots}testnet-commit.png`, fullPage: true });
  await until((await readConfig(auction)).commitEnd + 8n); // the drand round follows the close
  settle(auction, key);
  await claimOnSite(pages[0]);
  await pages[0].screenshot({ path: `${shots}testnet-settled.png`, fullPage: true });
  await browser.close();
  await send("withdraw", deployer, { address: auction, abi: withdrawAbi, functionName: "withdraw" });
  await sweep();
}

const factoryAbi = parseAbi([
  "struct AuctionParams { uint256 lot; uint256 tick; uint256 supplyLots; uint256 reservePrice; uint256 minDepositTicks; uint256 forfeitBps; uint256 commitEnd; uint256 proveEnd; uint256 revealEnd; uint256 voidAt; }",
  "function launchWithAuction(string name, string symbol, uint256 supply, uint256 circuitId, address quote, AuctionParams params) returns (uint256 id, address token, address auction)",
  "function seed(uint256 id)",
  "function hook() view returns (address)",
  "event Launched(uint256 indexed id, address indexed token, address indexed launcher, address auction, uint256 circuitId, bytes32 netlistHash)",
  "event PoolOpened(uint256 indexed id, bytes32 poolId, uint160 sqrtPriceX96)",
]);
const tokenAbi = parseAbi(["function approve(address, uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const routerAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }",
  "struct TestSettings { bool takeClaims; bool settleUsingBurn; }",
  "function swap(PoolKey key, SwapParams params, TestSettings settings, bytes hookData) payable returns (int256)",
]);
const MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342n;
const LAUNCH_LOT = 1000n * 10n ** 18n;

const factoryAddress = () => JSON.parse(readFileSync(new URL("../contracts/deployments/1952-launch.json", import.meta.url))).LaunchFactory;

// a token sold by auction through the factory; the window arguments are seconds after the previous deadline
async function launch(name, symbol, [prove, reveal, voiding]) {
  const commitEnd = (await client.getBlock()).timestamp + BigInt(process.env.COMMIT_SECONDS ?? 420);
  const proveEnd = commitEnd + prove, revealEnd = proveEnd + reveal, voidAt = revealEnd + voiding;
  const launched = await send("launch", deployer, {
    address: factoryAddress(), abi: factoryAbi, functionName: "launchWithAuction",
    args: [name, symbol, 10n ** 24n, BigInt(deployments().honestCircuitId), "0x0000000000000000000000000000000000000000",
      { lot: LAUNCH_LOT, tick: TICK, supplyLots: SUPPLY, reservePrice: 100n, minDepositTicks: 1000n, forfeitBps: 1000n,
        commitEnd, proveEnd, revealEnd, voidAt }],
  });
  const [{ args: { id, token, auction } }] = parseEventLogs({ abi: factoryAbi, eventName: "Launched", logs: launched.logs });
  console.log("launch id", id, "token", token, "auction", auction);
  return { id: String(id), token, auction, commitEnd: String(commitEnd), proveEnd: String(proveEnd), revealEnd: String(revealEnd), voidAt: String(voidAt) };
}

// everything after a settlement: open the pool, claim on the site, sell through the hook
async function openPool(browser, { id, token, auction }) {
  const seeded = await send("seed", deployer, { address: factoryAddress(), abi: factoryAbi, functionName: "seed", args: [BigInt(id)] });
  const [{ args: opened }] = parseEventLogs({ abi: factoryAbi, eventName: "PoolOpened", logs: seeded.logs });
  const price = await retry(() => client.readContract({ address: auction, abi: auctionAbi, functionName: "clearingPrice", blockNumber: seeded.blockNumber }));
  // the native coin is currency0, so the pool quotes tokens per OKB
  const poolPrice = 1 / (Number(opened.sqrtPriceX96) / 2 ** 96) ** 2;
  console.log("clearing price", Number(price * TICK) / Number(LAUNCH_LOT), "OKB per token; pool opened at", poolPrice);
  // other runs sweep the bidder keys, so the one that claims is topped up first
  await fund([bidderKeys()[0]], "0.001");
  const page = await sitePage(browser, auction, bidderKeys()[0]);
  await claimOnSite(page);
  await page.screenshot({ path: `${shots}journey.png`, fullPage: true });
  await browser.close();
  await sell(token);
  await sweep();
}

async function journey() {
  const bidders = bidderKeys();
  await fund(bidders, "0.0018");
  // the proof deadline leaves room to retry the prover; the reveal and settle windows are the auction's minimum
  const launched = await launch("Taurus Sealed", "TSEAL", [3600n, 86400n, 86400n]);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  await bidOnSite(browser, launched.auction, bidders);
  await until(BigInt(launched.commitEnd) + 8n); // the drand round follows the close
  settle(launched.auction, key);
  await openPool(browser, launched);
}

// Sealed bids from the live site with nothing of ours settling: the deployed operator prover has to open the
// time-locked bids and settle. Checks that what each bidder sent was locked to this auction's drand round.
async function cloud() {
  const bidders = bidderKeys();
  await fund(bidders, "0.0018");
  const launched = await launch("Taurus Locked", "TLOCK", [3600n, 86400n, 86400n]);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const pages = await bidOnSite(browser, launched.auction, bidders);
  const round = roundFor(BigInt(launched.commitEnd));
  for (const sent of links.filter((l) => l.startsWith("sealed-send"))) {
    const { logs } = await retry(() => client.getTransactionReceipt({ hash: sent.slice(-66) }));
    const [{ args }] = parseEventLogs({ abi: relayAbi, eventName: "Sent", logs });
    const locked = lockedTo(args.payload);
    console.log("payload", (args.payload.length - 2) / 2, "bytes, locked to drand round", locked?.round, locked?.round === round ? "(this auction's close)" : "WRONG");
  }
  await until(BigInt(launched.commitEnd));
  const settledAbi = parseAbi(["event Settled(uint256 clearingPrice, uint256[16] allocation, uint256 forfeited)"]);
  const from = await client.getBlockNumber();
  console.log("bidding closed; waiting for the operator prover");
  let settled;
  for (let i = 0; i < 90 && !settled; i++) {
    await new Promise((r) => setTimeout(r, 10000));
    const head = await client.getBlockNumber();
    // public RPCs cap a log query at 100 blocks
    for (let f = from; f <= head && !settled; f += 100n)
      [settled] = await retry(() => client.getContractEvents({ address: launched.auction, abi: settledAbi, eventName: "Settled", fromBlock: f, toBlock: f + 99n < head ? f + 99n : head }));
  }
  if (!settled) throw new Error("not settled by the operator prover");
  link("settle-by-cloud-prover", settled.transactionHash);
  const { from: prover } = await client.getTransaction({ hash: settled.transactionHash });
  const at = (await client.getBlock({ blockNumber: settled.blockNumber })).timestamp - BigInt(launched.commitEnd);
  console.log("settled by", prover, "this many seconds after the close:", at, "price", settled.args.clearingPrice, "lots", settled.args.allocation.slice(0, 3).join(","));
  await pages[0].getByText(/Receipt from the prover/).waitFor({ timeout: 120000 });
  console.log("the page shows the prover's receipt");
  await claimOnSite(pages[0]);
  await pages[0].screenshot({ path: `${shots}cloud.png`, fullPage: true });
  await browser.close();
  await sweep();
}

// The fallback takes a day by design. `stall` launches, bids and reveals with no prover running; `finish`,
// after revealEnd, settles as a stranger from a fresh clone of the public repository, then seeds, claims, sells.
const STALL = `${KEYS}/stall.json`;

async function stall() {
  const bidders = bidderKeys();
  await fund(bidders, "0.0018");
  const launched = await launch("Taurus Fallback", "TFALL", [600n, 86400n, 3n * 86400n]);
  writeFileSync(STALL, JSON.stringify(launched, null, 1));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const pages = await bidOnSite(browser, launched.auction, bidders);
  await until(BigInt(launched.proveEnd));
  for (const [i, page] of pages.entries()) {
    await page.getByRole("button", { name: `Reveal bid #${i}` }).click({ timeout: 60000 });
    await page.getByText("Revealed.", { exact: true }).waitFor({ timeout: 120000 });
  }
  await browser.close();
  const iso = (t) => new Date(Number(t) * 1000).toISOString();
  console.log(`revealed; run "node testnet.js finish" between ${iso(launched.revealEnd)} and ${iso(launched.voidAt)}`);
}

async function finish() {
  const launched = JSON.parse(readFileSync(STALL));
  const { auction } = launched;
  if ((await client.getBlock()).timestamp < BigInt(launched.revealEnd)) throw new Error("the reveal window is still open");
  const done = parseAbi(["function settled() view returns (bool)", "function withdrawn() view returns (bool)"]);
  const is = (functionName) => client.readContract({ address: auction, abi: done, functionName });
  // each step is skipped if an earlier, interrupted run already did it
  if (await is("settled")) console.log("already settled");
  else {
    const stranger = kept("stranger.key");
    await fund([privateKeyToAccount(stranger)], "0.001");
    const clone = mkdtempSync(`${process.env.TMPDIR ?? `${homedir()}/.cache/taurus-tmp`}/stranger-`);
    execFileSync("git", ["clone", "-q", "--depth", "1", "https://github.com/xavio2495/Taurus", clone]);
    const out = execFileSync(`${clone}/zk/settle-stalled.sh`, [auction], { env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, RPC, KEY: stranger }, stdio: ["ignore", "pipe", "inherit"] }).toString();
    link("settle-by-stranger", JSON.parse(out.trim().split("\n").at(-1)).hash);
    rmSync(clone, { recursive: true, force: true });
  }
  if (await is("withdrawn")) throw new Error("the pool is already seeded; claim any unclaimed bids on the site and run `node testnet.js sell <token>`");
  await openPool(await chromium.launch({ executablePath: process.env.CHROMIUM }), launched);
}

// the first winner sells 1,000 of its tokens through the hook
async function sell(token) {
  const d = deployments();
  const factory = factoryAddress();
  const [seller] = bidderKeys();
  await fund([seller], "0.001"); // for gas
  const amount = 1000n * 10n ** 18n;
  const hook = await client.readContract({ address: factory, abi: factoryAbi, functionName: "hook" });
  await send("approve", seller, { address: token, abi: tokenAbi, functionName: "approve", args: [d.PoolSwapTest, amount] });
  const swap = await send("swap", seller, {
    address: d.PoolSwapTest, abi: routerAbi, functionName: "swap",
    args: [{ currency0: "0x0000000000000000000000000000000000000000", currency1: token, fee: 0, tickSpacing: 60, hooks: hook },
      { zeroForOne: false, amountSpecified: -amount, sqrtPriceLimitX96: MAX_SQRT_PRICE - 1n },
      { takeClaims: false, settleUsingBurn: false }, "0x"],
  });
  const at = (blockNumber) => retry(() => client.getBalance({ address: seller.address, blockNumber }));
  const got = (await at(swap.blockNumber)) - (await at(swap.blockNumber - 1n)) + swap.gasUsed * swap.effectiveGasPrice;
  console.log("sold 1000 tokens for", formatEther(got), "OKB");
}

// return what the throwaway keys still hold, leaving a little for fees the node adds or a stale balance read
async function sweep() {
  for (const name of ["bidder0.key", "bidder1.key", "bidder2.key", "stranger.key"]) {
    const b = privateKeyToAccount(kept(name));
    // read the balance again on each try: another node may not have seen the claim or the gas yet
    // a leftover that stays behind is not worth failing a finished run over
    await retry(async () => {
      const margin = parseEther("0.000002") + 42_000n * (await client.getGasPrice());
      const value = (await client.getBalance({ address: b.address })) - margin;
      if (value > 0n) await wait(await walletFor(b).sendTransaction({ to: deployer.address, value }));
    }).catch((e) => console.log(`left in ${b.address}: ${e.shortMessage ?? e.message}`));
  }
}

const before = await client.getBalance({ address: deployer.address });
await { deploy: deployAll, run, journey, cloud, stall, finish, sell: async (t) => { await sell(t); await sweep(); }, sweep }[process.argv[2]](process.argv[3]);
const after = await client.getBalance({ address: deployer.address });
console.log(`deployer ${deployer.address}: ${formatEther(before)} -> ${formatEther(after)} OKB`);
process.exit(0);
