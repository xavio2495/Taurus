"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RPC } from "../chain";
import { ADDRESSES, EXPLORER, LAUNCH } from "../deployments";
import { amount, percent, short, span } from "../format";
import { current, type Now } from "../launches";
import type { Metadata } from "../metadata";
import { change, fill, timeOf, totals, type Clock, type Fill } from "../stats";
import { useTape } from "../tape";
import { inText, looksLikeCurrency } from "../text";
import { TokenImage } from "../token-image";
import { Chart } from "./chart";
import { scan, type History as Past } from "./history";

const factory = LAUNCH.LaunchFactory as Address;
const TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";
const RANGES = [["5m", 300], ["1h", 3600], ["4h", 14_400], ["D", 86_400]] as const;

export type TokenInfo = {
  token: Address; quote: Address; auction: Address; poolId: `0x${string}`; launcher: Address;
  name: string; symbol: string; quoteSymbol: string; quoteDecimals: number;
};
type Live = { now: Now | null | undefined; clock: Clock | undefined; fills: Fill[] };

const tone = (n: number) => (n > 5e-5 ? "text-proved" : n < -5e-5 ? "text-warn" : "");

/** The header row, and the pool's live figures handed to the rest of the page. */
export function Page({ id, info, metadata, children }: {
  id: bigint; info: TokenInfo; metadata: Metadata | null; children: (live: Live) => ReactNode;
}) {
  const [now, setNow] = useState<Now | null>();
  const [time, setTime] = useState(0);
  const [copied, setCopied] = useState(false);
  const tape = useTape();
  const open = BigInt(info.poolId) !== BigInt(0);
  const tokenIs0 = BigInt(info.token) < BigInt(info.quote);

  useEffect(() => {
    let alive = true;
    const read = () =>
      current({ poolId: info.poolId, tokenIs0, quoteDecimals: info.quoteDecimals }).then(
        (found) => {
          if (!alive) return;
          setNow(found);
          setTime(Date.now() / 1000);
        },
        () => {},
      );
    const first = setTimeout(read);
    const timer = setInterval(() => !document.hidden && read(), 20_000);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [id, info.poolId, info.quoteDecimals, tokenIs0]);

  const fills = useMemo(
    () => (tape.clock ? tape.swaps.filter((s) => s.pool === info.poolId).map((s) => fill(s, { tokenIs0, quoteDecimals: info.quoteDecimals }, tape.clock!)) : []),
    [tape, info.poolId, info.quoteDecimals, tokenIs0],
  );
  // a pool younger than a day only needs the scan to reach back to its opening
  const scanned = !!now && (tape.complete || tape.covered >= time - now.openedAt);
  const moved = now && scanned ? change(fills, now.price, time, 86_400) : null;
  const figure = (label: string, value: ReactNode, big = false) => (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`font-semibold ${big ? "text-2xl" : "text-sm"}`}>{value}</dd>
    </div>
  );

  return (
    <>
      <header className="flex flex-wrap items-start gap-3">
        <TokenImage src={metadata?.image} token={info.token} symbol={info.symbol} className="size-16" first />
        {/* basis 0: the text stays beside the picture however long it gets */}
        <div className="min-w-0 flex-1 basis-0">
          <h1 className="text-xl font-bold break-words">
            <bdi>{info.name}</bdi> <bdi className="font-normal text-muted-foreground">{info.symbol}</bdi>
          </h1>
          {looksLikeCurrency(info.symbol) && (
            <p className="text-sm text-warn">This token calls itself <bdi>{info.symbol}</bdi>. It is not that currency.</p>
          )}
          <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
            <button
              type="button" className="min-h-6 min-w-6 underline"
              onClick={() => navigator.clipboard.writeText(info.token).then(() => setCopied(true), () => {})}
            >
              {copied ? "Copied" : `${short(info.token)} ⧉`}
              <span className="sr-only">, copy token address</span>
            </button>
            <span>by <a className="underline" href={EXPLORER + info.launcher} target="_blank" rel="noopener noreferrer">{short(info.launcher)}</a></span>
            {open && <span>opened {now ? span(time - now.openedAt) : "…"} ago</span>}
            {metadata?.links.map((l) => (
              <a key={l.url} className="underline" href={l.url} target="_blank" rel="noopener noreferrer nofollow" title="Given by the creator, not checked">{l.domain}</a>
            ))}
            <a className="underline" href={EXPLORER + info.token} target="_blank" rel="noopener noreferrer">Explorer</a>
          </p>
        </div>
        {open && !now && <Skeleton className="h-14 w-full md:w-[26rem]" />}
        {now && (
          <dl className="flex min-h-14 w-full flex-wrap items-end gap-x-6 gap-y-1 tabular-nums md:w-auto md:justify-end md:text-right">
            {figure("Market cap", `${amount(now.marketCap)} ${info.quoteSymbol}`, true)}
            {figure("Price", `${amount(now.price)} ${info.quoteSymbol}`)}
            {figure("24h change", <span className={moved === null ? "" : tone(moved)}>{moved === null ? "—" : percent(moved)}</span>)}
            {figure("24h volume", scanned ? `${amount(totals(fills).volume)} ${info.quoteSymbol}` : "—")}
            {figure("Supply", amount(now.supply))}
          </dl>
        )}
      </header>
      {children({ now, clock: tape.clock, fills })}
    </>
  );
}

