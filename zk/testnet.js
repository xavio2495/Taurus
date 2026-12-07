// The demo auction on X Layer testnet.
//   node testnet.js deploy   verifier and hash library (once) and a new auction, recorded in deployments/1952.json
//   node testnet.js run      three throwaway bidders bid on the live site, the prover settles, claims, withdraw
//   node testnet.js sweep    return the bidder keys' leftover funds (run does this at the end)
// Keys are read from files and never printed: KEY_FILE (KEY=…) deploys and funds; ~/.cache/taurus-keys/ holds
// the prover secret and the bidder keys. Needs `npm run build` with the kept ZKEY and `forge build`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { createPublicClient, createWalletClient, defineChain, formatEther, http, parseAbi, parseEther } from "viem";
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

const keyFile = process.env.KEY_FILE ?? `${homedir()}/projects/celine/payee_private_key.env`;
const key = `0x${/^KEY=["']?(?:0x)?([0-9a-fA-F]{64})/m.exec(readFileSync(keyFile, "utf8"))[1]}`;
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

async function run() {
  const { OpeningAuction: auction, RelayHub, openingAuctionBlock } = deployments();
  const links = {};
  // price and quantity as typed on the page (OKB per lot, lots), and the public deposit
  const plan = [["0.000009", "100", "0.001"], ["0.000007", "150", "0.0012"], ["0.000006", "120", "0.0008"]];
  const bidders = plan.map((_, i) => privateKeyToAccount(kept(`bidder${i}.key`)));
  for (const b of bidders) {
    const short = parseEther("0.0018") - (await client.getBalance({ address: b.address }));
    if (short > 0n) await wait(await walletFor(deployer).sendTransaction({ to: b.address, value: short }));
  }

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  // the page gets an injected wallet; signing happens here, so no key enters the browser
  async function open(i) {
    const page = await (await browser.newContext({ viewport: { width: 900, height: 900 } })).newPage();
    const account = bidders[i];
    await page.exposeFunction("walletRequest", async (method, params) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [account.address];
      if (method === "eth_chainId") return "0x7a0";
      if (method === "eth_sendTransaction") {
        const [tx] = params;
        const hash = await walletFor(account).sendTransaction({ to: tx.to, data: tx.data, value: BigInt(tx.value ?? 0) });
        const what = tx.to.toLowerCase() === RelayHub.toLowerCase() ? "sealed send" : tx.value ? "commit" : "claim";
        links[`${what} ${links[`${what} 0`] ? Object.keys(links).filter((k) => k.startsWith(what)).length : 0}`] = EXPLORER + hash;
        return hash;
      }
      return client.request({ method, params });
    });
    await page.addInitScript(() => {
      window.ethereum = { request: ({ method, params }) => window.walletRequest(method, params ?? []), on() {}, removeListener() {} };
    });
    await page.goto(`${SITE}/auction?a=${auction}`);
    return page;
  }

  const pages = [];
  for (const [i, [price, qty, deposit]] of plan.entries()) {
    const page = await open(i);
    await page.getByLabel(/Highest price/).fill(price, { timeout: 30000 });
    await page.getByLabel(/Quantity/).fill(qty);
    await page.getByLabel(/^Deposit/).fill(deposit);
    await page.getByRole("button", { name: "Commit bid" }).click();
    await page.getByText(/Bid committed and sealed to the prover/).waitFor({ timeout: 120000 });
    console.log("bid", i, "committed and sealed");
    pages.push(page);
  }
  const shots = new URL("./out/shots/", import.meta.url).pathname;
  await pages[0].screenshot({ path: `${shots}testnet-commit.png`, fullPage: true });

  const config = await client.readContract({ address: auction, abi: auctionAbi, functionName: "getConfig" });
  while ((await client.getBlock()).timestamp <= config.commitEnd) await new Promise((r) => setTimeout(r, 10000));
  const settled = JSON.parse(execFileSync("node", [new URL("./settle.js", import.meta.url).pathname, auction],
    { env: { ...process.env, RPC, KEY: key, HUB: RelayHub, PROVER_SECRET: kept("prover.secret"), FROM_BLOCK: String(openingAuctionBlock) } }).toString());
  links.settle = EXPLORER + settled.hash;
  console.log("settled, gas", settled.gasUsed);

  await pages[0].getByText(/Everyone pays/).waitFor({ timeout: 60000 });
  for (let i = 0; i < plan.length; i++) {
    await pages[0].getByRole("button", { name: `Claim bid #${i}` }).click({ timeout: 60000 });
    await pages[0].getByText(`Claimed bid #${i}.`).waitFor({ timeout: 120000 });
  }
  await pages[0].screenshot({ path: `${shots}testnet-settled.png`, fullPage: true });
  await browser.close();
  links.withdraw = EXPLORER + (await wait(await walletFor(deployer).writeContract({ address: auction, abi: auctionAbi.concat(parseAbi(["function withdraw()"])), functionName: "withdraw" }))).transactionHash;

  console.log(JSON.stringify(links, null, 1));
  await sweep();
}

// return what the throwaway keys still hold, leaving a little for fees the node adds or a stale balance read
async function sweep() {
  for (let i = 0; i < 3; i++) {
    const b = privateKeyToAccount(kept(`bidder${i}.key`));
    const value = (await client.getBalance({ address: b.address })) - parseEther("0.000002");
    if (value > 0n) await wait(await walletFor(b).sendTransaction({ to: deployer.address, value }));
  }
}

const before = await client.getBalance({ address: deployer.address });
await { deploy: deployAll, run, sweep }[process.argv[2]]();
const after = await client.getBalance({ address: deployer.address });
console.log(`deployer ${deployer.address}: ${formatEther(before)} -> ${formatEther(after)} OKB`);
process.exit(0);
