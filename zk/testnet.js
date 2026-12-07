// Auctions on X Layer testnet, driven from the live site with throwaway bidders.
//   node testnet.js deploy             verifier and hash library (once) and the standalone demo auction
//   node testnet.js run                bid on the demo auction, the prover settles, claim, withdraw
//   node testnet.js journey            launch through the factory, sealed bids, settle, seed the pool, claim, sell
//   node testnet.js journey fallback   the same with no prover: bidders reveal and a stranger settles
//   node testnet.js sell <token>       only the sale, for a journey that stopped there
//   node testnet.js sweep              return the bidder keys' leftover funds (done at the end of a run)
// Keys are read from files and never printed: KEY_FILE (PRIVATE_KEY=…) pays; ~/.cache/taurus-keys/ holds the
// prover secret and the bidder keys. Run broadcasts under `flock ~/.cache/taurus-keys/keyB.lock`.
// `deploy` needs `npm run build` with the kept ZKEY and `forge build`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  createPublicClient, createWalletClient, defineChain, formatEther, getAbiItem, http, parseAbi, parseEther,
  parseEventLogs, toFunctionSelector,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { chromium } from "playwright-core";
import { proverPublicKey } from "../web/app/auction/seal.ts";
import { auctionAbi } from "../web/app/auction/bidder.ts";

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
    commitEnd, proveEnd: commitEnd + 7200n, revealEnd: commitEnd + 10800n, voidAt: commitEnd + 14400n,
  }], { PoseidonT5: d.PoseidonT5 });
  await wait(await walletFor(deployer).writeContract({ address: d.TestUSDT0, abi: erc20, functionName: "mint", args: [auction, SUPPLY * LOT] }));
  save({ OpeningAuction: auction, openingAuctionBlock: Number(await client.getBlockNumber()) - 5 });
}

// price and quantity as typed on the page (OKB per lot, lots), and the public deposit
const PLAN = [["0.000009", "100", "0.001"], ["0.000007", "150", "0.0012"], ["0.000006", "120", "0.0008"]];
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
const names = Object.fromEntries(["commit", "reveal", "claim"].map((name) => [toFunctionSelector(getAbiItem({ abi: auctionAbi, name })), name]));

