"use client";

import Link from "next/link";
import { useState } from "react";
import { Copy, MoreHorizontal } from "lucide-react";
import { ChangePill, CopyAddress, Empty, Panel, Segmented } from "@/components/blocks";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { amount, firstSentence, short, span } from "./format";
import { useCoins, type Row } from "./rows";
import { Mark } from "./stamp";
import { TokenImage } from "./token-image";

const CHIPS = ["All", "Anti-snipe", "Flat 1%", "No fee", "Formula", "Auction"].map((c) => [c, c] as const);

const price = (r: Row) => (r.now ? `${amount(r.now.price)} ${r.quoteSymbol}` : r.now === null ? "Not trading yet" : "…");
const volume = (r: Row) => (r.counted ? amount(r.volume) : "—");
const icon = (r: Row, className = "size-8 rounded-full text-xs") => (
  <TokenImage src={r.image} token={r.token} symbol={r.symbol} className={className} pixels={64} />
);

// the newest four with their pictures large
function Featured({ rows, now }: { rows: Row[]; now: number }) {
  return (
    <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {rows.map((r, i) => (
        <li key={r.id} className="min-w-0">
          <Link href={`/trade?id=${r.id}`} className="block overflow-hidden rounded-xl border bg-card hover:border-foreground/40">
            <TokenImage src={r.image} token={r.token} symbol={r.symbol} className="aspect-[4/3] w-full border-0 text-2xl" pixels={400} first={i < 2} />
            <div className="space-y-1 p-3">
              <h3 className="truncate text-sm font-semibold"><bdi>{r.name}</bdi></h3>
              <p className="line-clamp-2 h-8 text-xs text-muted-foreground"><bdi>{firstSentence(r.description)}</bdi></p>
              <p className="flex justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate">by {short(r.launcher)}</span>
                <span className="shrink-0">{r.auctionLive ? `auction, ${span(r.auctionLive.commitEnd - now)} left` : r.now ? `${span(now - r.now.openedAt)} old` : ""}</span>
              </p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// the four busiest pools of the day
function Trends({ rows }: { rows: Row[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
      {rows.map((r) => (
        <li key={r.id} className="min-w-0">
          <Link href={`/trade?id=${r.id}`} className="block rounded-xl border bg-card p-3 hover:border-foreground/40">
            <span className="flex items-center gap-2">
              {icon(r)}
              <span className="min-w-0">
                <bdi className="block truncate text-sm font-semibold">{r.name}</bdi>
                <span className="block truncate text-xs text-muted-foreground"><bdi>{r.symbol}</bdi>, {r.preset}</span>
              </span>
            </span>
            <span className="mt-3 flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold tabular-nums">{price(r)}</span>
              <ChangePill value={r.moved} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Menu({ r }: { r: Row }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" />}>
        <MoreHorizontal aria-hidden="true" />
        <span className="sr-only">Actions for {r.symbol}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem render={<Link href={`/trade?id=${r.id}`} />}>Trade</DropdownMenuItem>
        <DropdownMenuItem render={<Link href={`/token?id=${r.id}`} />}>Details</DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigator.clipboard.writeText(r.token).catch(() => {})}>
          <Copy aria-hidden="true" /> Copy address
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Tokens({ rows, canChange }: { rows: Row[]; canChange: boolean | null | undefined }) {
  const [chip, setChip] = useState("All");
  const shown = rows.filter((r) => chip === "All" || (chip === "Auction" ? r.hasAuction : r.preset === chip));
  return (
    <Panel title="Tokens" action={<Segmented label="Rule" options={CHIPS} value={chip} onChange={setChip} />}>
      {!shown.length ? (
        <Empty>No tokens here yet.</Empty>
      ) : (
        <Table className="tabular-nums">
          <TableHeader>
            <TableRow>
              <TableHead>Coin</TableHead>
              <TableHead>Price</TableHead>
              <TableHead className="text-right">Liquidity, +5%</TableHead>
              <TableHead className="text-right">24h volume</TableHead>
              <TableHead className="text-right">Market cap</TableHead>
              <TableHead className="w-px"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r) => (
              <TableRow key={r.id} className="h-14">
                <TableCell>
                  <span className="flex items-center gap-2">
                    {icon(r)}
                    <span className="min-w-0">
                      <span className="flex items-center gap-1">
                        <Link href={`/trade?id=${r.id}`} className="max-w-48 truncate font-semibold hover:underline"><bdi>{r.name}</bdi></Link>
                        <span className="scale-75"><Mark warnings={r.warnings} canChange={canChange} /></span>
                      </span>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <bdi>{r.symbol}</bdi>
                        <CopyAddress address={r.token} label="token address" />
                      </span>
                    </span>
                  </span>
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-2">{price(r)} {r.now && <ChangePill value={r.moved} />}</span>
                </TableCell>
                <TableCell className="text-right">{r.now ? `${amount(r.now.depth)} ${r.quoteSymbol}` : "—"}</TableCell>
                <TableCell className="text-right">{volume(r)}</TableCell>
                <TableCell className="text-right">{r.now ? amount(r.now.marketCap) : "—"}</TableCell>
                <TableCell><Menu r={r} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}

function Leaderboard({ rows }: { rows: Row[] }) {
  const [end, setEnd] = useState("high");
  const traded = rows.filter((r) => r.volume > 0).sort((a, b) => (end === "high" ? b.volume - a.volume : a.volume - b.volume)).slice(0, 5);
  return (
    <Panel title="Leaderboard" action={<Segmented label="Volume" options={[["Highest", "high"], ["Lowest", "low"]]} value={end} onChange={setEnd} />}>
      {!traded.length ? (
        <Empty>No trades in 24h yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {traded.map((r) => (
            <li key={r.id}>
              <Link href={`/trade?id=${r.id}`} className="flex items-center gap-2 text-xs tabular-nums hover:underline">
                {icon(r)}
                <span className="min-w-0 flex-1">
                  <bdi className="block truncate text-sm font-semibold">{r.symbol}</bdi>
                  <span className="block truncate text-muted-foreground">{amount(r.volume)} {r.quoteSymbol} traded</span>
                </span>
                <span className="text-right">
                  <span className="block">{r.now ? amount(r.now.price) : "—"}</span>
                  <ChangePill value={r.moved} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Activity({ rows, now }: { rows: Row[]; now: number }) {
  const [what, setWhat] = useState("trades");
  const items =
    what === "trades"
      ? rows.flatMap((r) => r.fills.map((f) => ({ r, key: `${f.tx}${f.price}`, at: f.time, tone: f.buy ? "text-proved" : "text-warn", text: `${f.buy ? "Bought" : "Sold"} ${amount(f.tokens)}`, side: `${span(now - f.time)} ago` })))
          .sort((a, b) => b.at - a.at)
      : what === "new"
        ? rows.map((r) => ({ r, key: `n${r.id}`, at: r.id, tone: "", text: `${r.preset} rule`, side: r.now ? `${span(now - r.now.openedAt)} ago` : "" }))
        : rows.filter((r) => r.hasAuction).map((r) => ({ r, key: `a${r.id}`, at: r.id, tone: "", text: r.auctionLive ? "Bidding open" : "Bidding closed", side: r.auctionLive ? `${span(r.auctionLive.commitEnd - now)} left` : "" }));
  return (
    <Panel title="Live activity" action={<Segmented label="Activity" options={[["Trades", "trades"], ["New", "new"], ["Auctions", "auctions"]]} value={what} onChange={setWhat} />}>
      {!items.length ? (
        <Empty>Nothing yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {items.slice(0, 8).map((i) => (
            <li key={i.key}>
              <Link href={what === "auctions" ? `/auction?id=${i.r.id}` : `/trade?id=${i.r.id}`} className="flex items-center gap-2 text-xs hover:underline">
                {icon(i.r)}
                <span className="min-w-0 flex-1">
                  <bdi className="block truncate text-sm font-semibold">{i.r.symbol}</bdi>
                  <span className={`block truncate ${i.tone || "text-muted-foreground"}`}>{i.text}</span>
                </span>
                <span className="shrink-0 text-muted-foreground">{i.side}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function Overview() {
  const { rows, canChange, now, loading, failed } = useCoins();
  if (failed) return <Empty>Could not read the tokens from testnet. Reload to try again.</Empty>;
  if (loading)
    return <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[4/5] rounded-xl" />)}</div>;
  const trending = [...rows].filter((r) => r.now).sort((a, b) => b.volume - a.volume || b.id - a.id).slice(0, 4);
  return (
    <div className="space-y-6">
      <Featured rows={rows.slice(0, 4)} now={now} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <section aria-label="Market trends">
            <h2 className="mb-3 text-sm font-semibold">Market trends</h2>
            <Trends rows={trending} />
          </section>
          <Tokens rows={rows} canChange={canChange} />
        </div>
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-1">
          <Leaderboard rows={rows} />
          <Activity rows={rows} now={now} />
        </div>
      </div>
    </div>
  );
}
