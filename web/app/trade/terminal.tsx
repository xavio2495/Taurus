"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { parseAbi, type Address } from "viem";
import { ChangePill, CopyAddress, Panel, Segmented } from "@/components/blocks";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { card } from "../../../circuits/checker/card.js";
import type { check } from "../../../circuits/checker/check.js";
import { fetchRule } from "../../../circuits/checker/chain.js";
import { Auction } from "../auction/auction";
import { contractsCanChange } from "../badge";
import { CHECK_RPCS, RPC, client } from "../chain";
import { checkRule } from "../check";
import { ADDRESSES, LAUNCH } from "../deployments";
import { amount, percent, span, phaseText } from "../format";
import { current, useLaunches, type Launch, type Now } from "../launches";
import { scan, type History } from "../launch/history";
import { within } from "../launch/wallet";
import { readMetadata, type Metadata } from "../metadata";
import { change, fill, timeOf, totals } from "../stats";
import { useTape } from "../tape";
import { Activity } from "./activity";
import { AreaChart } from "./area-chart";
import { depth } from "./depth";
import { Order } from "./order";
import { bars } from "./series";
import { Side } from "./side";
import { Warnings } from "./warnings";

const RANGES: (readonly [string, number])[] = [["5m", 300], ["1h", 3600], ["4h", 14_400], ["D", 86_400]];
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
  return launch ? (
    <div className="space-y-3">
      <Pairs list={list} chosen={launch} />
      <Market key={launch.id} launch={launch} />
    </div>
  ) : <p className="p-4">There is no token {id}.</p>;
}

type Rule = ReturnType<typeof check>;

/** The busiest tokens by the last day's volume, with their change, and the token's address. */
function Pairs({ list, chosen }: { list: Launch[]; chosen: Launch }) {
  const tape = useTape();
  const busy = useMemo(() => {
    const clock = tape.clock;
    if (!clock) return [];
    return list
      .map((l) => {
        const fills = tape.swaps.filter((s) => s.pool === l.poolId).map((s) => fill(s, l, clock));
        const last = fills[fills.length - 1];
        return { l, volume: totals(fills).volume, moved: last ? change(fills, last.price, clock.headTime, 86_400) : 0 };
      })
      .filter((p) => p.volume > 0)
      .sort((a, b) => b.volume - a.volume);
  }, [list, tape]);
  // a full load: the page reads which token it shows from its address once
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  const open = (id: string | number) => window.location.assign(`/trade?id=${id}`);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <NativeSelect aria-label="Hot pairs" value="" onChange={(e) => e.target.value && open(e.target.value)}>
        <NativeSelectOption value="">Hot pairs</NativeSelectOption>
        {(busy.length ? busy.map((p) => p.l) : list).slice(0, 20).map((l) => (
          <NativeSelectOption key={l.id} value={l.id}>{l.symbol} / {l.quoteSymbol}</NativeSelectOption>
        ))}
      </NativeSelect>
      <ul className="flex min-w-0 gap-2 overflow-x-auto">
        {busy.slice(0, 4).map(({ l, moved }) => (
          <li key={l.id}>
            <a href={`/trade?id=${l.id}`} aria-current={l.id === chosen.id ? "page" : undefined}
              className={`flex h-8 items-center gap-2 rounded-full border px-3 text-sm whitespace-nowrap ${l.id === chosen.id ? "border-link" : ""}`}>
              <bdi className="font-medium">{l.symbol}</bdi>
              <ChangePill value={moved} />
            </a>
          </li>
        ))}
      </ul>
      <span className="ml-auto"><CopyAddress address={chosen.token} /></span>
    </div>
  );
}