async function bidOnSite(browser, auction, bidders) {
  const pages = [];
  for (const [i, [price, qty, deposit]] of PLAN.entries()) {
    const page = await sitePage(browser, auction, bidders[i]);
    await page.getByLabel(/Highest price/).fill(price, { timeout: 30000 });
    await page.getByLabel(/Quantity/).fill(qty);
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
function settle(auction, key, fromBlock, prover) {
  const env = { ...process.env, RPC, KEY: key, FROM_BLOCK: String(fromBlock), HUB: deployments().RelayHub };
  if (prover) env.PROVER_SECRET = kept("prover.secret");
  const out = JSON.parse(execFileSync("node", [new URL("./settle.js", import.meta.url).pathname, auction], { env }).toString());
  link("settle", out.hash);
}

const readConfig = (auction) => client.readContract({ address: auction, abi: auctionAbi, functionName: "getConfig" });
const withdrawAbi = parseAbi(["function withdraw()"]);

async function run() {
  const { OpeningAuction: auction, openingAuctionBlock } = deployments();
  const bidders = bidderKeys();
  await fund(bidders, "0.0018");
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const pages = await bidOnSite(browser, auction, bidders);
  await pages[0].screenshot({ path: `${shots}testnet-commit.png`, fullPage: true });
  await until((await readConfig(auction)).commitEnd);
  settle(auction, key, openingAuctionBlock, true);
  await claimOnSite(pages[0]);
  await pages[0].screenshot({ path: `${shots}testnet-settled.png`, fullPage: true });
  await browser.close();
  await send("withdraw", deployer, { address: auction, abi: withdrawAbi, functionName: "withdraw" });
  await sweep();
}

const factoryAbi = parseAbi([
  "struct AuctionParams { bytes32 proverKey; uint256 lot; uint256 tick; uint256 supplyLots; uint256 reservePrice; uint256 minDepositTicks; uint256 forfeitBps; uint256 commitEnd; uint256 proveEnd; uint256 revealEnd; uint256 voidAt; }",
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

async function journey(mode) {
  const fallback = mode === "fallback";
  const d = deployments();
  const { LaunchFactory: factory } = JSON.parse(readFileSync(new URL("../contracts/deployments/1952-launch.json", import.meta.url)));
  const bidders = bidderKeys();
  const stranger = privateKeyToAccount(kept("stranger.key"));
  await fund(bidders, "0.0018");
  if (fallback) await fund([stranger], "0.0001");

  const now = (await client.getBlock()).timestamp;
  const commitEnd = now + BigInt(process.env.COMMIT_SECONDS ?? 420);
  // the fallback run lets the proof deadline pass quickly; the normal run leaves room to retry the prover
  const proveEnd = commitEnd + (fallback ? 120n : 3600n);
  const revealEnd = proveEnd + (fallback ? 300n : 3600n);
  const launched = await send("launch", deployer, {
    address: factory, abi: factoryAbi, functionName: "launchWithAuction",
    args: [fallback ? "Taurus Fallback" : "Taurus Sealed", fallback ? "TFALL" : "TSEAL", 10n ** 24n, BigInt(d.honestCircuitId),
      "0x0000000000000000000000000000000000000000",
      { proverKey: proverPublicKey(kept("prover.secret")), lot: LAUNCH_LOT, tick: TICK, supplyLots: SUPPLY, reservePrice: 100n,
        minDepositTicks: 1000n, forfeitBps: 1000n, commitEnd, proveEnd, revealEnd, voidAt: revealEnd + 3600n }],
  });
  const [{ args: { id, token, auction } }] = parseEventLogs({ abi: factoryAbi, eventName: "Launched", logs: launched.logs });
  console.log("launch id", id, "token", token, "auction", auction);
  const fromBlock = launched.blockNumber;

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const pages = await bidOnSite(browser, auction, bidders);

  if (fallback) {
    await until(proveEnd);
    for (const [i, page] of pages.entries()) {
      await page.getByRole("button", { name: `Reveal bid #${i}` }).click({ timeout: 60000 });
      await page.getByText("Revealed.", { exact: true }).waitFor({ timeout: 120000 });
    }
    await until(revealEnd);
    settle(auction, kept("stranger.key"), fromBlock, false);
  } else {
    await until(commitEnd);
    settle(auction, key, fromBlock, true);
  }

  const seeded = await send("seed", deployer, { address: factory, abi: factoryAbi, functionName: "seed", args: [id] });
  const [{ args: opened }] = parseEventLogs({ abi: factoryAbi, eventName: "PoolOpened", logs: seeded.logs });
  const price = await retry(() => client.readContract({ address: auction, abi: auctionAbi, functionName: "clearingPrice", blockNumber: seeded.blockNumber }));
  // the native coin is currency0, so the pool quotes tokens per OKB
  const poolPrice = 1 / (Number(opened.sqrtPriceX96) / 2 ** 96) ** 2;
  console.log("clearing price", Number(price * TICK) / Number(LAUNCH_LOT), "OKB per token; pool opened at", poolPrice);

  await claimOnSite(pages[0]);
  await pages[0].screenshot({ path: `${shots}journey-${fallback ? "fallback" : "sealed"}.png`, fullPage: true });
  await browser.close();

  await sell(token);
  await sweep();
}

// the first winner sells 1,000 of its tokens through the hook
async function sell(token) {
  const d = deployments();
  const { LaunchFactory: factory } = JSON.parse(readFileSync(new URL("../contracts/deployments/1952-launch.json", import.meta.url)));
  const [seller] = bidderKeys();
  await fund([seller], "0.00005"); // for gas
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
    const value = (await client.getBalance({ address: b.address })) - parseEther("0.000002");
    if (value > 0n) await wait(await walletFor(b).sendTransaction({ to: deployer.address, value }));
  }
}

const before = await client.getBalance({ address: deployer.address });
await { deploy: deployAll, run, journey, sell: async (t) => { await sell(t); await sweep(); }, sweep }[process.argv[2]](process.argv[3]);
const after = await client.getBalance({ address: deployer.address });
console.log(`deployer ${deployer.address}: ${formatEther(before)} -> ${formatEther(after)} OKB`);
process.exit(0);
