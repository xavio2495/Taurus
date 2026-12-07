"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fetchMarket } from "../../../circuits/checker/market.js";
import { RPC } from "../chain";
import { ADDRESSES, EXPLORER, LAUNCH } from "../deployments";
import { amount, percent, short, span } from "../format";
import type { Metadata } from "../metadata";
import { inText, looksLikeCurrency } from "../text";
import { TokenImage } from "../token-image";
import { Chart } from "./chart";
import { scan, type History as Past } from "./history";

const factory = LAUNCH.LaunchFactory as Address;
const TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";

export type TokenInfo = {
  token: Address; quote: Address; auction: Address; poolId: `0x${string}`; launcher: Address;
  name: string; symbol: string; quoteSymbol: string; quoteDecimals: number;
};
type Figures = { open: false } | { open: true; price: number; marketCap: number; change24h: number; sinceOpen: boolean; openedAt: number };

const tone = (change: number) => (change > 5e-5 ? "text-proved" : change < -5e-5 ? "text-warn" : "");

/** The token's header; its figures are refreshed and handed to the rest of the page. */
export function Market({ id, info, metadata, children }: {
  id: bigint; info: TokenInfo; metadata: Metadata | null; children: (market: Figures | undefined) => ReactNode;
}) {
  const [market, setMarket] = useState<Figures>();
  const [now, setNow] = useState(0);

  useEffect(() => {
    let alive = true;
    const read = () =>
      fetchMarket(RPC, { factory, stateView: ADDRESSES.StateView }, Number(id)).then(
        (m) => {
          if (!alive) return;
          const figures = m as Figures;
          if (figures.open && !(figures.change24h > -0.9999)) figures.change24h = NaN; // unknown, not a crash
          setMarket(figures);
          setNow(Date.now() / 1000);
        },
        () => {},
      );
    const first = setTimeout(read);
    const timer = setInterval(read, 20_000);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [id]);

  return (
    <>
      <header className="flex flex-wrap items-start gap-4">
        <TokenImage src={metadata?.image} token={info.token} symbol={info.symbol} className="size-20" />
        {/* basis 0: the text stays beside the picture however long it gets */}
        <div className="min-w-0 flex-1 basis-0">
          <h1 className="text-2xl font-bold break-words">
            <bdi>{info.name}</bdi> <bdi className="font-normal text-muted-foreground">{info.symbol}</bdi>
          </h1>
          {looksLikeCurrency(info.symbol) && (
            <p className="text-sm text-warn">This token calls itself <bdi>{info.symbol}</bdi>. It is not that currency.</p>
          )}
          <p className="text-sm text-muted-foreground">
            by <a className="underline" href={EXPLORER + info.launcher} target="_blank" rel="noopener noreferrer">{short(info.launcher)}</a>
            {BigInt(info.poolId) !== BigInt(0) && `, opened ${market?.open ? span(now - market.openedAt) : "…"} ago`}. Token{" "}
            <a className="underline" href={EXPLORER + info.token} target="_blank" rel="noopener noreferrer">{short(info.token)}</a>
          </p>
        </div>
        {BigInt(info.poolId) !== BigInt(0) && !market?.open && <Skeleton className="h-14 w-full sm:w-96" />}
        {market?.open && (
          <dl className="flex min-h-14 w-full gap-6 tabular-nums sm:w-96">
            <div>
              <dt className="text-sm text-muted-foreground">Market cap</dt>
              <dd className="text-xl font-semibold">{amount(market.marketCap)} {info.quoteSymbol}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Price</dt>
              <dd className="text-xl font-semibold">{amount(market.price)} {info.quoteSymbol}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{market.sinceOpen ? "Since open" : "24h"}</dt>
              <dd className={`text-xl font-semibold ${tone(market.change24h)}`}>{percent(market.change24h)}</dd>
            </div>
          </dl>
        )}
      </header>
      {metadata && (metadata.description || metadata.links.length > 0) && (
        <div className="mt-3 max-w-2xl text-sm">
          <p className="text-muted-foreground">From the creator, not checked by anyone:</p>
          <p className="break-words whitespace-pre-line">{metadata.description}</p>
          {metadata.links.map((l) => (
            <a key={l.url} className="mr-3 underline" href={l.url} target="_blank" rel="noopener noreferrer nofollow">{l.domain}</a>
          ))}
        </div>
      )}
      {children(market)}
    </>
  );
}

/** Chart, trades and holders, filled in as the log scan moves forward. */
export function History({ info, market }: { info: TokenInfo; market: Figures | undefined }) {
  const [past, setPast] = useState<{ history: Past; done: boolean } | "error">();
  const open = BigInt(info.poolId) !== BigInt(0);
  // rescan when the price moves, which means somebody traded
  const price = market?.open ? market.price : 0;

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

  if (!open) return null;
  if (past === "error") return <p className="border p-4">Could not read the trade history from testnet. Reload to try again.</p>;
  const trades = past?.history.trades ?? [];
  const labels: Record<string, string> = {
    [ADDRESSES.PoolManager.toLowerCase()]: "Liquidity pool",
    [factory.toLowerCase()]: "Launch factory",
    [info.auction.toLowerCase()]: "Auction",
  };
  const holders = Object.entries(past?.history.balances ?? {})
    .map(([address, value]) => ({ address, tokens: Number(value) / 1e18 }))
    .filter((h) => h.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
  const total = holders.reduce((sum, h) => sum + h.tokens, 0);

  return (
    <>
      {!past?.done && <p className="text-sm text-muted-foreground" role="status">Reading the trade history…</p>}
      <Chart trades={trades} />
      <section>
        <h2 className="text-lg font-semibold">Trades</h2>
        {!trades.length ? (
          <p className="mt-2 text-muted-foreground">{past?.done ? "No trades yet." : "Looking for trades…"}</p>
        ) : (
          <Table className="tabular-nums">
            <TableHeader>
              <TableRow>
                <TableHead>Trader</TableHead>
                <TableHead>Side</TableHead>
                <TableHead className="text-right">{inText(info.symbol)}</TableHead>
                <TableHead className="text-right">{info.quoteSymbol}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {trades.slice(-15).reverse().map((t, i) => (
                <TableRow key={`${t.tx}${i}`}>
                  <TableCell>
                    <a className="underline" href={TX + t.tx} target="_blank" rel="noopener noreferrer">{t.trader ? short(t.trader) : short(t.tx)}</a>
                  </TableCell>
                  <TableCell className={t.buy ? "text-proved" : "text-warn"}>{t.buy ? "Buy" : "Sell"}</TableCell>
                  <TableCell className="text-right">{amount(t.tokens)}</TableCell>
                  <TableCell className="text-right">{amount(t.quote)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      <section>
        <h2 className="text-lg font-semibold">Holders</h2>
        {!holders.length ? (
          <p className="mt-2 text-muted-foreground">Counting…</p>
        ) : (
          <Table className="tabular-nums">
            <TableHeader>
              <TableRow>
                <TableHead>Address</TableHead>
                <TableHead className="text-right">Share</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {holders.slice(0, 10).map((h) => (
                <TableRow key={h.address}>
                  <TableCell>
                    <a className="underline" href={EXPLORER + h.address} target="_blank" rel="noopener noreferrer">
                      {labels[h.address] ?? short(h.address)}
                    </a>
                    {h.address === info.launcher.toLowerCase() && " (creator)"}
                  </TableCell>
                  <TableCell className="text-right">{h.tokens / total < 0.0001 ? "<0.01%" : percent(h.tokens / total).replace("+", "")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  );
}
