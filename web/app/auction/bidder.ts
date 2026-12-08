// The bidder side of OpeningAuction, free of React so a script can drive it too.
import { parseAbi, type Account, type Address, type PublicClient, type WalletClient } from "viem";
import { poseidon4 } from "poseidon-lite";
import { endpointId, openReceipt, sealOpening, type Receipt, type Route } from "./seal.ts";
import { roundFor, timelock } from "./timelock.ts";

export const auctionAbi = parseAbi([
  "struct Config { address token; address currency; address seller; address verifier; bytes32 proverKey; uint256 lot; uint256 tick; uint256 supplyLots; uint256 reservePrice; uint256 minDepositTicks; uint256 forfeitBps; uint256 commitEnd; uint256 proveEnd; uint256 revealEnd; uint256 voidAt; }",
  "function getConfig() view returns (Config)",
  "function bidCount() view returns (uint256)",
  "function bids(uint256) view returns (address bidder, uint32 depositTicks, bool revealed, bool claimed, uint256 commitment)",
  "function settled() view returns (bool)",
  "function clearingPrice() view returns (uint256)",
  "function allocation(uint256) view returns (uint256)",
  "function commit(uint256 commitment, uint256 amount) payable",
  "function reveal(uint256 i, uint256 price, uint256 qty, uint256 salt)",
  "function claim(uint256 i)",
  "function refunds(address) view returns (uint256)",
  "function claimRefund()",
  "error WrongPhase()",
  "error Full()",
  "error BadDeposit()",
  "error BadCommitment()",
  "error BadOpening()",
  "error NotFunded()",
  "error Done()",
  "error TransferFailed()",
  "error Reentered()",
]);

export const erc20Abi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function allowance(address, address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
]);

export const NATIVE = "0x0000000000000000000000000000000000000000";
export const MAX_PRICE_TICKS = 4095;
export const MAX_QTY_LOTS = 255;
export const MAX_DEPOSIT_TICKS = 2 ** 20 - 1;

/** What a bid hides. price is in ticks per lot, qty in lots; salt is a decimal string. */
export type Opening = { price: number; qty: number; salt: string; bidder: Address };

export type Clients = { client: PublicClient; wallet: WalletClient; account: Account | Address };

export const commitmentOf = (o: Opening) => poseidon4([BigInt(o.price), BigInt(o.qty), BigInt(o.salt), BigInt(o.bidder)]);

export function newOpening(bidder: Address, price: number, qty: number): Opening {
  if (!Number.isInteger(price) || price < 1 || price > MAX_PRICE_TICKS) throw new Error(`price must be 1 to ${MAX_PRICE_TICKS} ticks`);
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_LOTS) throw new Error(`quantity must be 1 to ${MAX_QTY_LOTS} lots`);
  // 248 random bits, below the proof system's field size
  const bytes = crypto.getRandomValues(new Uint8Array(31));
  const salt = BigInt("0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""));
  return { price, qty, salt: salt.toString(), bidder };
}

// openings live in the browser: losing one means the bid cannot be revealed and forfeits part of its deposit
export const storageKey = (chainId: number, auction: Address) => `taurus:openings:${chainId}:${auction.toLowerCase()}`;

export function loadOpenings(store: Storage, key: string): Opening[] {
  return JSON.parse(store.getItem(key) ?? "[]");
}

export function saveOpening(store: Storage, key: string, opening: Opening) {
  const all = loadOpenings(store, key);
  if (!all.some((o) => commitmentOf(o) === commitmentOf(opening))) store.setItem(key, JSON.stringify([...all, opening]));
}

async function send({ client, wallet, account }: Clients, call: object, tries = 1) {
  const full = { account, ...call } as Parameters<PublicClient["simulateContract"]>[0];
  // simulate first so a revert shows its reason and costs nothing
  const simulate = async (left: number): Promise<bigint> => {
    try {
      await client.simulateContract(full);
      return await client.estimateContractGas(full as Parameters<PublicClient["estimateContractGas"]>[0]);
    } catch (e) {
      if (left <= 1) throw e;
      await new Promise((done) => setTimeout(done, 2000));
      return simulate(left - 1);
    }
  };
  // the gas is passed on so the wallet does not estimate again on a node that is behind
  const gas = ((await simulate(tries)) * BigInt(12)) / BigInt(10);
  const hash = await wallet.writeContract({ ...full, gas } as Parameters<WalletClient["writeContract"]>[0]);
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`transaction failed: ${hash}`);
  return hash;
}

