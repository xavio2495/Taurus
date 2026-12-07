"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { parseAbi, type Address } from "viem";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listAuctions, type AuctionSummary } from "./auction/data";
import { contractsCanChange, warningsOf } from "./badge";
import { client } from "./chain";
import { ADDRESSES, LAUNCH } from "./deployments";
import { amount, percent, short, span } from "./format";
import { useLaunches, type Launch } from "./launches";
import { readMetadata } from "./metadata";
import { Spark } from "./spark";
import { Mark, Stamp } from "./stamp";
import { change, fill, totals, type Fill } from "./stats";
import { useTape } from "./tape";
import { looksLikeCurrency } from "./text";
import { TokenImage } from "./token-image";

const TABS = [["trending", "Trending"], ["movers", "Movers"], ["new", "New"], ["auctions", "Auctions"], ["oldest", "Oldest"], ["last", "Last trade"]];
const WINDOWS = [["5m", 300], ["1h", 3600], ["6h", 21_600], ["24h", 86_400]] as const;
const poolAbi = parseAbi([
  "function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function pools(bytes32) view returns (uint256 circuitId, uint256 supply, uint256 volume, address launcher, uint64 openedAt, uint8 state, bool tokenIs0)",
]);

type Now = { price: number; marketCap: number; openedAt: number };
type Extra = { image?: string; now?: Now | null; warnings?: number | null };
type Row = Launch & Extra & {
  auctionLive?: AuctionSummary; fills: Fill[]; moved: number | null; volume: number; trades: number; last: number;
};

/** Price, market cap and opening time from the pool as it is now; null while the pool is closed. */
async function current(l: Launch): Promise<Now | null> {
  if (BigInt(l.poolId) === BigInt(0)) return null;
  const [[sqrt], pool] = await Promise.all([
    client.readContract({ address: ADDRESSES.StateView as Address, abi: poolAbi, functionName: "getSlot0", args: [l.poolId] }),
    client.readContract({ address: LAUNCH.RuleHook as Address, abi: poolAbi, functionName: "pools", args: [l.poolId] }),
  ]);
  const ratio = (Number(sqrt) / 2 ** 96) ** 2;
  const price = (l.tokenIs0 ? ratio : 1 / ratio) * 10 ** (18 - l.quoteDecimals);
  return { price, marketCap: price * (Number(pool[1]) / 1e18), openedAt: Number(pool[4]) };
}

const tone = (n: number | null) => (n === null ? "" : n > 5e-5 ? "text-proved" : n < -5e-5 ? "text-warn" : "");

