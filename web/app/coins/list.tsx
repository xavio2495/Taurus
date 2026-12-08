"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ChangePill, CopyAddress, Empty, Segmented, Stat } from "@/components/blocks";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { amount, firstSentence, span } from "../format";
import { useCoins, type Row } from "../rows";
import { Mark } from "../stamp";
import { looksLikeCurrency } from "../text";
import { TokenImage } from "../token-image";

const SORTS = [["New", "new"], ["Trending", "trending"], ["Movers", "movers"], ["Auctions", "auctions"], ["Oldest", "oldest"]] as const;
const GRID = "grid gap-4 sm:grid-cols-[repeat(auto-fill,minmax(280px,1fr))]";

function Card({ r, now, canChange }: { r: Row; now: number; canChange: boolean | null | undefined }) {
  const chip = "rounded-full border px-2 py-0.5 text-xs text-muted-foreground";
  return (
    <li className="relative flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 hover:border-foreground/40">
      <div className="flex items-center gap-3">
        <TokenImage src={r.image} token={r.token} symbol={r.symbol} className="size-11 rounded-full text-sm" pixels={96} />
        <div className="min-w-0 flex-1">
          {/* the whole card is this link; the buttons below sit above it */}
          <h2 className="truncate text-sm font-semibold">
            <Link href={`/trade?id=${r.id}`} className="after:absolute after:inset-0"><bdi>{r.name}</bdi></Link>
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            <bdi>{r.symbol}</bdi>
            {looksLikeCurrency(r.symbol) && <span className="text-warn"> not the currency</span>}, {r.preset}
          </p>
        </div>
        <Mark warnings={r.warnings} canChange={canChange} />
      </div>
      <p className="text-xl font-semibold tabular-nums">
        {r.now ? `${amount(r.now.marketCap)} ${r.quoteSymbol}` : r.now === null ? "Not trading yet" : "…"}
        {r.now && <span className="ml-2 text-xs font-normal text-muted-foreground">market cap</span>}
      </p>
      <dl className="grid grid-cols-3 gap-2">
        <Stat label="24h change" value={<ChangePill value={r.moved} />} />
        <Stat label="24h volume" value={r.counted ? amount(r.volume) : "—"} />
        <Stat label="24h trades" value={r.counted ? r.trades : "—"} />
      </dl>
      <p className="line-clamp-2 h-8 text-xs text-muted-foreground"><bdi>{firstSentence(r.description)}</bdi></p>
      <div className="relative z-10 flex flex-wrap items-center gap-2">
        <span className={chip}>
          {r.auctionLive ? `Auction, ${span(r.auctionLive.commitEnd - now)} left` : r.last ? `Last trade ${span(now - r.last)} ago` : "No trades in 24h"}
        </span>
        <CopyAddress address={r.token} label="token address" />
      </div>
    </li>
  );
}

export function Coins() {
  const router = useRouter();
  const sort = useSearchParams().get("tab") ?? "new";
  const [text, setText] = useState("");
  const [showTests, setShowTests] = useState(false);
  const { rows, canChange, now, loading, failed } = useCoins(showTests);

  useEffect(() => {
    const first = setTimeout(() => setShowTests(localStorage.getItem("taurus:tests") === "1"));
    return () => clearTimeout(first);
  }, []);

  const by = (list: Row[], key: (r: Row) => number) => [...list].sort((a, b) => key(b) - key(a));
  const wanted = text.trim().toLowerCase();
  const found = wanted ? rows.filter((r) => `${r.name} ${r.symbol} ${r.token}`.toLowerCase().includes(wanted)) : rows;
  const shown =
    sort === "trending" ? by(found, (r) => r.volume)
    : sort === "movers" ? by(found, (r) => Math.abs(r.moved ?? 0))
    : sort === "auctions" ? by(found, (r) => (r.auctionLive ? 1e9 : 0) + r.id).filter((r) => r.hasAuction)
    : sort === "oldest" ? by(found, (r) => -r.id)
    : found;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input aria-label="Filter coins" className="w-full sm:w-72" placeholder="Filter by name, ticker or address" value={text} onChange={(e) => setText(e.target.value)} />
        <Segmented label="Sort tokens" options={[...SORTS]} value={sort} onChange={(v) => router.replace(v === "new" ? "/coins" : `/coins?tab=${v}`, { scroll: false })} />
        <label className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
          <input type="checkbox" className="accent-link" checked={showTests}
            onChange={(e) => { setShowTests(e.target.checked); localStorage.setItem("taurus:tests", e.target.checked ? "1" : "0"); }} />
          Show test launches
        </label>
      </div>
      {sort === "auctions" && <p className="mb-3 text-sm text-muted-foreground">The prover settles an auction within about 5 minutes of bidding closing.</p>}
      {failed ? (
        <Empty>Could not read the tokens from testnet. Reload to try again.</Empty>
      ) : loading ? (
        <div className={GRID}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-60 rounded-xl" />)}</div>
      ) : !shown.length ? (
        <Empty>{wanted ? "No coin matches that." : sort === "auctions" ? "No auctions yet." : "No tokens yet. Create the first one."}</Empty>
      ) : (
        <ul className={GRID}>{shown.map((r) => <Card key={r.id} r={r} now={now} canChange={canChange} />)}</ul>
      )}
    </>
  );
}
