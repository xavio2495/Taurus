"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { parseAbi, type Address } from "viem";
import { Anchor, CircleAlert, CircleCheck, Lock, LockOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { card } from "../../../circuits/checker/card.js";
import type { check } from "../../../circuits/checker/check.js";
import { fetchRule } from "../../../circuits/checker/chain.js";
import { Auction } from "../auction/auction";
import { contractsCanChange } from "../badge";
import { CHECK_RPCS, RPC, client } from "../chain";
import { checkRule } from "../check";
import { ADDRESSES, LAUNCH } from "../deployments";
import { amount, percent, short, span } from "../format";
import { current, useLaunches, type Launch, type Now } from "../launches";
import { Chart } from "../launch/chart";
import { scan, type History } from "../launch/history";
import { within } from "../launch/wallet";
import { readMetadata } from "../metadata";
import { change, fill, timeOf, totals } from "../stats";
import { useTape } from "../tape";
import { inText } from "../text";
import { TokenImage } from "../token-image";
import { Below } from "./below";
import { depth } from "./depth";
import { Order } from "./order";
import { Warnings } from "./warnings";

const TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";
const RANGES = [["5m", 300], ["1h", 3600], ["4h", 14_400], ["D", 86_400]] as const;
const stateAbi = parseAbi([
  "function getLiquidity(bytes32) view returns (uint128)",
  "function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
]);
const hookAbi = parseAbi([
  "function pools(bytes32) view returns (uint256 circuitId, uint256 supply, uint256 volume, address launcher, uint64 openedAt, uint8 state, bool tokenIs0)",
]);
const tone = (n: number | null) => (n === null ? "" : n > 5e-5 ? "text-proved" : n < -5e-5 ? "text-warn" : "");

export function Terminal() {
  const list = useLaunches();
  const [id, setId] = useState<number | null>();
  // read in the browser so the page stays a static file
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("id") ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL is only known in the browser
    setId(/^\d+$/.test(raw) ? Number(raw) : null);
  }, []);

  if (id === null) return <p className="p-4">No token chosen. <Link className="underline" href="/">Pick one from the list.</Link></p>;
  if (list === "error") return <p role="alert" className="p-4 text-warn">Could not read testnet. Reload to try again.</p>;
  if (!list || id === undefined) return <Skeleton className="h-[32rem]" />;
  const launch = list.find((l) => l.id === id);
  return launch ? <Market key={launch.id} launch={launch} /> : <p className="p-4">There is no token {id}.</p>;
}

type Rule = ReturnType<typeof check>;

