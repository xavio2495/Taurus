"use client";

// The last day of swaps on every pool, read once and shared: newest first so the ticker fills at once, then
// back to a day ago, then kept up to date. Public nodes cap a log query at 100 blocks and a batch at 10 calls.
// Display data from one node, not part of any proved card.
import { useSyncExternalStore } from "react";
import { RPC } from "./chain";
import { ADDRESSES } from "./deployments";
import type { Clock, Swap } from "./stats";

const SWAP = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
const SPAN = 100;
const BATCH = 10;
// a local fork forwards old log queries upstream one by one, so the tests look back only a little
const DAY = /\/\/(127\.0\.0\.1|localhost)[:/]/.test(RPC) ? 900 : 86_400;
const KEY = `taurus:tape:${ADDRESSES.PoolManager}`;

/** `covered` is how many seconds back from now the swaps are complete for. */
type Tape = { clock?: Clock; swaps: Swap[]; complete: boolean; covered: number };
let tape: Tape = { swaps: [], complete: false, covered: 0 };
const listeners = new Set<() => void>();
let running = false;

const publish = (next: Tape) => {
  tape = next;
  listeners.forEach((l) => l());
};
const hex = (n: number) => "0x" + n.toString(16);

async function rpc(calls: [string, unknown[]][]): Promise<unknown[]> {
  const body = calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }));
  const response = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const replies = (await response.json()) as { id: number; result?: unknown; error?: { message: string } }[];
  if (!Array.isArray(replies) || replies.length !== body.length) throw new Error("the node refused a batch");
  return replies.sort((a, b) => a.id - b.id).map((r) => {
    if (r.error) throw new Error(r.error.message);
    return r.result;
  });
}

async function logs(ranges: [number, number][]): Promise<Swap[]> {
  const found = (await rpc(ranges.map(([from, to]) => [
    "eth_getLogs",
    [{ address: ADDRESSES.PoolManager, topics: [SWAP], fromBlock: hex(from), toBlock: hex(to) }],
  ]))) as { topics: string[]; data: string; blockNumber: string; transactionHash: string }[][];
  return found.flat().map((l) => {
    const word = (i: number) => BigInt("0x" + l.data.slice(2 + i * 64, 66 + i * 64));
    return {
      pool: l.topics[1], block: Number(l.blockNumber), tx: l.transactionHash,
      amount0: String(BigInt.asIntN(256, word(0))), amount1: String(BigInt.asIntN(256, word(1))), sqrtPrice: String(word(2)),
    };
  });
}

// [from, to] in pieces the node accepts, newest first
const pieces = (from: number, to: number) => {
  const out: [number, number][] = [];
  for (let end = to; end >= from && out.length < BATCH; end -= SPAN) out.push([Math.max(from, end - SPAN + 1), end]);
  return out;
};

async function update() {
  const head = (await rpc([["eth_getBlockByNumber", ["latest", false]]]))[0] as { number: string; timestamp: string };
  const top = Number(head.number);
  const earlier = (await rpc([["eth_getBlockByNumber", [hex(Math.max(0, top - 1000)), false]]]))[0] as { timestamp: string };
  const clock = { head: top, headTime: Number(head.timestamp), blockSeconds: (Number(head.timestamp) - Number(earlier.timestamp)) / 1000 || 1 };
  const bottom = Math.max(0, top - Math.ceil(DAY / clock.blockSeconds));

  const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { lo: number; hi: number; swaps: Swap[] } | null;
  // a cache older than the window is of no use
  const state = saved && saved.hi >= bottom ? saved : { lo: top + 1, hi: top, swaps: [] as Swap[] };
  const keep = () => {
    state.swaps = state.swaps.filter((s) => s.block >= bottom).sort((a, b) => a.block - b.block);
    state.lo = Math.max(state.lo, bottom);
    localStorage.setItem(KEY, JSON.stringify(state));
    const complete = state.lo <= bottom && state.hi >= top;
    publish({ clock, swaps: state.swaps, complete, covered: complete ? 86_400 : state.hi >= top ? (top - state.lo) * clock.blockSeconds : 0 });
  };
  keep();

  while (state.hi < top) {
    const ranges: [number, number][] = [];
    for (let from = state.hi + 1; from <= top && ranges.length < BATCH; from += SPAN) ranges.push([from, Math.min(top, from + SPAN - 1)]);
    state.swaps.push(...(await logs(ranges)));
    state.hi = ranges[ranges.length - 1][1];
    keep();
  }
  while (state.lo > bottom && listeners.size) {
    const ranges = pieces(bottom, state.lo - 1);
    state.swaps.push(...(await logs(ranges)));
    state.lo = ranges[ranges.length - 1][0];
    keep();
    // leave room for the page's own reads: the node rate limits
    await new Promise((done) => setTimeout(done, 600));
  }
}

async function run() {
  if (running) return;
  running = true;
  while (listeners.size) {
    if (!document.hidden) await update().catch(() => {});
    await new Promise((done) => setTimeout(done, 20_000));
  }
  running = false;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  // after the page's own first reads
  const timer = setTimeout(run, 4000);
  return () => {
    clearTimeout(timer);
    listeners.delete(listener);
  };
};
const empty: Tape = { swaps: [], complete: false, covered: 0 };

export const useTape = () => useSyncExternalStore(subscribe, () => tape, () => empty);
