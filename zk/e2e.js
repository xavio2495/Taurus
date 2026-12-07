// Both settlement paths against a local chain (anvil, optionally forking X Layer), with settle.js run
// as a separate party that only sees the chain. Needs `npm run build`, `forge build` and anvil on :8545.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { generatePrivateKey } from "viem/accounts";
import { commitment } from "./auction.js";
import { referenceClearing } from "../circuits/clearing/reference.js";
import { RPC, client, account, deployer, deploy, send, read } from "./chain.js";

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