export function Coins() {
  const launches = useLaunches();
  const tape = useTape();
  const tab = useSearchParams().get("tab") ?? "new";
  const [extra, setExtra] = useState<Record<number, Extra>>({});
  const [auctions, setAuctions] = useState<AuctionSummary[]>([]);
  const [canChange, setCanChange] = useState<boolean | null>();
  const [window_, setWindow] = useState<number>(86_400);
  const [view, setView] = useState("grid");
  const [quick, setQuick] = useState("0.01");
  const [clockNow, setNow] = useState(0);

  useEffect(() => {
    const tick = () => setNow(Date.now() / 1000);
    const first = setTimeout(() => {
      tick();
      setView(localStorage.getItem("taurus:view") ?? "grid");
      setQuick(localStorage.getItem("taurus:quick") ?? "0.01");
    });
    const timer = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!Array.isArray(launches)) return;
    let alive = true;
    const patch = (id: number, more: Extra) => alive && setExtra((all) => ({ ...all, [id]: { ...all[id], ...more } }));
    contractsCanChange().then((c) => alive && setCanChange(c));
    for (const l of launches) {
      readMetadata(l.id).then((m) => patch(l.id, { image: m?.image }));
      warningsOf(l.id, l.netlistHash).then((warnings) => patch(l.id, { warnings }));
      current(l).then((now) => patch(l.id, { now }), () => patch(l.id, { now: null }));
    }
    listAuctions(client as Parameters<typeof listAuctions>[0], LAUNCH.LaunchFactory as Address).then((a) => alive && setAuctions(a), () => {});
    return () => {
      alive = false;
    };
  }, [launches]);

  const byPool = useMemo(() => {
    const map = new Map<string, typeof tape.swaps>();
    for (const s of tape.swaps) map.set(s.pool, [...(map.get(s.pool) ?? []), s]);
    return map;
  }, [tape]);

  if (launches === "error") return <p className="py-8">Could not read the tokens from testnet. Reload to try again.</p>;

  const rows: Row[] = (launches ?? []).map((l) => {
    const fills = tape.clock ? (byPool.get(l.poolId) ?? []).map((s) => fill(s, l, tape.clock!)) : [];
    const more = extra[l.id] ?? {};
    const all = totals(fills);
    return {
      ...l, ...more, fills,
      auctionLive: auctions.find((a) => a.launchId === l.id && a.phase === "commit" && a.commitEnd > clockNow),
      // unknown until the scan reaches back across the chosen window
      moved: more.now && tape.covered >= window_ ? change(fills, more.now.price, clockNow, window_) : null,
      volume: all.volume, trades: all.buys + all.sells, last: all.last,
    };
  });
  const by = (key: (r: Row) => number) => [...rows].sort((a, b) => key(b) - key(a));
  const shown =
    tab === "trending" ? by((r) => r.volume).filter((r) => r.volume > 0)
    : tab === "movers" ? by((r) => Math.abs(r.moved ?? 0)).filter((r) => Math.abs(r.moved ?? 0) > 5e-5)
    : tab === "auctions" ? by((r) => (r.auctionLive ? 1e9 : 0) + r.id).filter((r) => r.hasAuction)
    : tab === "oldest" ? by((r) => -r.id)
    : tab === "last" ? by((r) => r.last).filter((r) => r.last > 0)
    : rows;
  const empty: Record<string, string> = {
    trending: "Nothing has traded in the last 24 hours.", movers: "No price has moved in this window.",
    auctions: "No auctions yet.", last: "No trades in the last 24 hours.",
  };

  const cap = (r: Row) =>
    r.now === undefined ? <Skeleton className="inline-block h-4 w-16 align-middle" />
    : r.now === null ? "Not trading yet"
    : `${amount(r.now.marketCap)} ${r.quoteSymbol}`;
  const age = (r: Row) => (r.now ? span(clockNow - r.now.openedAt) : "—");
  const moved = (r: Row) => <span className={tone(r.moved)}>{r.moved === null ? "…" : percent(r.moved)}</span>;
  const buyLink = (r: Row) =>
    r.now && (
      <Link href={`/launch?id=${r.id}&buy=${encodeURIComponent(quick)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
        Quick buy {quick} {r.quoteSymbol}
      </Link>
    );
  const pick = (key: string, value: string, set: (v: string) => void) => {
    set(value);
    localStorage.setItem(key, value);
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <nav aria-label="Sort tokens" className="flex flex-wrap gap-1">
          {TABS.map(([key, label]) => (
            <Link key={key} href={key === "new" ? "/" : `/?tab=${key}`} aria-current={tab === key ? "page" : undefined}
              className={buttonVariants({ variant: tab === key ? "default" : "ghost" })}>
              {label}
            </Link>
          ))}
        </nav>
        <span className="grow" />
        <div role="group" aria-label="Change over" className="flex">
          {WINDOWS.map(([label, seconds]) => (
            <Button key={label} variant={window_ === seconds ? "secondary" : "ghost"} aria-pressed={window_ === seconds} onClick={() => setWindow(seconds)}>
              {label}
            </Button>
          ))}
        </div>
        <div role="group" aria-label="Layout" className="flex">
          {["grid", "table"].map((v) => (
            <Button key={v} variant={view === v ? "secondary" : "ghost"} aria-pressed={view === v} className="capitalize" onClick={() => pick("taurus:view", v, setView)}>
              {v}
            </Button>
          ))}
        </div>
        {view === "table" && (
          <label className="flex items-center gap-1 text-sm">
            Quick buy
            <Input className="w-20" inputMode="decimal" value={quick} onChange={(e) => pick("taurus:quick", e.target.value.replace(/[^\d.]/g, ""), setQuick)} />
          </label>
        )}
      </div>
      {tab === "auctions" && <p className="mb-3 text-sm text-muted-foreground">The prover settles an auction within about 5 minutes of bidding closing.</p>}

      {!launches ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[3/4]" />)}</div>
      ) : !shown.length ? (
        <p className="py-8 text-muted-foreground">{empty[tab] ?? "No tokens yet. Create the first one."}</p>
      ) : view === "grid" ? (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((r) => (
            <li key={r.id}>
              <Link href={`/launch?id=${r.id}`} className="block h-full border bg-card hover:border-foreground">
                <div className="relative">
                  <TokenImage src={r.image} token={r.token} symbol={r.symbol} className="aspect-square w-full border-0 border-b text-2xl" />
                  <span className="absolute top-1.5 left-1.5"><Mark warnings={r.warnings} canChange={canChange} /></span>
                  {r.fills.length > 1 && <Spark prices={r.fills.map((f) => f.price)} className="absolute right-1.5 bottom-1.5 h-8 w-20 bg-background/85 p-0.5" />}
                  {r.auctionLive && <Badge className="absolute bottom-1.5 left-1.5">Auction, {span(r.auctionLive.commitEnd - clockNow)} left</Badge>}
                </div>
                <div className="space-y-0.5 p-2 text-xs">
                  <h2 className="truncate text-sm font-semibold"><bdi>{r.name}</bdi></h2>
                  <p className="truncate text-muted-foreground">
                    <bdi>{r.symbol}</bdi>
                    {looksLikeCurrency(r.symbol) && <span className="text-warn"> not the currency</span>}
                  </p>
                  <p className="truncate text-muted-foreground">by {short(r.launcher)}</p>
                  <p className="flex flex-wrap items-center gap-x-2 text-sm tabular-nums">
                    <span className="font-semibold">{r.now ? "MC " : ""}{cap(r)}</span>
                    {r.now && <span className="text-muted-foreground">{age(r)}</span>}
                    {r.now && moved(r)}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Table className="tabular-nums">
          <TableHeader>
            <TableRow>
              <TableHead>Coin</TableHead>
              <TableHead>Last 24h</TableHead>
              <TableHead className="text-right">Market cap</TableHead>
              <TableHead className="text-right">Change</TableHead>
              <TableHead className="text-right">Age</TableHead>
              <TableHead className="text-right">24h volume</TableHead>
              <TableHead className="text-right">24h trades</TableHead>
              <TableHead>Rule check</TableHead>
              <TableHead><span className="sr-only">Quick buy</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`/launch?id=${r.id}`} className="flex items-center gap-2 hover:underline">
                    <TokenImage src={r.image} token={r.token} symbol={r.symbol} className="size-8 text-xs" />
                    <span className="max-w-40 truncate font-semibold"><bdi>{r.name}</bdi></span>
                    <bdi className="text-muted-foreground">{r.symbol}</bdi>
                  </Link>
                </TableCell>
                <TableCell><Spark prices={r.fills.map((f) => f.price)} className="block h-6 w-24" /></TableCell>
                <TableCell className="text-right">{cap(r)}</TableCell>
                <TableCell className="text-right">{r.now ? moved(r) : "—"}</TableCell>
                <TableCell className="text-right">{age(r)}</TableCell>
                <TableCell className="text-right">{r.now ? `${amount(r.volume)}${tape.complete ? "" : "…"}` : "—"}</TableCell>
                <TableCell className="text-right">{r.now ? `${r.trades}${tape.complete ? "" : "…"}` : "—"}</TableCell>
                <TableCell><Stamp warnings={r.warnings} canChange={canChange} /></TableCell>
                <TableCell className="text-right">{buyLink(r)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
