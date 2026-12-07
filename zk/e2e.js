// Both settlement paths against a local fork of X Layer testnet (anvil), with settle.js run
// as a separate party that only sees the chain. Needs `npm run build`, `forge build` and anvil on :8545.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generatePrivateKey } from "viem/accounts";
import { commitment } from "./auction.js";
import { createWalletClient, createPublicClient, http } from "viem";
import { deliverToProver, findReceipt } from "../web/app/auction/bidder.ts";
import { proverPublicKey } from "../web/app/auction/seal.ts";
import { referenceClearing } from "../circuits/clearing/reference.js";
import { RPC, HUB, client, account, deployer, deploy, send, read } from "./chain.js";

const verifier = await deploy("ClearingVerifier.sol", "ClearingVerifier");
const poseidon = await deploy("PoseidonT5.sol", "PoseidonT5");
// the test token from the contract tests
const token = await deploy("OpeningAuction.t.sol", "Token");

const PROVER_SECRET = generatePrivateKey();
const publicClient = createPublicClient({ chain: client.chain, transport: http(RPC) });

const LOT = 10n ** 18n, TICK = 10n ** 12n, supply = 300, reserve = 10;
const wanted = [[90, 100], [70, 120], [60, 130], [60, 40], [20, 200]];

async function run(path) {
  const now = (await client.getBlock()).timestamp;
  const config = {
    token: token.address, currency: "0x0000000000000000000000000000000000000000", seller: deployer.address,
    verifier: verifier.address, proverKey: proverPublicKey(PROVER_SECRET), lot: LOT, tick: TICK, supplyLots: BigInt(supply),
    reservePrice: BigInt(reserve), minDepositTicks: 1n, forfeitBps: 1000n,
    commitEnd: now + (path === "sealed" ? 45n : 1000n), proveEnd: now + 2000n, revealEnd: now + 88400n, voidAt: now + 174800n,
  };
  const auction = await deploy("OpeningAuction.sol", "OpeningAuction", [config], { PoseidonT5: poseidon.address });
  await send(deployer, token, "mint", [auction.address, BigInt(supply) * LOT]);

  const bids = [];
  for (const [i, [price, qty]] of wanted.entries()) {
    const who = await account();
    const bid = { price, qty, salt: String(BigInt(generatePrivateKey()) >> 8n), bidder: BigInt(who.address), deposit: price * qty };
    const amount = BigInt(bid.deposit) * TICK;
    await send(who, auction, "commit", [commitment(bid), amount], amount);
    if (path === "sealed") {
      const wallet = createWalletClient({ account: who, chain: client.chain, transport: http(RPC) });
      const clients = { client: publicClient, wallet, account: who };
      await deliverToProver(clients, HUB, auction.address, client.chain.id, { ...bid, bidder: who.address });
    }
    bids.push({ ...bid, who, i });
  }

  if (path === "sealed") {
    // the bids are locked to a drand round in real time, so the close has to be waited out
    const wait = Number(config.commitEnd) + 8 - Math.floor(Date.now() / 1000);
    console.log(`waiting ${wait} s for the drand round`);
    await new Promise((r) => setTimeout(r, Math.max(0, wait) * 1000));
  }
  else {
    await client.increaseTime({ seconds: 2000 });
    await client.mine({ blocks: 1 });
    for (const b of bids) if (b.i !== 1) await send(b.who, auction, "reveal", [BigInt(b.i), BigInt(b.price), BigInt(b.qty), BigInt(b.salt)]);
    await client.increaseTime({ seconds: 86400 });
  }
  await client.mine({ blocks: 1 });

  const outsider = await account();
  const log = execFileSync("node", [new URL("./settle.js", import.meta.url).pathname, auction.address],
    { env: { ...process.env, RPC, KEY: outsider.key, HUB, PROVER_SECRET } }).toString();

  const included = bids.map((b) => ({ ...b, funded: path === "sealed" || b.i !== 1 }));
  const want = referenceClearing({ bids: included, reserve, supply });
  assert.equal(await read(auction, "clearingPrice"), BigInt(want.price));
  for (const b of bids) assert.equal(await read(auction, "allocation", [BigInt(b.i)]), BigInt(want.alloc[b.i]));
  if (path === "sealed") {
    for (const b of bids) {
      const receipt = await findReceipt(publicClient, HUB, client.chain.id, auction.address, { ...b, bidder: b.who.address });
      assert.deepEqual([receipt.price, receipt.lots], [want.price, want.alloc[b.i]]);
    }
  }
  console.log(path, "price", want.price, "alloc", want.alloc.join(","), log.trim());
}

await run("sealed");
await run("fallback");
