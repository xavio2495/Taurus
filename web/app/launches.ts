"use client";

// The factory's launches, read once per page load and shared by the search, the ticker and the coins page.
import { useEffect, useState } from "react";
import { parseAbi, type Address } from "viem";
import { client, factoryAbi, tokenAbi } from "./chain";
import { ADDRESSES, LAUNCH } from "./deployments";
import { ticker, tokenName } from "./text";
import { depth } from "./trade/depth";

const factory = LAUNCH.LaunchFactory as Address;

export type Launch = {
  id: number; name: string; symbol: string; token: Address; quote: Address; quoteDecimals: number; quoteSymbol: string;
  circuitId: number; launcher: Address; auction: Address; hasAuction: boolean; poolId: `0x${string}`; netlistHash: string; tokenIs0: boolean;
};

async function read(): Promise<Launch[]> {
  const call = { address: factory, abi: factoryAbi };
  const count = Number(await client.readContract({ ...call, functionName: "count" }));
  return Promise.all(
    // newest first
    Array.from({ length: count }, (_, i) => count - 1 - i).map(async (id) => {
      const l = await client.readContract({ ...call, functionName: "getLaunch", args: [BigInt(id)] });
      const native = BigInt(l.quote) === BigInt(0);
      const text = (address: Address, functionName: "name" | "symbol") => client.readContract({ address, abi: tokenAbi, functionName });
      const [name, symbol, quoteSymbol, quoteDecimals] = await Promise.all([
        text(l.token, "name"),
        text(l.token, "symbol"),
        native ? "OKB" : text(l.quote, "symbol"),
        native ? 18 : client.readContract({ address: l.quote, abi: tokenAbi, functionName: "decimals" }),
      ]);
      return {
        id, name: tokenName(name), symbol: ticker(symbol), token: l.token, quote: l.quote, quoteSymbol: ticker(quoteSymbol), quoteDecimals,
        circuitId: Number(l.circuitId), launcher: l.launcher, auction: l.auction, hasAuction: BigInt(l.auction) !== BigInt(0), poolId: l.poolId,
        netlistHash: l.netlistHash, tokenIs0: BigInt(l.token) < BigInt(l.quote),
      };
    }),
  );
}

let cache: Promise<Launch[]> | undefined;
export const launches = (fresh = false) => {
  if (fresh) cache = undefined;
  return (cache ??= read().catch((e) => {
    cache = undefined;
    throw e;
  }));
};

/** Call after creating a token: the pages share one list, and the next one must see it. */
export const forgetLaunches = () => {
  cache = undefined;
};

export function useLaunches() {
  const [list, setList] = useState<Launch[] | "error">();
  useEffect(() => {
    launches().then(setList, () => setList("error"));
  }, []);
  return list;
}

const poolAbi = parseAbi([
  "function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32) view returns (uint128)",
  "function pools(bytes32) view returns (uint256 circuitId, uint256 supply, uint256 volume, address launcher, uint64 openedAt, uint8 state, bool tokenIs0)",
]);

export type Now = { price: number; marketCap: number; supply: number; openedAt: number; state: number; depth: number };

/** Price, market cap and rule state from the pool as it is now; null while the pool is closed. */
export async function current(l: Pick<Launch, "poolId" | "tokenIs0" | "quoteDecimals">): Promise<Now | null> {
  if (BigInt(l.poolId) === BigInt(0)) return null;
  const [[sqrt], liquidity, pool] = await Promise.all([
    client.readContract({ address: ADDRESSES.StateView as Address, abi: poolAbi, functionName: "getSlot0", args: [l.poolId] }),
    client.readContract({ address: ADDRESSES.StateView as Address, abi: poolAbi, functionName: "getLiquidity", args: [l.poolId] }),
    client.readContract({ address: LAUNCH.RuleHook as Address, abi: poolAbi, functionName: "pools", args: [l.poolId] }),
  ]);
  const ratio = (Number(sqrt) / 2 ** 96) ** 2; // raw currency1 per raw currency0
  const price = (l.tokenIs0 ? ratio : 1 / ratio) * 10 ** (18 - l.quoteDecimals);
  const supply = Number(pool[1]) / 1e18;
  return { price, marketCap: price * supply, supply, openedAt: Number(pool[4]), state: pool[5], depth: depth(liquidity, sqrt, l.tokenIs0, l.quoteDecimals) };
}