/** Stores the opening first, then commits it with `amount` (currency units) as the public deposit. */
export async function commitBid(
  c: Clients,
  auction: Address,
  opening: Opening,
  amount: bigint,
  store: Storage,
  key: string,
) {
  const config = await c.client.readContract({ address: auction, abi: auctionAbi, functionName: "getConfig" });
  if (amount % config.tick !== BigInt(0)) throw new Error("deposit must be a whole number of ticks");
  if (BigInt(opening.price) < config.reservePrice)
    throw new Error("price is below the reserve: the bid would win nothing and lose part of its deposit");
  if (amount / config.tick < BigInt(opening.price * opening.qty))
    throw new Error("deposit is below price × quantity: the bid would count as unfunded and lose part of its deposit");
  saveOpening(store, key, opening);
  let approved = false;
  if (config.currency !== NATIVE) {
    const owner = typeof c.account === "string" ? c.account : c.account.address;
    const allowed = await c.client.readContract({ address: config.currency, abi: erc20Abi, functionName: "allowance", args: [owner, auction] });
    if (allowed < amount) {
      await send(c, { address: config.currency, abi: erc20Abi, functionName: "approve", args: [auction, amount] });
      approved = true;
    }
  }
  const commit = {
    address: auction,
    abi: auctionAbi,
    functionName: "commit",
    args: [commitmentOf(opening), amount],
    value: config.currency === NATIVE ? amount : BigInt(0),
  };
  // the public RPC's nodes can be a few seconds apart: right after an approval one may not see it yet
  return send(c, commit, approved ? 8 : 1);
}

export const revealBid = (c: Clients, auction: Address, index: number, o: Opening) =>
  send(c, { address: auction, abi: auctionAbi, functionName: "reveal", args: [BigInt(index), BigInt(o.price), BigInt(o.qty), BigInt(o.salt)] });

export const claimBid = (c: Clients, auction: Address, index: number) =>
  send(c, { address: auction, abi: auctionAbi, functionName: "claim", args: [BigInt(index)] });

export const relayAbi = parseAbi([
  "function send(address circuits, uint256 tokenId, bytes32 to, bytes32 ref, bytes payload) returns (uint256)",
  "struct Entry { address from; uint56 blockNumber; uint40 timestamp; bytes32 digest; }",
  "function inboxCount(bytes32 to) view returns (uint256)",
  "function inboxPage(bytes32 to, uint256 start, uint256 n) view returns (Entry[])",
  "event Sent(bytes32 indexed to, address indexed from, bytes32 indexed ref, uint256 inboxIndex, uint256 outboxIndex, bytes payload)",
]);

/** Messages for the prover of one auction go to the endpoint named after the auction itself. */
export const routeFor = (chainId: number, hub: Address, auction: Address, bidder: Address, commitment: bigint): Route => ({
  to: endpointId(chainId, auction),
  from: endpointId(chainId, bidder),
  ref: `0x${commitment.toString(16).padStart(64, "0")}`,
  hub,
});

/**
 * Seals the opening to the prover key pinned in the auction, locks that until bidding closes, and sends it
 * through the hub: the prover can settle without any bid becoming public, and cannot read one while bids are
 * still being taken. The testnet relay takes any sender and ignores the circuit fields.
 */
export async function deliverToProver(c: Clients, hub: Address, auction: Address, chainId: number, opening: Opening) {
  const { proverKey, commitEnd } = await c.client.readContract({ address: auction, abi: auctionAbi, functionName: "getConfig" });
  const route = routeFor(chainId, hub, auction, opening.bidder, commitmentOf(opening));
  const payload = await timelock(sealOpening(proverKey, route, opening), roundFor(commitEnd));
  return send(c, { address: hub, abi: relayAbi, functionName: "send", args: [NATIVE, BigInt(0), route.to, route.ref, payload] });
}

export const claimRefund = (c: Clients, auction: Address) => send(c, { address: auction, abi: auctionAbi, functionName: "claimRefund" });

