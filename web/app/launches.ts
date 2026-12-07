"use client";

// The factory's launches, read once per page load and shared by the search, the ticker and the coins page.
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { client, factoryAbi, tokenAbi } from "./chain";
import { LAUNCH } from "./deployments";
import { ticker, tokenName } from "./text";

const factory = LAUNCH.LaunchFactory as Address;

export type Launch = {
  id: number; name: string; symbol: string; token: Address; quote: Address; quoteDecimals: number; quoteSymbol: string;
  launcher: Address; auction: Address; hasAuction: boolean; poolId: `0x${string}`; netlistHash: string; tokenIs0: boolean;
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
        launcher: l.launcher, auction: l.auction, hasAuction: BigInt(l.auction) !== BigInt(0), poolId: l.poolId,
        netlistHash: l.netlistHash, tokenIs0: BigInt(l.token) < BigInt(l.quote),
      };
    }),
  );
}

let cache: Promise<Launch[]> | undefined;
export const launches = () =>
  (cache ??= read().catch((e) => {
    cache = undefined;
    throw e;
  }));

export function useLaunches() {
  const [list, setList] = useState<Launch[] | "error">();
  useEffect(() => {
    launches().then(setList, () => setList("error"));
  }, []);
  return list;
}
