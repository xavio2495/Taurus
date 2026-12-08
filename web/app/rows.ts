"use client";

// Every listed token with what the lists show about it: the picture, the rule's finding, the pool now and the
// last day of trades. Home and Coins draw from this.
import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { listAuctions, type AuctionSummary } from "./auction/data";
import { contractsCanChange, warningsOf } from "./badge";
import { client } from "./chain";
import { ADDRESSES, LAUNCH } from "./deployments";
import { current, useLaunches, type Launch, type Now } from "./launches";
import { readMetadata } from "./metadata";
import { change, fill, totals, type Fill } from "./stats";
import { useTape } from "./tape";

// launches made while testing: reachable by their address, out of the way here
const HIDDEN = new Set<number>(LAUNCH.hiddenLaunchIds);

type Extra = { image?: string; description?: string; now?: Now | null; warnings?: number | null };
export type Row = Launch & Extra & {
  preset: string; auctionLive?: AuctionSummary; fills: Fill[]; moved: number | null;
  volume: number; trades: number; last: number;
  /** false until the day's scan reaches this pool's opening */ counted: boolean;
};

const SHORT: Record<string, string> = { honest: "Anti-snipe", flat1: "Flat 1%", free: "No fee", formula: "Formula" };
const presetOf = (circuitId: number) => SHORT[ADDRESSES.rulePresets.find((p) => p.circuitId === circuitId)?.key ?? ""] ?? "Own rule";

export function useCoins(withTests = false) {
  const launches = useLaunches();
  const tape = useTape();
  const [extra, setExtra] = useState<Record<number, Extra>>({});
  const [auctions, setAuctions] = useState<AuctionSummary[]>([]);
  const [canChange, setCanChange] = useState<boolean | null>();
  const [now, setNow] = useState(0);

  useEffect(() => {
    const tick = () => setNow(Date.now() / 1000);
    const first = setTimeout(tick);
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
      readMetadata(l.id).then((m) => patch(l.id, { image: m?.image, description: m?.description }));
      warningsOf(l.id, l.netlistHash).then((warnings) => patch(l.id, { warnings }));
      current(l).then((found) => patch(l.id, { now: found }), () => patch(l.id, { now: null }));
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

  const rows: Row[] = (Array.isArray(launches) ? launches : []).filter((l) => withTests || !HIDDEN.has(l.id)).map((l) => {
    const fills = tape.clock ? (byPool.get(l.poolId) ?? []).map((s) => fill(s, l, tape.clock!)) : [];
    const more = extra[l.id] ?? {};
    const all = totals(fills);
    const age = more.now ? now - more.now.openedAt : 0;
    const counted = !!more.now && (tape.complete || tape.covered >= Math.min(age, 86_400));
    return {
      ...l, ...more, fills, counted, preset: presetOf(l.circuitId),
      auctionLive: auctions.find((a) => a.launchId === l.id && a.phase === "commit" && a.commitEnd > now),
      moved: counted ? change(fills, more.now!.price, now, 86_400) : null,
      volume: all.volume, trades: all.buys + all.sells, last: all.last,
    };
  });

  return { rows, canChange, now, loading: !launches, failed: launches === "error" };
}
