// Settle an auction from chain data: node settle.js <auction> [openings.json]
// Before proveEnd the openings file [{price, qty, salt}] is required (the prover's inbox); after revealEnd the
// openings are read from the Revealed events, so anyone can run this. Env: RPC, KEY, FROM_BLOCK.
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbi, defineChain } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { commitment } from "./auction.js";
import { prove } from "./prove.js";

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

const { RPC, KEY, FROM_BLOCK } = process.env;
const [address, file] = process.argv.slice(2);
if (!RPC || !KEY || !address) throw new Error("usage: RPC=.. KEY=.. [FROM_BLOCK=..] node settle.js <auction> [openings.json]");

const probe = createPublicClient({ transport: http(RPC) });
const chain = defineChain({ id: await probe.getChainId(), name: "chain", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const client = createPublicClient({ chain, transport: http(RPC) });
const read = (functionName, args = []) => client.readContract({ address, abi, functionName, args });

const config = await read("getConfig");
const count = Number(await read("bidCount"));
const onChain = await Promise.all(Array.from({ length: count }, (_, i) => read("bids", [BigInt(i)])));
const now = (await client.getBlock()).timestamp;

let openings;
if (now >= config.commitEnd && now < config.proveEnd) {
  if (!file) throw new Error("the sealed path needs the openings file");
  const sealed = JSON.parse(readFileSync(file, "utf8"));
  openings = onChain.map(([bidder, , , , c], i) => {
    const found = sealed.find((o) => commitment({ ...o, bidder }) === c);
    if (!found) throw new Error(`no opening for bid ${i} (${bidder}); wait for the reveal fallback`);
    return found;
  });
} else if (now >= config.revealEnd && now < config.voidAt) {
  const revealed = new Map();
  const head = await client.getBlockNumber();
  // public RPCs cap the block range of a log query
  for (let from = BigInt(FROM_BLOCK ?? head - 99n); from <= head; from += 100n) {
    const toBlock = from + 99n < head ? from + 99n : head;
    for (const log of await client.getContractEvents({ address, abi, eventName: "Revealed", fromBlock: from, toBlock }))
      revealed.set(Number(log.args.index), log.args);
  }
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
const { request } = await client.simulateContract({ account, address, abi, functionName: "settle", args: [a, b, c, BigInt(result)] });
const hash = await createWalletClient({ account, chain, transport: http(RPC) }).writeContract(request);
const receipt = await client.waitForTransactionReceipt({ hash });
console.log(JSON.stringify({ hash, status: receipt.status, gasUsed: String(receipt.gasUsed) }));
process.exit(receipt.status === "success" ? 0 : 1);