/** The prover's receipt arrives in the inbox of the bidder's own address (a plain account can be addressed). */
export async function findReceipt(client: PublicClient, hub: Address, chainId: number, auction: Address, o: Opening): Promise<Receipt | null> {
  const commitment = commitmentOf(o);
  const to = endpointId(chainId, o.bidder);
  const count = await client.readContract({ address: hub, abi: relayAbi, functionName: "inboxCount", args: [to] });
  // newest first; the entry gives the block, so no log range has to be scanned
  const start = count > BigInt(20) ? count - BigInt(20) : BigInt(0);
  const entries = await client.readContract({ address: hub, abi: relayAbi, functionName: "inboxPage", args: [to, start, BigInt(20)] });
  for (const entry of [...entries].reverse()) {
    const block = BigInt(entry.blockNumber);
    const logs = await client.getContractEvents({
      address: hub, abi: relayAbi, eventName: "Sent", args: { to, ref: routeFor(chainId, hub, auction, o.bidder, commitment).ref }, fromBlock: block, toBlock: block,
    });
    for (const { args } of logs) {
      const route: Route = { to, from: endpointId(chainId, args.from!), ref: args.ref!, hub };
      const receipt = openReceipt(o.salt, route, args.payload!);
      if (receipt) return receipt;
    }
  }
  return null;
}

/** `known` skips re-reading the terms, which never change. */
const revealedEvent = parseAbi(["event Revealed(uint256 indexed index, uint256 price, uint256 qty, uint256 salt)"]);

/**
 * The openings published in the reveal fallback, or null if not all of the `wanted` indexes were found. Looks
 * forward from the first block at proveEnd, where reveals start.
 */
export async function readReveals(client: PublicClient, auction: Address, proveEnd: bigint, wanted: number[]) {
  const head = await client.getBlockNumber();
  let from = BigInt(0), high = head;
  while (from < high) {
    const mid = (from + high) / BigInt(2);
    // a block too old for the node to serve is certainly from before this auction
    const before = await client.getBlock({ blockNumber: mid }).then((b) => b.timestamp < proveEnd, () => true);
    if (before) from = mid + BigInt(1);
    else high = mid;
  }
  const found = new Map<number, { price: number; qty: number }>();
  for (let batch = 0; batch < 10 && from <= head && found.size < wanted.length; batch++, from += BigInt(1000)) {
    const ranges = Array.from({ length: 10 }, (_, i) => from + BigInt(i * 100)).filter((f) => f <= head);
    const logs = await Promise.all(ranges.map((f) => client.getContractEvents({
      address: auction, abi: revealedEvent, eventName: "Revealed", fromBlock: f, toBlock: f + BigInt(99) < head ? f + BigInt(99) : head,
    })));
    for (const { args } of logs.flat()) found.set(Number(args.index), { price: Number(args.price), qty: Number(args.qty) });
  }
  return wanted.every((i) => found.has(i)) ? wanted.map((i) => found.get(i)!) : null;
}

export async function readAuction(client: PublicClient, auction: Address, known?: AuctionConfig) {
  const read = <T>(functionName: string, args: unknown[] = []) =>
    client.readContract({ address: auction, abi: auctionAbi, functionName, args } as Parameters<PublicClient["readContract"]>[0]) as Promise<T>;
  const [config, count, settled, price, block] = await Promise.all([
    known ?? readConfig(client, auction),
    read<bigint>("bidCount"),
    read<boolean>("settled"),
    read<bigint>("clearingPrice"),
    client.getBlock(),
  ]);
  const bids = await Promise.all(
    Array.from({ length: Number(count) }, async (_, index) => {
      const [bid, allocation] = await Promise.all([
        read<readonly [Address, number, boolean, boolean, bigint]>("bids", [BigInt(index)]),
        read<bigint>("allocation", [BigInt(index)]),
      ]);
      const [bidder, depositTicks, revealed, claimed, commitment] = bid;
      return { index, bidder, depositTicks, revealed, claimed, commitment, allocation };
    }),
  );
  // the chain's clock, not the browser's
  return { config, bids, settled, price, now: block.timestamp };
}

type AuctionConfig = Awaited<ReturnType<typeof readConfig>>;
const readConfig = (client: PublicClient, auction: Address) => client.readContract({ address: auction, abi: auctionAbi, functionName: "getConfig" });

export type AuctionState = Awaited<ReturnType<typeof readAuction>>;

export function phaseOf({ config, settled, now }: AuctionState) {
  if (settled) return "settled";
  if (now < config.commitEnd) return "commit";
  if (now < config.proveEnd) return "proving";
  if (now < config.revealEnd) return "reveal";
  if (now < config.voidAt) return "open-settlement";
  return "void";
}
