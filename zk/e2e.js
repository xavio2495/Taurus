// Both settlement paths against a local chain (anvil, optionally forking X Layer), with settle.js run
// as a separate party that only sees the chain. Needs `npm run build`, `forge build` and anvil on :8545.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createTestClient, http, publicActions, walletActions, parseEther } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { foundry } from "viem/chains";
import { commitment } from "./auction.js";
import { referenceClearing } from "../circuits/clearing/reference.js";

const RPC = process.env.RPC ?? "http://127.0.0.1:8545";
const client = createTestClient({ chain: { ...foundry, id: Number(process.env.CHAIN_ID ?? foundry.id) }, mode: "anvil", transport: http(RPC) })
  .extend(publicActions).extend(walletActions);

const artifact = (file, name) => JSON.parse(readFileSync(new URL(`../contracts/out/${file}/${name}.json`, import.meta.url)));
async function account() {
  const key = generatePrivateKey();
  const a = privateKeyToAccount(key);
  await client.setBalance({ address: a.address, value: parseEther("10") });
  return Object.assign(a, { key });
}
const wait = async (hash) => {
  const r = await client.waitForTransactionReceipt({ hash });
  assert.equal(r.status, "success");
  return r;
};
const deployer = await account();
async function deploy(file, name, args = [], libraries = {}) {
  const { abi, bytecode } = artifact(file, name);
  let code = bytecode.object;
  for (const refs of Object.values(bytecode.linkReferences ?? {}))
    for (const [lib, places] of Object.entries(refs))
      for (const { start } of places) code = code.slice(0, 2 + start * 2) + libraries[lib].slice(2) + code.slice(2 + start * 2 + 40);
  const r = await wait(await client.deployContract({ account: deployer, abi, bytecode: code, args }));
  return { address: r.contractAddress, abi };
}
const send = async (who, c, functionName, args, value) =>
  wait(await client.writeContract({ account: who, address: c.address, abi: c.abi, functionName, args, value }));
const read = (c, functionName, args) => client.readContract({ address: c.address, abi: c.abi, functionName, args });

const verifier = await deploy("ClearingVerifier.sol", "ClearingVerifier");
const poseidon = await deploy("PoseidonT5.sol", "PoseidonT5");
// the test token from the contract tests
const token = await deploy("OpeningAuction.t.sol", "Token");

const LOT = 10n ** 18n, TICK = 10n ** 12n, supply = 300, reserve = 10;
const wanted = [[90, 100], [70, 120], [60, 130], [60, 40], [20, 200]];

async function run(path) {
  const now = (await client.getBlock()).timestamp;
  const config = {
    token: token.address, currency: "0x0000000000000000000000000000000000000000", seller: deployer.address,
    verifier: verifier.address, proverKey: `0x${"11".repeat(32)}`, lot: LOT, tick: TICK, supplyLots: BigInt(supply),
    reservePrice: BigInt(reserve), minDepositTicks: 1n, forfeitBps: 1000n,
    commitEnd: now + 1000n, proveEnd: now + 2000n, revealEnd: now + 3000n, voidAt: now + 4000n,
  };
  const auction = await deploy("OpeningAuction.sol", "OpeningAuction", [config], { PoseidonT5: poseidon.address });
  await send(deployer, token, "mint", [auction.address, BigInt(supply) * LOT]);
  const fromBlock = await client.getBlockNumber();

  const bids = [];
  for (const [i, [price, qty]] of wanted.entries()) {
    const who = await account();
    const bid = { price, qty, salt: String(BigInt(generatePrivateKey()) >> 8n), bidder: BigInt(who.address), deposit: price * qty };
    const amount = BigInt(bid.deposit) * TICK;
    await send(who, auction, "commit", [commitment(bid), amount], amount);
    bids.push({ ...bid, who, i });
  }

  if (path === "sealed") await client.increaseTime({ seconds: 1000 });
  else {
    await client.increaseTime({ seconds: 2000 });
    await client.mine({ blocks: 1 });
    for (const b of bids) if (b.i !== 1) await send(b.who, auction, "reveal", [BigInt(b.i), BigInt(b.price), BigInt(b.qty), BigInt(b.salt)]);
    await client.increaseTime({ seconds: 1000 });
  }
  await client.mine({ blocks: 1 });

  const dir = new URL("./out/", import.meta.url).pathname;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}openings.json`, JSON.stringify(bids.map(({ price, qty, salt }) => ({ price, qty, salt }))));
  const outsider = await account();
  const log = execFileSync("node", [new URL("./settle.js", import.meta.url).pathname, auction.address, ...(path === "sealed" ? [`${dir}openings.json`] : [])],
    { env: { ...process.env, RPC, KEY: outsider.key, FROM_BLOCK: String(fromBlock) } }).toString();

  const included = bids.map((b) => ({ ...b, funded: path === "sealed" || b.i !== 1 }));
  const want = referenceClearing({ bids: included, reserve, supply });
  assert.equal(await read(auction, "clearingPrice"), BigInt(want.price));
  for (const b of bids) assert.equal(await read(auction, "allocation", [BigInt(b.i)]), BigInt(want.alloc[b.i]));
  console.log(path, "price", want.price, "alloc", want.alloc.join(","), log.trim());
}

await run("sealed");
await run("fallback");
