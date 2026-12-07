// Settle an auction from chain data: node settle.js <auction>
// Before proveEnd this is the prover: it opens the sealed openings sent through the hub (needs PROVER_SECRET and
// HUB). After revealEnd the openings come from the Revealed events, so anyone can run it.
// Env: RPC, KEY, FROM_BLOCK, HUB, PROVER_SECRET.
// Proving needs only `npm ci`: the testnet proving key and witness generator are downloaded from
// https://github.com/xavio2495/Taurus/releases/tag/auction-keys-1952-v2 and checked against pinned hashes.   node settle.js --pubkey prints the key to pin in an auction.
import { createPublicClient, createWalletClient, http, parseAbi, defineChain } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { commitment } from "./auction.js";
import { relayAbi, routeFor } from "../web/app/auction/bidder.ts";
import { endpointId, openOpening, proverPublicKey, sealReceipt } from "../web/app/auction/seal.ts";
import { prove } from "./prove.js";
import { RELEASE } from "./release.js";

const abi = parseAbi([
  "struct Config { address token; address currency; address seller; address verifier; bytes32 proverKey; uint256 lot; uint256 tick; uint256 supplyLots; uint256 reservePrice; uint256 minDepositTicks; uint256 forfeitBps; uint256 commitEnd; uint256 proveEnd; uint256 revealEnd; uint256 voidAt; }",
  "function getConfig() view returns (Config)",
  "function bidCount() view returns (uint256)",
  "function bids(uint256) view returns (address bidder, uint32 depositTicks, bool revealed, bool claimed, uint256 commitment)",
  "function settle(uint256[2] a, uint256[2][2] b, uint256[2] c, uint256 result)",
  "event Revealed(uint256 indexed index, uint256 price, uint256 qty, uint256 salt)",
  "error BadProof()",
  "error WrongPhase()",
  "error Done()",
]);

const { RPC, KEY, FROM_BLOCK, HUB, PROVER_SECRET } = process.env;
const [address] = process.argv.slice(2);
if (address === "--pubkey") {
  console.log(proverPublicKey(PROVER_SECRET));
  process.exit(0);
}
if (!RPC || !KEY || !address) throw new Error("usage: RPC=.. KEY=.. [FROM_BLOCK=..] node settle.js <auction>");

const probe = createPublicClient({ transport: http(RPC) });
const chain = defineChain({ id: await probe.getChainId(), name: "chain", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const client = createPublicClient({ chain, transport: http(RPC) });
const read = (functionName, args = []) => client.readContract({ address, abi, functionName, args });

const config = await read("getConfig");
const count = Number(await read("bidCount"));
const onChain = await Promise.all(Array.from({ length: count }, (_, i) => read("bids", [BigInt(i)])));
const now = (await client.getBlock()).timestamp;

// public RPCs cap the block range of a log query
async function events(query) {
  const head = await client.getBlockNumber();
  const logs = [];
  for (let from = BigInt(FROM_BLOCK ?? head - 99n); from <= head; from += 100n)
    logs.push(...(await client.getContractEvents({ ...query, fromBlock: from, toBlock: from + 99n < head ? from + 99n : head })));
  return logs;
}

let openings;
if (now >= config.commitEnd && now < config.proveEnd) {
  if (!HUB || !PROVER_SECRET) throw new Error("the sealed path needs HUB and PROVER_SECRET");
  if (proverPublicKey(PROVER_SECRET) !== config.proverKey) throw new Error("PROVER_SECRET does not match the auction's prover key");
  const sent = await events({ address: HUB, abi: relayAbi, eventName: "Sent", args: { to: endpointId(chain.id, address) } });
  openings = onChain.map(([bidder, , , , c], i) => {
    // anyone can write to the inbox: only a message that opens and matches the commitment counts
    const route = routeFor(chain.id, HUB, address, bidder, c);
    for (const { args } of sent) {
      if (args.from.toLowerCase() !== bidder.toLowerCase() || args.ref !== route.ref) continue;
      const o = openOpening(PROVER_SECRET, route, args.payload);
      if (o && commitment({ ...o, bidder }) === c) return o;
    }
    throw new Error(`no opening for bid ${i} (${bidder}); wait for the reveal fallback`);
  });
} else if (now >= config.revealEnd && now < config.voidAt) {
  const revealed = new Map();
  for (const log of await events({ address, abi, eventName: "Revealed" })) revealed.set(Number(log.args.index), log.args);
  openings = onChain.map(([, , isRevealed], i) => {
    if (!isRevealed) return { excluded: true };
    if (!revealed.has(i)) throw new Error(`bid ${i} is revealed before FROM_BLOCK; lower it`);
    return revealed.get(i);
  });
} else throw new Error("nothing to settle in this phase");

const bids = openings.map((o, i) =>
  o.excluded ? o : { price: o.price, qty: o.qty, salt: o.salt, bidder: BigInt(onChain[i][0]), deposit: onChain[i][1] });
const { a, b, c, result } = await prove({ bids, reserve: config.reservePrice, supply: config.supplyLots });

const account = privateKeyToAccount(KEY);
const call = { account, address, abi, functionName: "settle", args: [a, b, c, BigInt(result)] };
const { request } = await client.simulateContract(call).catch((e) => {
  if (/BadProof/.test(e.message)) throw new Error(`the proof was refused: this auction's verifier needs its own proving key. For testnet auctions delete out/auction.zkey and out/auction_js, so that the key from ${RELEASE} is used.`);
  throw e;
});
const wallet = createWalletClient({ account, chain, transport: http(RPC) });
const hash = await wallet.writeContract(request);
const receipt = await client.waitForTransactionReceipt({ hash });

// the prover tells each bidder its result, sealed, at the bidder's own address
const receipts = [];
if (receipt.status === "success" && now < config.proveEnd) {
  const price = Number(BigInt(result) & 0xfffn);
  for (const [i, [bidder, , , , c]] of onChain.entries()) {
    const to = endpointId(chain.id, bidder);
    const route = { to, from: endpointId(chain.id, account.address), ref: routeFor(chain.id, HUB, address, bidder, c).ref, hub: HUB };
    const payload = sealReceipt(String(openings[i].salt), route, { price, lots: Number((BigInt(result) >> BigInt(12 + 8 * i)) & 0xffn), settledIn: hash });
    try {
      const sent = await wallet.writeContract({ address: HUB, abi: relayAbi, functionName: "send", args: ["0x0000000000000000000000000000000000000000", 0n, to, route.ref, payload] });
      await client.waitForTransactionReceipt({ hash: sent });
      receipts.push(sent);
    } catch (e) {
      // the settlement stands without it
      console.error(`receipt for bid ${i} not sent: ${e.shortMessage ?? e.message}`);
    }
  }
}
console.log(JSON.stringify({ hash, status: receipt.status, gasUsed: String(receipt.gasUsed), receipts }));
process.exit(receipt.status === "success" ? 0 : 1);
