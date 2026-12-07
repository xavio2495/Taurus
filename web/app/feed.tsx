"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { parseAbi, type Address } from "viem";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fetchMarket } from "../../circuits/checker/market.js";
import { listAuctions, type AuctionSummary } from "./auction/data";
import { contractsCanChange, warningsOf } from "./badge";
import { RPC, client, factoryAbi, tokenAbi } from "./chain";
import { ADDRESSES, LAUNCH } from "./deployments";
import { amount, percent, short, span } from "./format";
import { readMetadata } from "./metadata";
import { Stamp } from "./stamp";
import { looksLikeCurrency, ticker, tokenName } from "./text";
import { TokenImage } from "./token-image";

const factory = LAUNCH.LaunchFactory as Address;
type Market =
  | { open: false }
  | { open: true; quote: string; price: number; marketCap: number; change24h: number; volume24h: number; sinceOpen: boolean; openedAt: number };
type Row = {
  id: number; name: string; symbol: string; launcher: Address; auction: boolean;
  token: Address; quote: Address; poolId: `0x${string}`; netlistHash: string;
  image?: string; market?: Market | null; warnings?: number | null;
};

async function list(): Promise<Row[]> {
  const read = { address: factory, abi: factoryAbi };
  const count = Number(await client.readContract({ ...read, functionName: "count" }));
  return Promise.all(
    // newest first
    Array.from({ length: count }, (_, i) => count - 1 - i).map(async (id) => {
      const l = await client.readContract({ ...read, functionName: "getLaunch", args: [BigInt(id)] });
      const [name, symbol] = await Promise.all([
        client.readContract({ address: l.token, abi: tokenAbi, functionName: "name" }),
        client.readContract({ address: l.token, abi: tokenAbi, functionName: "symbol" }),
      ]);
      return {
        id, name: tokenName(name), symbol: ticker(symbol), launcher: l.launcher, auction: BigInt(l.auction) !== BigInt(0),
        token: l.token, quote: l.quote, poolId: l.poolId, netlistHash: l.netlistHash,
      };
    }),
  );
}

const poolAbi = parseAbi([
  "function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function pools(bytes32) view returns (uint256 circuitId, uint256 supply, uint256 volume, address launcher, uint64 openedAt, uint8 state, bool tokenIs0)",
  "function totalSupply() view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

// price and market cap from the current state, which every tile can get in one round; the 24h change follows
async function current(r: Row): Promise<Market> {
  if (BigInt(r.poolId) === BigInt(0)) return { open: false };
  const [[sqrt], pool, supply, decimals] = await Promise.all([
    client.readContract({ address: ADDRESSES.StateView as Address, abi: poolAbi, functionName: "getSlot0", args: [r.poolId] }),
    client.readContract({ address: LAUNCH.RuleHook as Address, abi: poolAbi, functionName: "pools", args: [r.poolId] }),
    client.readContract({ address: r.token, abi: poolAbi, functionName: "totalSupply" }),
    BigInt(r.quote) === BigInt(0) ? 18 : client.readContract({ address: r.quote, abi: poolAbi, functionName: "decimals" }),
  ]);
  const [, , volume, , openedAt, , tokenIs0] = pool;
  const ratio = (Number(sqrt) / 2 ** 96) ** 2; // raw currency1 per raw currency0
  const price = (tokenIs0 ? ratio : 1 / ratio) * 10 ** (18 - decimals);
  const young = Number(openedAt) > Date.now() / 1000 - 86400;
  return {
    open: true, quote: r.quote, price, marketCap: price * (Number(supply) / 1e18), change24h: NaN,
    // a pool younger than a day has traded all its volume inside the window
    volume24h: young ? (Number(volume) / 1e18) * price : 0, sinceOpen: young, openedAt: Number(openedAt),
  };
}

// market figures cost several reads, so they are kept for a minute
async function market(id: number): Promise<Market> {
  const key = `taurus:market:${factory}:${id}`;
  const saved = JSON.parse(localStorage.getItem(key) ?? "null") as { market: Market; at: number } | null;
  if (saved && Date.now() - saved.at < 60_000) return saved.market;
  const fresh = (await fetchMarket(RPC, { factory, stateView: ADDRESSES.StateView }, id)) as Market;
  if (fresh.open && !(fresh.change24h > -0.9999)) fresh.change24h = NaN; // unknown, not a crash
  localStorage.setItem(key, JSON.stringify({ market: fresh, at: Date.now() }));
  return fresh;
}

// a few at a time: the public node refuses bursts
async function each<T>(items: T[], run: (item: T) => Promise<void>, workers = 3) {
  const queue = [...items];
  await Promise.all(Array.from({ length: workers }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item).catch(() => {});
  }));
}

