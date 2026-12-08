"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listAuctions, type AuctionSummary } from "./auction/data";
import { contractsCanChange, warningsOf } from "./badge";
import { client } from "./chain";
import { LAUNCH } from "./deployments";
import { amount, percent, short, span } from "./format";
import { current, useLaunches, type Launch, type Now } from "./launches";
import { readMetadata } from "./metadata";
import { Spark, moves } from "./spark";
import { Summary } from "./summary";
import { Mark, Stamp } from "./stamp";
import { change, fill, totals, type Fill } from "./stats";
import { useTape } from "./tape";
import { looksLikeCurrency } from "./text";
import { TokenImage } from "./token-image";

// launches made while testing: reachable by their address, out of the way here
const HIDDEN = new Set<number>(LAUNCH.hiddenLaunchIds);
const TABS = [["trending", "Trending"], ["movers", "Movers"], ["new", "New"], ["auctions", "Auctions"], ["oldest", "Oldest"], ["last", "Last trade"]];
const WINDOWS = [["5m", 300], ["1h", 3600], ["6h", 21_600], ["24h", 86_400]] as const;
type Extra = { image?: string; now?: Now | null; warnings?: number | null };
type Row = Launch & Extra & {
  auctionLive?: AuctionSummary; fills: Fill[]; moved: number | null; volume: number; trades: number; last: number;
};