function Market({ launch }: { launch: Launch }) {
  const open = BigInt(launch.poolId) !== BigInt(0);
  const [now, setNow] = useState<Now | null>();
  const [deep, setDeep] = useState<number>();
  const [time, setTime] = useState(0);
  const [volume, setVolume] = useState("");
  const [head, setHead] = useState<{ head: number; headTime: number; blockSeconds: number }>();
  const [rule, setRule] = useState<Rule | "error">();
  const [canChange, setCanChange] = useState<boolean | null>();
  const [meta, setMeta] = useState<Metadata | null>(null);
  const [past, setPast] = useState<{ history: History; done: boolean } | "error">();
  const [range, setRange] = useState<number>(300);
  const tape = useTape();

  useEffect(() => {
    readMetadata(launch.id).then(setMeta);
    // trading is offered only once the rule has been checked
    within(fetchRule(CHECK_RPCS, LAUNCH.LaunchFactory, launch.id).then((r) => checkRule(r.bytes))).then(setRule, () => setRule("error"));
    contractsCanChange().then(setCanChange);
  }, [launch.id]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const read = async () => {
      const state = { address: ADDRESSES.StateView as Address, abi: stateAbi, args: [launch.poolId] } as const;
      const [found, liquidity, [sqrt], pool, block] = await Promise.all([
        current(launch),
        client.readContract({ ...state, functionName: "getLiquidity" }),
        client.readContract({ ...state, functionName: "getSlot0" }),
        client.readContract({ address: LAUNCH.RuleHook as Address, abi: hookAbi, functionName: "pools", args: [launch.poolId] }),
        client.getBlock(),
      ]);
      if (!alive) return;
      setNow(found);
      setHead({ head: Number(block.number), headTime: Number(block.timestamp), blockSeconds: 1 });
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
  // the shared scan measures the block time; until it has, this page's own head block does (a block a second)
  const clock = tape.clock ?? head;
  // until the shared scan knows the block times, a block counts as a second: the shape is right, the buckets close
  const at = (block: number) => (clock ? timeOf(block, clock) : block);
  const priced = trades.length ? trades.map((t) => ({ time: at(t.block), price: t.price, quote: t.quote })) : fills;
  const series = bars(priced, range, clock?.headTime ?? priced[priced.length - 1]?.time ?? 0);
  const candle = series[series.length - 1];
  const history = past && past !== "error" ? past.history : undefined;
  const reading = !open ? "No trades before the sale." : past === "error" ? "Could not read the trades." : past?.done ? "No trades yet." : "Reading the trades…";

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
  const waiting = open ? "…" : "—";
  const details: [string, string, string][] = [
    ["Market cap", now ? `${amount(now.marketCap)} ${unit}` : waiting, "The price times the whole supply."],
    ["24h volume", scanned ? `${amount(totals(fills).volume)} ${unit}` : "—", "What changed hands in this pool in the last day."],
    ["Supply", now ? amount(now.supply) : waiting, "Fixed at creation: the token has no way to mint more."],
    ["Buy depth +5%", deep === undefined ? waiting : `${amount(deep)} ${unit}`, "About what a buy can spend before the price rises 5%, at the liquidity active now."],
    ["Phase", !open ? "Auction" : now && rule && rule !== "error" ? phaseText(now.state, rule.states) : "…", "How far the rule has moved on in this pool. A phase never goes back."],
    ["Age", now ? span(time - now.openedAt) : open ? "…" : "Not open", "Since the pool opened."],
  ];

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] min-[160rem]:grid-cols-[minmax(0,1fr)_28rem]">
      <div className="min-w-0 space-y-3 max-lg:contents">
        <Panel className="max-lg:order-3">
            <section aria-label="Chart" className="flex flex-col gap-2 lg:h-[max(26rem,calc(100vh-36rem))]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold"><bdi>{launch.name}</bdi> chart</h2>
                {candle && (
                  <dl className="flex gap-3 text-xs tabular-nums" aria-label="Latest candle">
                    {([["O", candle.open], ["H", candle.high], ["L", candle.low], ["C", candle.close]] as const).map(([k, v]) => (
                      <div key={k} className="flex gap-1"><dt className="text-muted-foreground">{k}</dt><dd>{amount(v)}</dd></div>
                    ))}
                  </dl>
                )}
                <Segmented label="Candle length" options={[...RANGES]} value={range} onChange={setRange} />
              </div>
              {series.length ? <AreaChart bars={series} unit={`${unit} per token`} /> : (
                <p className="flex min-h-56 flex-1 items-center justify-center text-muted-foreground">{open ? reading : "The chart starts when the pool opens."}</p>
              )}
            </section>
        </Panel>

        <div className="grid items-start gap-3 max-lg:contents xl:grid-cols-[24rem_minmax(0,1fr)]">
          <Panel className="max-lg:order-1">
              {!open && launch.hasAuction ? (
                // until the pool opens, the auction takes the trade card's place, flattened to sit in it
                <div className="space-y-2">
                  {checked && <Warnings lines={warned} before="bid" />}
                  <div className="text-sm [&_[data-slot=card]]:mt-0 [&_[data-slot=card]]:gap-2 [&_[data-slot=card]]:border-b [&_[data-slot=card]]:py-2 [&_[data-slot=card]]:shadow-none [&_[data-slot=card]]:ring-0 [&_[data-slot=card-content]]:px-0 [&_[data-slot=card-header]]:px-0 [&_h2]:text-base [&_details]:mt-3">
                    <Auction key={launch.auction} auction={launch.auction} compact noNewBids={refused ?? (checked ? undefined : "Checking the trading rule before offering a bid…")} />
                  </div>
                </div>
              ) : (
                <>
                  <h2 className="mb-2 text-base font-semibold">Trade</h2>
                  {refused ? <p role="alert" className="text-sm text-warn">{refused}</p>
                    : checked ? <Order launch={launch} warned={warned} />
                    : (
                      <div className="space-y-3">
                        <Skeleton className="h-64" />
                        <p className="text-xs text-muted-foreground">Checking the trading rule on every input…</p>
                      </div>
                    )}
                </>
              )}
          </Panel>
          <Panel className="max-lg:order-4">
              <section aria-label="Trades">
                <Activity launch={launch} history={history} clock={clock} empty={reading} />
              </section>
          </Panel>
        </div>
      </div>

      <Panel className="self-start max-lg:order-2">
          <Side launch={launch} meta={meta} rule={rule} warned={warned} canChange={canChange} details={details} openedAt={now?.openedAt}
            price={now ? amount(now.price) : waiting}
            change={{ text: moved === null ? "—" : percent(moved), tone: tone(moved) }} />
      </Panel>
    </div>
  );
}
