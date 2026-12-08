"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, CircleAlert, CircleCheck, Gavel, Lock, LockOpen } from "lucide-react";
import { CopyAddress, Crumbs, Panel, Stat, VerifiedOnChain } from "@/components/blocks";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { card } from "../../../circuits/checker/card.js";
import { fetchRule, fetchStatus } from "../../../circuits/checker/chain.js";
import type { check } from "../../../circuits/checker/check.js";
import { listAuctions, type AuctionSummary } from "../auction/data";
import { contractsCanChange } from "../badge";
import { CHECK_RPCS, RPC, client } from "../chain";
import { checkRule } from "../check";
import { ADDRESSES, EXPLORER, LAUNCH } from "../deployments";
import { amount, percent, short, span } from "../format";
import { current, useLaunches, type Launch, type Now } from "../launches";
import { Bonds } from "../launch/bonds";
import { scan, type History } from "../launch/history";
import { within } from "../launch/wallet";
import { readMetadata, type Metadata } from "../metadata";
import { Stamp } from "../stamp";
import { fill, timeOf, totals } from "../stats";
import { useTape } from "../tape";
import { looksLikeCurrency } from "../text";
import { TokenImage } from "../token-image";
import { AreaChart } from "../trade/area-chart";
import { bars } from "../trade/series";
import { Hint, Ring } from "../ui";

const factory = LAUNCH.LaunchFactory as `0x${string}`;
type Rule = { r: ReturnType<typeof check>; sha: string; circuit: string };

// a few words for each line of the card; the sentence itself is behind the row
const TITLES: [RegExp, string][] = [
  [/always sell|sell.*blocked/i, "Selling"], [/charges at most|fee above|% fee/i, "Highest fee"], [/never rises|can rise/i, "Fee after you trade"],
  [/same for every|depends on trade/i, "Same fee for all"], [/buy under|Buys are|buy can be blocked/i, "Buy cap per swap"],
  [/wired|change the rule's phase/i, "What moves the phase"], [/phase/i, "Phase timing"], [/liquidity/i, "Liquidity"],
];
const title = (text: string) => TITLES.find(([pattern]) => pattern.test(text))?.[1] ?? "Rule";

// the figure behind a proved line, so it reads without opening it; taken from the check, not from the sentence
function figure(name: string, r: Rule["r"]): string {
  const fee = Math.max(r.maxBuy?.bps ?? 0, r.maxSell?.bps ?? 0);
  const values: Record<string, string> = {
    Selling: "Always",
    "Highest fee": `${fee / 100}%`,
    "Fee after you trade": "Never rises",
    "Same fee for all": "Yes",
    "Buy cap per swap": r.freeBuyBucket >= 63 ? "No cap" : `${+(100 * 2 ** (r.freeBuyBucket - 40)).toPrecision(2)}% / swap`,
    "What moves the phase": "Age, volume",
    "Phase timing": `${r.states.length} phase${r.states.length > 1 ? "s" : ""}`,
    Liquidity: "Locked",
  };
  return values[name] ?? "";
}

export function Token() {
  const list = useLaunches();
  const [id, setId] = useState<number | null>();
  // read in the browser so the page stays a static file
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("id") ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL is only known in the browser
    setId(/^\d+$/.test(raw) ? Number(raw) : null);
  }, []);

  if (id === null) return <p>No token chosen. <Link className="underline" href="/">Pick one from the list.</Link></p>;
  if (list === "error") return <p role="alert" className="text-warn">Could not read testnet. Reload to try again.</p>;
  if (!list || id === undefined) return <Skeleton className="h-96" />;
  const launch = list.find((l) => l.id === id);
  return launch ? <Overview key={launch.id} launch={launch} /> : <p>There is no token {id}.</p>;
}

