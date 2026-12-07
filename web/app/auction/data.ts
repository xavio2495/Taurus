// What the auction screens and the feed show, in plain units: OKB per token and tokens, never ticks or lots.
import { formatUnits, parseAbi, parseUnits, type Address, type PublicClient } from "viem";
import { auctionAbi, phaseOf, NATIVE } from "./bidder.ts";
import { ticker, tokenName } from "../text.ts";

/** The auction's units: `tick` is quote units per price step per lot, `lot` is token units. */
export type Units = { tick: bigint; lot: bigint; tokenDecimals: number; quoteDecimals: number };

/** A price in ticks per lot as quote per whole token. */
export const pricePerToken = (ticks: bigint, u: Units) =>
  formatUnits((ticks * u.tick * BigInt(10) ** BigInt(u.tokenDecimals)) / u.lot, u.quoteDecimals);

export const tokensOf = (lots: bigint | number, u: Units) => formatUnits(BigInt(lots) * u.lot, u.tokenDecimals);

/** The ticks for a typed price per token, rounded down so a bid never pays more than was typed. */
export const ticksFor = (price: string, u: Units) =>
  Number((parseUnits(price, u.quoteDecimals) * u.lot) / (u.tick * BigInt(10) ** BigInt(u.tokenDecimals)));

/** The lots for a typed number of tokens; null unless it is a whole number of lots. */
export function lotsFor(tokens: string, u: Units): number | null {
  const amount = parseUnits(tokens, u.tokenDecimals);
  return amount % u.lot === BigInt(0) ? Number(amount / u.lot) : null;
}

const factoryAbi = parseAbi([
  "struct Launch { address token; address quote; address launcher; address auction; uint256 circuitId; bytes32 netlistHash; bytes32 poolId; }",
  "function count() view returns (uint256)",
  "function getLaunch(uint256) view returns (Launch)",
]);
const tokenAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

type Launch = { token: Address; quote: Address; auction: Address };

// a launch's token, quote and auction never change once made, so each is read once and then remembered
async function launchesOf(client: PublicClient, factory: Address): Promise<Launch[]> {
  const store = typeof localStorage === "undefined" ? undefined : localStorage;
  const key = `taurus:launches:${factory.toLowerCase()}`;
  const known = JSON.parse(store?.getItem(key) ?? "[]") as Launch[];
  const count = Number(await client.readContract({ address: factory, abi: factoryAbi, functionName: "count" }));
  const fresh = await Promise.all(Array.from({ length: Math.max(0, count - known.length) }, async (_, i) => {
    const { token, quote, auction } = await client.readContract({ address: factory, abi: factoryAbi, functionName: "getLaunch", args: [BigInt(known.length + i)] });
    return { token, quote, auction };
  }));
  const all = [...known, ...fresh];
  if (fresh.length) store?.setItem(key, JSON.stringify(all));
  return all;
}

/**
 * Only the demo auction and the factory's own auctions count: any contract can answer getConfig, and a page on
 * this domain must not offer to send one a deposit.
 */
export async function isTaurusAuction(client: PublicClient, address: Address, factory: Address, demo?: Address) {
  const wanted = address.toLowerCase();
  if (demo && demo.toLowerCase() === wanted) return true;
  return (await launchesOf(client, factory)).some((l) => l.auction !== NATIVE && l.auction.toLowerCase() === wanted);
}

export type AuctionSummary = {
  launchId: number;
  auction: Address;
  token: Address;
  name: string;
  symbol: string;
  quoteSymbol: string;
  phase: ReturnType<typeof phaseOf>;
  commitEnd: number; // unix seconds
  bids: number; // of 16
  supplyLots: number;
  reservePrice: number; // quote per token
  clearingPrice: number | null; // quote per token; null until something has sold
};

/** Every auction of the factory, newest first. Live ones have phase "commit"; sort those by commitEnd for "ending soon". */
export async function listAuctions(client: PublicClient, factory: Address): Promise<AuctionSummary[]> {
  const [launches, { timestamp: now }] = await Promise.all([launchesOf(client, factory), client.getBlock()]);
  const one = async ({ token, quote, auction }: Launch, launchId: number): Promise<AuctionSummary | null> => {
    if (auction === NATIVE) return null;
    const read = <T>(address: Address, abi: readonly unknown[], functionName: string) =>
      client.readContract({ address, abi, functionName } as Parameters<PublicClient["readContract"]>[0]) as Promise<T>;
    const [config, settled, price, bids, name, symbol, tokenDecimals] = await Promise.all([
      client.readContract({ address: auction, abi: auctionAbi, functionName: "getConfig" }),
      read<boolean>(auction, auctionAbi, "settled"),
      read<bigint>(auction, auctionAbi, "clearingPrice"),
      read<bigint>(auction, auctionAbi, "bidCount"),
      read<string>(token, tokenAbi, "name"),
      read<string>(token, tokenAbi, "symbol"),
      read<number>(token, tokenAbi, "decimals"),
    ]);
    const [quoteSymbol, quoteDecimals] = quote === NATIVE
      ? ["OKB", 18]
      : await Promise.all([read<string>(quote, tokenAbi, "symbol"), read<number>(quote, tokenAbi, "decimals")]);
    const units = { tick: config.tick, lot: config.lot, tokenDecimals, quoteDecimals };
    return {
      launchId, auction, token, name: tokenName(name), symbol: ticker(symbol), quoteSymbol: ticker(quoteSymbol),
      phase: phaseOf({ config, settled, now, price, bids: [] }),
      commitEnd: Number(config.commitEnd),
      bids: Number(bids),
      supplyLots: Number(config.supplyLots),
      reservePrice: Number(pricePerToken(config.reservePrice, units)),
      clearingPrice: price === BigInt(0) ? null : Number(pricePerToken(price, units)),
    };
  };
  const all = await Promise.all(launches.map(one));
  return all.filter((a) => a !== null).reverse();
}