function Market({ launch }: { launch: Launch }) {
  const open = BigInt(launch.poolId) !== BigInt(0);
  const [now, setNow] = useState<Now | null>();
  const [deep, setDeep] = useState<number>();
  const [time, setTime] = useState(0);
  const [volume, setVolume] = useState("");
  const [rule, setRule] = useState<Rule | "error">();
  const [canChange, setCanChange] = useState<boolean | null>();
  const [image, setImage] = useState<string>();
  const [past, setPast] = useState<{ history: History; done: boolean } | "error">();
  const [range, setRange] = useState<number>(300);
  const tape = useTape();

  useEffect(() => {
    readMetadata(launch.id).then((m) => setImage(m?.image));
    // trading is offered only once the rule has been checked
    within(fetchRule(CHECK_RPCS, LAUNCH.LaunchFactory, launch.id).then((r) => checkRule(r.bytes))).then(setRule, () => setRule("error"));
    contractsCanChange().then(setCanChange);
  }, [launch.id]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const read = async () => {
      const state = { address: ADDRESSES.StateView as Address, abi: stateAbi, args: [launch.poolId] } as const;
      const [found, liquidity, [sqrt], pool] = await Promise.all([
        current(launch),
        client.readContract({ ...state, functionName: "getLiquidity" }),
        client.readContract({ ...state, functionName: "getSlot0" }),
        client.readContract({ address: LAUNCH.RuleHook as Address, abi: hookAbi, functionName: "pools", args: [launch.poolId] }),
      ]);
      if (!alive) return;
      setNow(found);
      setVolume(String(pool[2]));
      setDeep(depth(liquidity, sqrt, launch.tokenIs0, launch.quoteDecimals));
      setTime(Date.now() / 1000);
    };
    const first = setTimeout(() => read().catch(() => {}));
    const timer = setInterval(() => !document.hidden && read().catch(() => {}), 10_000);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [open, launch]);

  // rescan when the pool's volume grows: every swap does that, and a round trip leaves the price where it was
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const pool = {
      token: launch.token, poolId: launch.poolId, poolManager: ADDRESSES.PoolManager,
      tokenIs0: launch.tokenIs0, quoteDecimals: launch.quoteDecimals,
    };
    const timer = setTimeout(() => {
      scan(RPC, pool, (history, done) => alive && setPast({ history, done }), () => alive).catch(() => alive && setPast("error"));
    });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, volume, launch]);

  const fills = useMemo(
    () => (tape.clock ? tape.swaps.filter((s) => s.pool === launch.poolId).map((s) => fill(s, launch, tape.clock!)) : []),
    [tape, launch],
  );
  // a pool younger than a day only needs the scan to reach back to its opening
  const scanned = !!now && (tape.complete || tape.covered >= time - now.openedAt);
  const moved = now && scanned ? change(fills, now.price, time, 86_400) : null;
  const trades = past && past !== "error" ? past.history.trades : [];
  const clock = tape.clock;
  const points = clock && trades.length ? trades.map((t) => ({ time: timeOf(t.block, clock), price: t.price })) : fills;

  const lines = rule && rule !== "error" ? card(rule) : [];
  const warnings = lines.filter((l) => !l.ok).map((l) => l.text);
  const warned = [
    ...(canChange ? ["The code around this rule can still be changed."] : []),
    ...(canChange === null ? ["Contracts not checked: whether the code around this rule can change could not be read."] : []),
    ...warnings,
  ];
  // nothing is offered for money until both checks have answered
  const checked = rule !== undefined && rule !== "error" && canChange !== undefined;
  const refused = rule === "error" ? "This token's rule could not be checked, so nothing new is offered for it here." : undefined;
  const unit = launch.quoteSymbol;
  const figure = (label: string, value: ReactNode, className = "") => (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`truncate text-sm font-semibold ${className}`}>{value}</dd>
    </div>
  );
  const waiting = open ? "…" : "—";

  return (
    <div className="space-y-2">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border p-2">
        <div className="flex items-center gap-2">
          <TokenImage src={image} token={launch.token} symbol={launch.symbol} className="size-8" first />
          <h1 className="text-base font-bold"><bdi>{launch.symbol}</bdi><span className="font-normal text-muted-foreground">/{unit}</span></h1>
        </div>
        <dl className="grid w-full grid-cols-3 gap-x-4 gap-y-1 tabular-nums max-md:order-last md:w-auto md:flex-1 xl:grid-cols-6">
          {figure("Price", now ? amount(now.price) : waiting, "text-base")}
          {figure("24h change", moved === null ? "—" : percent(moved), tone(moved))}
          {figure("24h volume", scanned ? `${amount(totals(fills).volume)} ${unit}` : "—")}
          {figure("Market cap", now ? `${amount(now.marketCap)} ${unit}` : waiting)}
          {figure("Buy depth +5%", deep === undefined ? waiting : `${amount(deep)} ${unit}`)}
          {figure("Age", now ? span(time - now.openedAt) : open ? "…" : "Not open")}
        </dl>
        {/* what was checked about this token, in icons; the words are on its page */}
        <Link href={`/token?id=${launch.id}`} className="flex min-h-8 items-center gap-1" aria-label={
          rule === undefined ? "Audit: checking the rule" : rule === "error" ? "Audit: the rule could not be checked" : `Audit: ${warnings.length} warnings, details`
        }>
          <span className="mr-1 text-xs underline">Audit</span>
          {lines.map((l) => l.ok
            ? <span key={l.text} title={l.text}><CircleCheck aria-hidden="true" className="size-4 text-proved" /></span>
            : <span key={l.text} title={l.text}><CircleAlert aria-hidden="true" className="size-4 text-warn" /></span>)}
          {rule === "error" && <CircleAlert aria-hidden="true" className="size-4 text-warn" />}
          {canChange === false && <span title="The contracts around the rule cannot change"><Lock aria-hidden="true" className="size-4 text-proved" /></span>}
          {canChange === true && <span title="The code around this rule can still be changed"><LockOpen aria-hidden="true" className="size-4 text-warn" /></span>}
          {launch.hasAuction && <span title="Opened with a sealed one-price auction"><Anchor aria-hidden="true" className="size-4" /></span>}
        </Link>
      </header>

      <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_15rem_20rem]">
        <section aria-label="Chart" className="min-w-0 border p-2 max-lg:order-2 [&_figure]:border-0 [&_figure]:p-0 lg:[&_svg[role=img]]:h-[max(30rem,calc(100vh-30rem))]">
          {open ? (
            <>
              <div role="group" aria-label="Candle length" className="mb-1 flex">
                {RANGES.map(([label, seconds]) => (
                  <Button key={label} size="sm" variant={range === seconds ? "secondary" : "ghost"} aria-pressed={range === seconds} onClick={() => setRange(seconds)}>{label}</Button>
                ))}
              </div>
              <Chart points={points} now={clock?.headTime ?? 0} seconds={range} scale={1} unit={`${unit} per token`} />
            </>
          ) : (
            <p className="flex h-72 items-center justify-center text-muted-foreground">The chart starts when the pool opens.</p>
          )}
        </section>

        <section aria-label="Trades" className="min-w-0 border p-2 text-xs tabular-nums max-lg:order-3">
          <div className="grid grid-cols-3 pb-1 text-muted-foreground">
            <span>Price</span><span className="text-right">{inText(launch.symbol)}</span><span className="text-right">Age</span>
          </div>
          <ol className="max-h-[32rem] overflow-y-auto">
            {trades.slice(-60).reverse().map((t, i) => (
              <li key={`${t.tx}${i}`}>
                <a className="grid grid-cols-3 py-0.5 hover:bg-muted" href={TX + t.tx} target="_blank" rel="noopener noreferrer"
                  title={`${t.buy ? "Buy" : "Sell"} by ${t.trader ? short(t.trader) : "unknown"}`}>
                  <span className={t.buy ? "text-proved" : "text-warn"}><span className="sr-only">{t.buy ? "Buy at " : "Sell at "}</span>{amount(t.price)}</span>
                  <span className="text-right">{amount(t.tokens)}</span>
                  <span className="text-right text-muted-foreground">{clock ? span(clock.headTime - timeOf(t.block, clock)) : "…"}</span>
                </a>
              </li>
            ))}
          </ol>
          {!trades.length && (
            <p className="py-4 text-muted-foreground">
              {!open ? "No trades before the sale." : past === "error" ? "Could not read the trades." : past?.done ? "No trades yet." : "Reading the trades…"}
            </p>
          )}
        </section>

        <aside className="min-w-0 border p-2 max-lg:order-1">
          {!open && launch.hasAuction ? (
            // until the pool opens, the auction takes the order panel's place
            // flattened to sit in the column: no boxes inside the panel's own
            <div className="space-y-2">
              {checked && <Warnings lines={warned} before="bid" />}
              <div className="text-sm [&_[data-slot=card]]:mt-0 [&_[data-slot=card]]:gap-2 [&_[data-slot=card]]:border-b [&_[data-slot=card]]:py-2 [&_[data-slot=card]]:shadow-none [&_[data-slot=card]]:ring-0 [&_[data-slot=card-content]]:px-0 [&_[data-slot=card-header]]:px-0 [&_h2]:text-base [&_details]:mt-3">
              <Auction key={launch.auction} auction={launch.auction} compact noNewBids={refused ?? (checked ? undefined : "Checking the trading rule before offering a bid…")} />
              </div>
            </div>
          ) : refused ? (
            <p role="alert" className="text-sm text-warn">{refused}</p>
          ) : checked ? (
            <Order launch={launch} warned={warned} />
          ) : (
            <div className="space-y-3">
              <Skeleton className="h-64" />
              <p className="text-xs text-muted-foreground">Checking the trading rule on every input…</p>
            </div>
          )}
        </aside>
      </div>
      {open && <Below launch={launch} history={past && past !== "error" ? past.history : undefined} clock={clock} />}
    </div>
  );
}