// where the price now sits between the day's lowest and highest
function Range({ prices, price }: { prices: number[]; price?: number }) {
  if (!price) return <span className="text-muted-foreground">—</span>;
  const low = Math.min(...prices, price);
  const high = Math.max(...prices, price);
  const at = high === low ? 0.5 : (price - low) / (high - low);
  return (
    <span className="relative block h-1 w-20 bg-muted" role="img" aria-label={`Low ${amount(low)}, now ${amount(price)}, high ${amount(high)}`} title={`${amount(low)} to ${amount(high)}`}>
      <span className="absolute top-1/2 h-3 w-0.5 -translate-y-1/2 bg-primary" style={{ left: `${at * 100}%` }} />
    </span>
  );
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
  const [showTests, setShowTests] = useState(false);

  useEffect(() => {
    const tick = () => setNow(Date.now() / 1000);
    const first = setTimeout(() => {
      tick();
      setView(localStorage.getItem("taurus:view") ?? "grid");
      setQuick(localStorage.getItem("taurus:quick") ?? "0.01");
      setShowTests(localStorage.getItem("taurus:tests") === "1");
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

  const rows: Row[] = (launches ?? []).filter((l) => showTests || !HIDDEN.has(l.id)).map((l) => {
    const fills = tape.clock ? (byPool.get(l.poolId) ?? []).map((s) => fill(s, l, tape.clock!)) : [];
    const more = extra[l.id] ?? {};
    const all = totals(fills);
    return {
      ...l, ...more, fills,
      auctionLive: auctions.find((a) => a.launchId === l.id && a.phase === "commit" && a.commitEnd > clockNow),
      // unknown until the scan reaches back across the chosen window
      // the scan has to reach back across the window, or to the pool's opening if that is nearer
      moved: more.now && tape.covered >= Math.min(window_, clockNow - more.now.openedAt) ? change(fills, more.now.price, clockNow, window_) : null,
      volume: all.volume, trades: all.buys + all.sells, last: all.last,
    };
  });
  // OKB traded in each of the last 24 hours, on the tokens listed here that are priced in it. The scan only
  // has to reach back to the oldest listed pool's opening.
  const oldest = Math.max(0, ...rows.map((r) => (r.now ? clockNow - r.now.openedAt : 0)));
  const hours = rows.every((r) => r.now !== undefined) && (tape.complete || tape.covered >= Math.min(oldest, 86_400))
    ? rows.filter((r) => r.quoteSymbol === "OKB").flatMap((r) => r.fills).reduce((out, f) => {
        const ago = Math.floor((clockNow - f.time) / 3600);
        if (ago >= 0 && ago < 24) out[23 - ago] += f.quote;
        return out;
      }, Array<number>(24).fill(0))
    : null;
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
  const moved = (r: Row) => <span className={tone(r.moved)}>{r.moved === null ? "—" : percent(r.moved)}</span>;
  const buyLink = (r: Row) =>
    r.now && (
      <Link href={`/trade?id=${r.id}&buy=${encodeURIComponent(quick)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
        Quick buy {quick} {r.quoteSymbol}
      </Link>
    );
  const pick = (key: string, value: string, set: (v: string) => void) => {
    set(value);
    localStorage.setItem(key, value);
  };

  return (
    <>
      <Summary rows={rows} hours={hours} now={clockNow} />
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
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          <input type="checkbox" className="accent-primary" checked={showTests}
            onChange={(e) => { setShowTests(e.target.checked); localStorage.setItem("taurus:tests", e.target.checked ? "1" : "0"); }} />
          Show test launches
        </label>
        {view === "table" && (
          <label className="flex items-center gap-1 text-sm">
            Quick buy
            <Input className="w-20" inputMode="decimal" value={quick} onChange={(e) => pick("taurus:quick", e.target.value.replace(/[^\d.]/g, ""), setQuick)} />
          </label>
        )}
      </div>
      {tab === "auctions" && <p className="mb-3 text-sm text-muted-foreground">The prover settles an auction within about 5 minutes of bidding closing.</p>}

      {!launches ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[3/4]" />)}</div>
      ) : !shown.length ? (
        <p className="py-8 text-muted-foreground">{empty[tab] ?? "No tokens yet. Create the first one."}</p>
      ) : view === "grid" ? (
        // a full page of tiles stretches to the edges; a handful keeps its size instead of turning into posters
        <ul className={`grid grid-cols-2 gap-3 ${shown.length >= 6 ? "sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]" : "sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]"}`}>
          {shown.map((r, i) => (
            <li key={r.id}>
              <Link href={`/trade?id=${r.id}`} className="block h-full border bg-card hover:border-foreground">
                <div className="relative">
                  <TokenImage src={r.image} token={r.token} symbol={r.symbol} className="aspect-square w-full border-0 border-b text-2xl" pixels={320} first={i < 2} />
                  <span className="absolute top-1.5 left-1.5"><Mark warnings={r.warnings} canChange={canChange} /></span>
                  {moves(r.fills.map((f) => f.price)) && (
                    // over a darkened foot of the picture, so it reads on any photo
                    <span className="absolute inset-x-0 bottom-0 flex h-14 items-end justify-end bg-linear-to-t from-black/75 to-transparent p-1.5">
                      <Spark prices={r.fills.map((f) => f.price)} flat="text-white" className="h-8 w-20" />
                    </span>
                  )}
                  {r.auctionLive && <Badge className="absolute top-1.5 right-1.5">Auction, {span(r.auctionLive.commitEnd - clockNow)} left</Badge>}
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
              <TableHead className="w-[28%]">Coin</TableHead>
              <TableHead className="w-[14%]">Last 24h</TableHead>
              <TableHead>24h range</TableHead>
              <TableHead className="text-right">Market cap</TableHead>
              <TableHead className="text-right">Change</TableHead>
              <TableHead className="text-right">Age</TableHead>
              <TableHead className="text-right">24h volume</TableHead>
              <TableHead className="text-right">24h trades</TableHead>
              <TableHead className="w-[14%]">Rule check</TableHead>
              <TableHead className="w-px"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r) => (
              <TableRow key={r.id} className="h-12">
                <TableCell>
                  <Link href={`/trade?id=${r.id}`} className="flex items-center gap-2 hover:underline">
                    <TokenImage src={r.image} token={r.token} symbol={r.symbol} className="size-8 text-xs" pixels={64} />
                    <span className="max-w-40 truncate font-semibold"><bdi>{r.name}</bdi></span>
                    <bdi className="text-muted-foreground">{r.symbol}</bdi>
                  </Link>
                </TableCell>
                <TableCell><Spark prices={r.fills.map((f) => f.price)} className="block h-6 w-full max-w-64 min-w-24" /></TableCell>
                <TableCell><Range prices={r.fills.map((f) => f.price)} price={r.now?.price} /></TableCell>
                <TableCell className="text-right">{cap(r)}</TableCell>
                <TableCell className="text-right">{r.now ? moved(r) : "—"}</TableCell>
                <TableCell className="text-right">{age(r)}</TableCell>
                <TableCell className="text-right">{r.now && (tape.complete || tape.covered >= clockNow - r.now.openedAt) ? amount(r.volume) : "—"}</TableCell>
                <TableCell className="text-right">{r.now && (tape.complete || tape.covered >= clockNow - r.now.openedAt) ? r.trades : "—"}</TableCell>
                <TableCell><Stamp warnings={r.warnings} canChange={canChange} /></TableCell>
                <TableCell>
                  <span className="flex justify-end gap-1">
                    {buyLink(r)}
                    <Link href={`/trade?id=${r.id}`} className={buttonVariants({ size: "sm" })}>Trade</Link>
                    <Link href={`/token?id=${r.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>Details</Link>
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