function Overview({ launch }: { launch: Launch }) {
  const open = BigInt(launch.poolId) !== BigInt(0);
  const [meta, setMeta] = useState<Metadata | null>(null);
  const [now, setNow] = useState<Now | null>();
  const [time, setTime] = useState(0);
  const [rule, setRule] = useState<Rule | "refused" | "error">();
  const [canChange, setCanChange] = useState<boolean | null>();
  const [past, setPast] = useState<History>();
  const [auction, setAuction] = useState<AuctionSummary>();
  const { clock, swaps, complete, covered } = useTape();

  useEffect(() => {
    readMetadata(launch.id).then(setMeta);
    current(launch).then((n) => {
      setNow(n);
      setTime(Date.now() / 1000);
    }, () => {});
    within(
      // throws if the bytes on the processor are not the ones the factory recorded
      fetchRule(CHECK_RPCS, factory, launch.id).then(async (found) => ({ r: await checkRule(found.bytes), sha: found.sha, circuit: String(found.circuitId) })),
    ).then(setRule, (e: Error) => setRule(/rule schema's shape/.test(e.message) ? "refused" : "error"));
    contractsCanChange().then(setCanChange);
    if (launch.hasAuction && !open) {
      listAuctions(client as Parameters<typeof listAuctions>[0], factory).then((all) => setAuction(all.find((a) => a.launchId === launch.id)), () => {});
    }
    if (!open) return;
    let alive = true;
    const pool = { token: launch.token, poolId: launch.poolId, poolManager: ADDRESSES.PoolManager, tokenIs0: launch.tokenIs0, quoteDecimals: launch.quoteDecimals };
    scan(RPC, pool, (history) => alive && setPast(history), () => alive).catch(() => {});
    return () => {
      alive = false;
    };
  }, [launch, open]);

  const good = typeof rule === "object";
  const lines = good ? card(rule.r) : [];
  const proved = lines.filter((l) => l.ok).length;
  // the same five-minute candles the trade page draws
  const series = useMemo(
    () => (clock && past ? bars(past.trades.map((trade) => ({ time: timeOf(trade.block, clock), price: trade.price, quote: trade.quote })), 300, clock.headTime) : []),
    [clock, past],
  );
  const labels: Record<string, string> = {
    [ADDRESSES.PoolManager.toLowerCase()]: "Liquidity pool", [factory.toLowerCase()]: "Launch factory", [launch.auction.toLowerCase()]: "Auction",
  };
  const holders = Object.entries(past?.balances ?? {})
    .map(([address, value]) => ({ address, tokens: Number(value) / 1e18 }))
    .filter((h) => h.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
  const total = holders.reduce((sum, h) => sum + h.tokens, 0);
  const trade = `/trade?id=${launch.id}`;
  // unknown until the shared scan reaches back to the pool's opening, or a whole day
  const day = clock && now && (complete || covered >= Math.min(time - now.openedAt, 86_400))
    ? totals(swaps.filter((s) => s.pool === launch.poolId).map((s) => fill(s, launch, clock))).volume
    : null;

  return (
    <div className="space-y-4">
      <Crumbs items={[["Tokens", "/coins"], [launch.symbol]]} />
      <header className="flex flex-wrap items-center gap-4">
        <TokenImage src={meta?.image} token={launch.token} symbol={launch.symbol} className="size-16 rounded-full" pixels={192} first />
        <div className="min-w-0 flex-1 basis-0">
          <h1 className="text-2xl font-bold break-words"><bdi>{launch.name}</bdi></h1>
          <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
            <bdi>{launch.symbol}</bdi>
            <a className="underline" href={EXPLORER + launch.launcher} target="_blank" rel="noopener noreferrer">by {short(launch.launcher)}</a>
            {meta?.links.map((l) => (
              <a key={l.url} className="underline" href={l.url} target="_blank" rel="noopener noreferrer nofollow" title="Given by the creator, not checked">{l.domain}</a>
            ))}
          </p>
          {looksLikeCurrency(launch.symbol) && (
            <p className="text-sm text-warn">This token calls itself <bdi>{launch.symbol}</bdi>. It is not that currency.</p>
          )}
        </div>
        <Link href={trade} className={buttonVariants({ size: "lg", className: "h-11 px-8 text-sm max-sm:w-full" })}>
          <ArrowRightLeft aria-hidden="true" /> Trade
        </Link>
      </header>

      {meta?.description && (
        <p className="max-w-3xl text-sm break-words whitespace-pre-line text-muted-foreground" title="Written by the creator, not checked">{meta.description}</p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
        <div className="min-w-0 space-y-4">
          <section aria-label="Rule check" aria-live="polite" className="rounded-xl border bg-card">
            <div className="flex flex-wrap items-center gap-3 p-4">
              <Ring value={proved} max={lines.length} tone={proved === lines.length ? "text-proved" : "text-warn"} label={good ? `${proved} of ${lines.length} lines proved` : "Not checked yet"} size={48} />
              <div className="min-w-0 flex-1">
                <h2 className="flex items-center gap-1 font-semibold">
                  Rule check
                  <Hint label="What the rule check means">
                    Your browser read the rule circuit from the testnet processor and ran it on every input. “Checked” means the proved
                    lines and nothing else: nothing about price or what holders do. <Link className="underline" href="/about">More</Link>
                  </Hint>
                </h2>
                <p className="text-sm tabular-nums text-muted-foreground">{good ? `${proved}/${lines.length} lines proved on every input` : rule ? "" : "Checking every input…"}</p>
              </div>
              <Stamp warnings={good ? lines.length - proved : rule ? null : undefined} canChange={canChange} />
            </div>
            {rule === "refused" && (
              <p role="alert" className="px-4 pb-4 text-warn">Refused: this rule&apos;s pin counts don&apos;t match the schema, so nothing about it is proved.</p>
            )}
            {rule === "error" && <p role="alert" className="px-4 pb-4 text-warn">The rule could not be checked.</p>}
            <ul className="grid gap-2 px-4 pb-4 xl:grid-cols-2">
              {lines.map((l) => (
                <li key={l.text} className={`min-w-0 rounded-lg bg-muted/60 ${l.ok ? "" : "xl:col-span-2"}`}>
                  {/* a warning is read without a click */}
                  <details open={!l.ok}>
                    <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm">
                      {l.ok ? <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-proved" /> : <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-warn" />}
                      <span className="font-medium">{title(l.text)}</span>
                      <span className="sr-only">{l.ok ? "Proved:" : "Warning:"}</span>
                      {l.ok && good && <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{figure(title(l.text), rule.r)}</span>}
                    </summary>
                    <div className="px-9 pb-3 text-sm">
                      <p>{l.text}</p>
                      {l.counterexample && <p className="mt-1 break-words font-mono text-xs text-muted-foreground">e.g. {l.counterexample}</p>}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
            {good && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t px-4 py-3 text-sm">
                <VerifiedOnChain launchId={launch.id} r={rule.r} />
                <Contracts canChange={canChange} />
              </div>
            )}
          </section>

          {open && (
            <Link href={trade} aria-label="Price chart, open the trade page" className="flex h-80 flex-col rounded-xl border bg-card p-4">
              {series.length ? (
                <AreaChart bars={series} unit={`${launch.quoteSymbol} per token`} />
              ) : (
                <p className="flex flex-1 items-center justify-center text-sm text-muted-foreground">{past ? "No trades yet." : "Reading the trades…"}</p>
              )}
            </Link>
          )}
          {good && <Bonds launchId={BigInt(launch.id)} circuitId={BigInt(rule.circuit)} r={rule.r} />}
          {auction && (
            <Panel title={<><Gavel aria-hidden="true" className="size-4" /> Sealed auction</>} action={<Link className={buttonVariants({ variant: "secondary" })} href={trade}>Open</Link>}>
              <p className="flex items-center gap-3 text-sm tabular-nums text-muted-foreground">
                <Ring value={auction.bids} max={16} label={`${auction.bids} of 16 bid places taken`} size={40} />
                {auction.bids}/16 bids{auction.phase === "commit" && `, ${span(auction.commitEnd - time)} left`}
              </p>
            </Panel>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <dl className="grid grid-cols-2 gap-4">
            {[
              ["Price", now ? `${amount(now.price)} ${launch.quoteSymbol}` : "—"],
              ["Market cap", now ? `${amount(now.marketCap)} ${launch.quoteSymbol}` : "—"],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0 rounded-xl border bg-card p-4">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="truncate text-lg font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <Panel>
            <dl className="space-y-3 [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:gap-3">
              <Stat label="24h volume" hint="Traded in this pool over the last day" value={day === null ? "—" : `${amount(day)} ${launch.quoteSymbol}`} />
              <Stat label="Supply" hint="All the tokens there are" value={now ? amount(now.supply) : "—"} />
              <Stat label="Liquidity" hint="What it takes to move the price up 5%" value={now ? `${amount(now.depth)} ${launch.quoteSymbol}` : "—"} />
              <Stat label="Rule phase" hint="Where the rule stands now" value={now && good && rule.r.states.includes(now.state) ? `${rule.r.states.indexOf(now.state) + 1} of ${rule.r.states.length}` : "—"} />
            </dl>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <a className={buttonVariants({ variant: "secondary", size: "lg" })} href={EXPLORER + launch.token} target="_blank" rel="noopener noreferrer">Explorer</a>
              <a className={buttonVariants({ variant: "secondary", size: "lg" })} href={`https://repo.sourcify.dev/1952/${factory}`} target="_blank" rel="noopener noreferrer" title="Verified source of the factory that made this token">Source</a>
            </div>
          </Panel>
          <Panel title="Token info">
            <dl className="space-y-3 [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:gap-3">
              <Stat label="Contract" value={<CopyAddress address={launch.token} label="token address" />} />
              <Stat label="Circuit" hint={good ? `${rule.r.cases.toLocaleString("en-US")} cases, ${rule.r.nand} NAND, ${rule.r.latches} LATCH. Netlist sha256 ${rule.sha}` : undefined} value={`#${launch.circuitId}`} />
              <Stat label="Rule preset" value={ADDRESSES.rulePresets.find((p) => p.circuitId === launch.circuitId)?.name ?? "The creator's own"} />
              <Stat label="Chain" value="X Layer testnet" />
              <Stat label="Opening" value={launch.hasAuction ? "Sealed auction" : "Straight to the pool"} />
            </dl>
          </Panel>
          <section aria-label="Holders" className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Holders</h2>
            {!holders.length ? (
              <p className="text-sm text-muted-foreground">{open ? "Counting…" : "None until the sale."}</p>
            ) : (
              <ul className="space-y-2 text-sm tabular-nums">
                {holders.slice(0, 10).map((h) => (
                  <li key={h.address}>
                    <p className="flex justify-between gap-2">
                      <a className="underline" href={EXPLORER + h.address} target="_blank" rel="noopener noreferrer">
                        {labels[h.address] ?? short(h.address)}{h.address === launch.launcher.toLowerCase() && " (creator)"}
                      </a>
                      <span>{h.tokens / total < 0.0001 ? "<0.01%" : percent(h.tokens / total).replace("+", "")}</span>
                    </p>
                    <span className="block h-1 rounded-full bg-muted"><span className="block h-1 rounded-full bg-link" style={{ width: `${(h.tokens / total) * 100}%` }} /></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

// what around the rule could still change, which the rule check says nothing about
function Contracts({ canChange }: { canChange: boolean | null | undefined }) {
  const [parts, setParts] = useState<Awaited<ReturnType<typeof fetchStatus>> | "error">();
  useEffect(() => {
    within(fetchStatus(CHECK_RPCS, factory, ADDRESSES.RelayHub)).then(setParts, () => setParts("error"));
  }, []);
  return (
    <details className="min-w-0">
      <summary className={`flex cursor-pointer items-center gap-1 ${canChange ? "text-warn" : ""}`}>
        {canChange === false ? <Lock aria-hidden="true" className="size-4 text-proved" /> : <LockOpen aria-hidden="true" className="size-4" />}
        What can still change
      </summary>
      {parts === "error" && <p className="mt-1 text-warn">Could not read this, so assume it can change.</p>}
      <ul className="mt-1 space-y-1 text-xs">
        {Array.isArray(parts) && parts.map((p) => (
          <li key={p.name} className={`break-words ${p.warn ? "text-warn" : "text-muted-foreground"}`}>{p.warn ? "Warning: " : ""}{p.name}: {p.text}</li>
        ))}
      </ul>
    </details>
  );
}
