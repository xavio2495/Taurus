// The row above the list: what is busy, what is new, what is on sale, and a day of volume.
import Link from "next/link";
import type { AuctionSummary } from "./auction/data";
import { amount, span } from "./format";
import type { Launch } from "./launches";
import { TokenImage } from "./token-image";

type Row = Launch & { image?: string; volume: number; auctionLive?: AuctionSummary };

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 border p-3">
      <h2 className="mb-2 text-xs font-semibold text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Rows({ rows, value, empty }: { rows: Row[]; value: (r: Row) => string; empty: string }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={`/trade?id=${r.id}`} className="flex h-8 items-center gap-2 text-sm hover:bg-muted">
            <TokenImage src={r.image} token={r.token} symbol={r.symbol} className="size-6 text-[0.6rem]" pixels={48} />
            <bdi className="truncate font-medium">{r.symbol}</bdi>
            <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">{value(r)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** `hours` are the last 24 hourly volumes, oldest first; null while the day is still being read. */
export function Summary({ rows, hours, now }: { rows: Row[]; hours: number[] | null; now: number }) {
  const hot = [...rows].filter((r) => r.volume > 0).sort((a, b) => b.volume - a.volume).slice(0, 3);
  const fresh = [...rows].sort((a, b) => b.id - a.id).slice(0, 3);
  const live = rows.filter((r) => r.auctionLive).slice(0, 3);
  const top = hours ? Math.max(...hours, 0) : 0;
  const total = hours?.reduce((a, b) => a + b, 0) ?? 0;
  const area = hours && top > 0 ? `M0 40 ${hours.map((v, i) => `L${(i / 23) * 100} ${40 - (v / top) * 36}`).join(" ")} L100 40Z` : "";
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card title="Hot, 24h OKB"><Rows rows={hot} value={(r) => amount(r.volume)} empty={hours ? "No trades in 24h" : "Reading the day's trades…"} /></Card>
      <Card title="New"><Rows rows={fresh} value={(r) => (r.hasAuction ? "auction" : "pool")} empty="Nothing yet." /></Card>
      <Card title="Live auctions"><Rows rows={live} value={(r) => `${span(r.auctionLive!.commitEnd - now)} left`} empty="None open." /></Card>
      <Card title="24h volume">
        {!hours || !total ? (
          <p className="text-sm text-muted-foreground">{hours ? "No trades in 24h" : "Reading the day's trades…"}</p>
        ) : (
          <p className="text-lg font-semibold tabular-nums">{amount(total)} OKB</p>
        )}
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="mt-1 h-14 w-full text-primary" role="img"
          aria-label={hours ? `Volume by hour over the last day, ${amount(total)} OKB in all` : "Volume still being read"}>
          {area && <path d={area} fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
          <line x1="0" x2="100" y1="39.5" y2="39.5" stroke="var(--border)" vectorEffect="non-scaling-stroke" />
        </svg>
      </Card>
    </div>
  );
}