export function Feed() {
  const [rows, setRows] = useState<Row[] | "error">();
  const [auctions, setAuctions] = useState<AuctionSummary[] | "error">();
  const [now, setNow] = useState(0);
  const [canChange, setCanChange] = useState<boolean | null>();

  useEffect(() => {
    let alive = true;
    contractsCanChange().then((c) => alive && setCanChange(c));
    const patch = (id: number, more: Partial<Row>) => {
      if (alive) setRows((all) => (Array.isArray(all) ? all.map((r) => (r.id === id ? { ...r, ...more } : r)) : all));
    };
    list().then(
      (found) => {
        if (!alive) return;
        setRows(found);
        setNow(Date.now() / 1000);
        found.forEach((r) => readMetadata(r.id).then((m) => patch(r.id, { image: m?.image })));
        const stamped = Promise.all([contractsCanChange(), ...found.map((r) => warningsOf(r.id, r.netlistHash).then((warnings) => patch(r.id, { warnings })))]);
        // figures for every tile at once, then the slower 24h history a few at a time
        // (the history waits for the stamps: the node rate limits, and the stamps matter more)
        Promise.all([...found.map((r) => current(r).then((m) => patch(r.id, { market: m }), () => patch(r.id, { market: null }))), stamped]).then(() =>
          // once more after a pause: the public node refuses bursts
          each(found.filter((r) => BigInt(r.poolId) !== BigInt(0)), async (r) =>
            patch(r.id, { market: await market(r.id).catch(() => new Promise<Market>((done, fail) => setTimeout(() => market(r.id).then(done, fail), 4000))) }), 2));
      },
      () => setRows("error"),
    );
    listAuctions(client as Parameters<typeof listAuctions>[0], factory).then(
      (a) => alive && setAuctions(a),
      () => alive && setAuctions("error"),
    );
    const timer = setInterval(() => setNow(Date.now() / 1000), 15_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const live = new Map(Array.isArray(auctions) ? auctions.filter((a) => a.phase === "commit" && a.commitEnd > now).map((a) => [a.launchId, a]) : []);
  const volume = (r: Row) => (r.market?.open ? r.market.volume24h : -1);

  const tiles = (shown: Row[], empty: string) =>
    !shown.length ? (
      <p className="py-8 text-muted-foreground">{empty}</p>
    ) : (
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((r) => {
          const auction = live.get(r.id);
          const m = r.market;
          return (
            <li key={r.id}>
              <Link href={`/launch?id=${r.id}`} className="block h-full border bg-card p-3 hover:border-foreground">
                <div className="flex gap-3">
                  <TokenImage src={r.image} symbol={r.symbol} />
                  <div className="min-w-0 overflow-hidden">
                    <h2 className="truncate text-base font-semibold"><bdi>{r.name}</bdi></h2>
                    <p className="truncate text-sm text-muted-foreground">
                      <bdi>{r.symbol}</bdi>
                      {looksLikeCurrency(r.symbol) && <span className="text-warn"> not the currency</span>}
                    </p>
                    <p className="text-sm text-muted-foreground">by {short(r.launcher)}</p>
                  </div>
                </div>
                <dl className="mt-3 flex items-end justify-between gap-2 text-sm tabular-nums">
                  <div>
                    <dt className="text-muted-foreground">Market cap</dt>
                    <dd className="text-base font-semibold">
                      {m === undefined ? <Skeleton className="h-5 w-20" /> : m === null ? "—" : m.open ? `${amount(m.marketCap)}${BigInt(m.quote) === BigInt(0) ? " OKB" : ""}` : "Not trading yet"}
                    </dd>
                  </div>
                  {m?.open && (
                    <div className="text-right">
                      <dt className="text-muted-foreground">{m.sinceOpen ? "Since open" : "24h"}</dt>
                      <dd className={m.change24h > 5e-5 ? "text-proved" : m.change24h < -5e-5 ? "text-warn" : ""}>{percent(m.change24h)}</dd>
                    </div>
                  )}
                  {m?.open && (
                    <div className="text-right">
                      <dt className="text-muted-foreground">Age</dt>
                      <dd>{span(now - m.openedAt)}</dd>
                    </div>
                  )}
                </dl>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Stamp warnings={r.warnings} canChange={canChange} />
                  {auction && <Badge>Auction live, ends in {span(auction.commitEnd - now)}</Badge>}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    );

  if (rows === "error") return <p className="py-8">Could not read the tokens from testnet. Reload to try again.</p>;
  if (!rows) return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-44" />)}</div>;

  return (
    <Tabs defaultValue="new">
      <TabsList>
        <TabsTrigger value="new">New</TabsTrigger>
        <TabsTrigger value="trending">Trending</TabsTrigger>
        <TabsTrigger value="auctions">Auctions</TabsTrigger>
      </TabsList>
      <TabsContent value="new">{tiles(rows, "No tokens yet. Create the first one.")}</TabsContent>
      <TabsContent value="trending">
        {tiles([...rows].filter((r) => volume(r) > 0).sort((a, b) => volume(b) - volume(a)), "Nothing has traded in the last 24 hours.")}
      </TabsContent>
      <TabsContent value="auctions">
        <p className="mb-3 text-sm text-muted-foreground">The prover settles an auction within about 5 minutes of bidding closing.</p>
        {auctions === "error"
          ? <p className="py-8">Could not read the auctions.</p>
          : tiles(
              rows.filter((r) => r.auction).sort((a, b) => Number(live.has(b.id)) - Number(live.has(a.id))),
              "No auctions yet.",
            )}
      </TabsContent>
    </Tabs>
  );
}