export function Stats({ fills, unit }: { fills: Fill[]; unit: string }) {
  const t = totals(fills);
  return (
    <dl className="grid grid-cols-3 border p-3 text-center text-sm tabular-nums">
      <div><dt className="text-xs text-muted-foreground">24h volume</dt><dd className="font-semibold">{amount(t.volume)} {unit}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Buys</dt><dd className="font-semibold text-proved">{t.buys}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Sells</dt><dd className="font-semibold text-warn">{t.sells}</dd></div>
    </dl>
  );
}

/** The chart, and tabs for trades, holders and what is said about the token. */
export function Board({ info, now, clock, fills, children }: Live & { info: TokenInfo; children: ReactNode }) {
  const [past, setPast] = useState<{ history: Past; done: boolean } | "error">();
  const [range, setRange] = useState<number>(300);
  const [asCap, setAsCap] = useState(false);
  const open = BigInt(info.poolId) !== BigInt(0);
  // rescan when the price moves, which means somebody traded
  const price = now?.price ?? 0;

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const pool = {
      token: info.token, poolId: info.poolId, poolManager: ADDRESSES.PoolManager,
      tokenIs0: BigInt(info.token) < BigInt(info.quote), quoteDecimals: info.quoteDecimals,
    };
    const timer = setTimeout(() => {
      scan(RPC, pool, (history, done) => alive && setPast({ history, done }), () => alive).catch(() => alive && setPast("error"));
    });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, price, info.token, info.poolId, info.quote, info.quoteDecimals]);

  const history = past && past !== "error" ? past : undefined;
  const trades = history?.history.trades ?? [];
  // the pool's whole history gives the candles; until it is read, the last day from the shared scan does
  const points = clock && trades.length ? trades.map((t) => ({ time: timeOf(t.block, clock), price: t.price })) : fills;
  const labels: Record<string, string> = {
    [ADDRESSES.PoolManager.toLowerCase()]: "Liquidity pool",
    [factory.toLowerCase()]: "Launch factory",
    [info.auction.toLowerCase()]: "Auction",
  };
  const holders = Object.entries(history?.history.balances ?? {})
    .map(([address, value]) => ({ address, tokens: Number(value) / 1e18 }))
    .filter((h) => h.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
  const total = holders.reduce((sum, h) => sum + h.tokens, 0);
  const reading = past === "error" ? "Could not read the history from testnet. Reload to try again." : history?.done ? "" : "Reading the history…";

  return (
    <>
      {open ? (
        <section aria-label="Chart">
          <div className="mb-1 flex flex-wrap justify-between gap-2">
            <div role="group" aria-label="Candle length" className="flex">
              {RANGES.map(([label, seconds]) => (
                <Button key={label} size="sm" variant={range === seconds ? "secondary" : "ghost"} aria-pressed={range === seconds} onClick={() => setRange(seconds)}>{label}</Button>
              ))}
            </div>
            <div role="group" aria-label="Chart shows" className="flex">
              {[false, true].map((cap) => (
                <Button key={String(cap)} size="sm" variant={asCap === cap ? "secondary" : "ghost"} aria-pressed={asCap === cap} onClick={() => setAsCap(cap)}>{cap ? "MCap" : "Price"}</Button>
              ))}
            </div>
          </div>
          <Chart points={points} now={clock?.headTime ?? 0} seconds={range} scale={asCap ? (now?.supply ?? 0) : 1} unit={`${asCap ? "Market cap" : "Price"}, ${info.quoteSymbol}`} />
        </section>
      ) : (
        <p className="border p-4 text-muted-foreground">The chart and trades start when the pool opens.</p>
      )}

      <Tabs defaultValue={open ? "trades" : "about"}>
        <TabsList>
          <TabsTrigger value="trades">Trades</TabsTrigger>
          <TabsTrigger value="holders">Holders</TabsTrigger>
          <TabsTrigger value="about">About</TabsTrigger>
        </TabsList>
        <TabsContent value="trades">
          {reading && open && <p className="py-2 text-xs text-muted-foreground" role="status">{reading}</p>}
          {!trades.length ? (
            <p className="py-4 text-muted-foreground">{!open || history?.done ? "No trades yet." : "Looking for trades…"}</p>
          ) : (
            <Table className="tabular-nums">
              <TableHeader>
                <TableRow>
                  <TableHead>Trader</TableHead>
                  <TableHead>Side</TableHead>
                  <TableHead className="text-right">{inText(info.symbol)}</TableHead>
                  <TableHead className="text-right">{info.quoteSymbol}</TableHead>
                  <TableHead className="text-right">Age</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {trades.slice(-25).reverse().map((t, i) => (
                  <TableRow key={`${t.tx}${i}`}>
                    <TableCell>
                      <a className="underline" href={TX + t.tx} target="_blank" rel="noopener noreferrer">{t.trader ? short(t.trader) : short(t.tx)}</a>
                    </TableCell>
                    <TableCell className={t.buy ? "text-proved" : "text-warn"}>{t.buy ? "Buy" : "Sell"}</TableCell>
                    <TableCell className="text-right">{amount(t.tokens)}</TableCell>
                    <TableCell className="text-right">{amount(t.quote)}</TableCell>
                    <TableCell className="text-right">{clock ? span(clock.headTime - timeOf(t.block, clock)) : "…"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>
        <TabsContent value="holders">
          {!holders.length ? (
            <p className="py-4 text-muted-foreground">{!open ? "No holders until the sale." : "Counting…"}</p>
          ) : (
            <Table className="tabular-nums">
              <TableHeader>
                <TableRow>
                  <TableHead>Address</TableHead>
                  <TableHead className="text-right">Share</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {holders.slice(0, 20).map((h) => (
                  <TableRow key={h.address}>
                    <TableCell>
                      <a className="underline" href={EXPLORER + h.address} target="_blank" rel="noopener noreferrer">{labels[h.address] ?? short(h.address)}</a>
                      {h.address === info.launcher.toLowerCase() && " (creator)"}
                    </TableCell>
                    <TableCell className="text-right">{h.tokens / total < 0.0001 ? "<0.01%" : percent(h.tokens / total).replace("+", "")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>
        <TabsContent value="about">{children}</TabsContent>
      </Tabs>
    </>
  );
}
