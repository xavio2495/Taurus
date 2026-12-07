// Buyer-side checker: runs a rule netlist on every input in every reachable state. Pure, no I/O.
import { decode, beatSliced } from "../lib/index.js";
import { N_IN, N_OUT, FEE_BPS, fields } from "../rules/schema.js";

const N = 1 << N_IN, W = N >>> 5, MAX_LATCH = 8;
const lanes = Array.from({ length: N_IN }, (_, i) => {
  const a = new Int32Array(W);
  for (let x = 0; x < N; x++) if ((x >>> i) & 1) a[x >>> 5] |= 1 << (x & 31);
  return a;
});
const ZERO = new Int32Array(W), ONES = new Int32Array(W).fill(-1);
const bit = (words, x) => (words[x >>> 5] >>> (x & 31)) & 1;

// all 2^N_IN beats from one state: per input, tier | allow << 3 | next state << 4
function table(els, state, nLatch) {
  const st = Array.from({ length: nLatch }, (_, k) => ((state >> k) & 1 ? ONES : ZERO));
  const { out, ns } = beatSliced(els, N_IN, N_OUT, lanes, st, W);
  const t = new Uint16Array(N);
  for (let x = 0; x < N; x++) {
    let v = bit(out[1], x) | (bit(out[2], x) << 1) | (bit(out[3], x) << 2) | (bit(out[0], x) << 3);
    for (let k = 0; k < nLatch; k++) v |= bit(ns[k], x) << (4 + k);
    t[x] = v;
  }
  return t;
}

// which inputs are wired (through gates or latches) to the next-state bits
export function stateCone(els) {
  const dep = new Int32Array(2 + N_IN + els.length);
  for (let i = 0; i < N_IN; i++) dep[2 + i] = 1 << i;
  for (let changed = true; changed;) {
    changed = false;
    els.forEach((e, j) => {
      const v = e.op === 0 ? dep[e.a] | dep[e.b] : dep[e.d];
      if (v !== dep[2 + N_IN + j]) { dep[2 + N_IN + j] = v; changed = true; }
    });
  }
  return els.reduce((m, e) => (e.op === 1 ? m | dep[e.d] : m), 0);
}

export function check(bytes) {
  const els = decode(bytes, N_IN); // throws on anything but NAND and LATCH, so the rule cannot call out
  const nLatch = els.filter((e) => e.op === 1).length;
  if (els.length - nLatch < N_OUT || els.slice(-N_OUT).some((e) => e.op !== 0)) throw new Error("outputs must be gates");
  if (nLatch > MAX_LATCH) throw new Error(`more than ${MAX_LATCH} latches: too many states to check`);

  const tables = new Map(), queue = [0], reach = {}; // reach[state] = the swap that first leads there
  while (queue.length) {
    const s = queue.pop();
    if (tables.has(s)) continue;
    const t = table(els, s, nLatch);
    tables.set(s, t);
    for (let x = 0; x < N; x++) { // denied swaps revert, so they lead nowhere
      const next = t[x] >> 4;
      if (!(t[x] & 8) || tables.has(next) || next in reach) continue;
      reach[next] = { from: s, x };
      queue.push(next);
    }
  }
  const states = [...tables.keys()].sort((a, b) => a - b);

  const bps = (v) => FEE_BPS[v & 7];
  const worst = new Map(); // highest fee any allowed swap can be charged from a state
  let sellBlocked = null, maxBuy = null, maxSell = null, feeVaries = null, deniedBuy = null; // the smallest buy ever denied
  for (const s of states) {
    const t = tables.get(s), seen = new Map(); // (age, volume) -> first allowed input
    for (let x = 0; x < N; x++) {
      const f = fields(x);
      if (!(t[x] & 8)) {
        if (f.isSell) sellBlocked ??= { state: s, x };
        else if (!deniedBuy || f.amount < fields(deniedBuy.x).amount) deniedBuy = { state: s, x };
        continue;
      }
      const hit = { state: s, x, bps: bps(t[x]) };
      if (!worst.has(s) || hit.bps > worst.get(s).bps) worst.set(s, hit);
      if (f.isSell) { if (!maxSell || hit.bps > maxSell.bps) maxSell = hit; }
      else if (!maxBuy || hit.bps > maxBuy.bps) maxBuy = hit;
      const key = x >> 7, first = seen.get(key);
      if (first === undefined) seen.set(key, x);
      else if (bps(t[first]) !== hit.bps) feeVaries ??= { state: s, x: first, y: x };
    }
  }
  // the youngest age and smallest volume at which any swap opens a new phase
  const opens = {};
  for (const s of states) {
    const t = tables.get(s);
    for (let x = 0; x < N; x++) {
      const next = t[x] >> 4;
      if (!(t[x] & 8) || next === s) continue;
      const f = fields(x), o = (opens[next] ??= { age: f.age, volume: f.volume });
      o.age = Math.min(o.age, f.age);
      o.volume = Math.min(o.volume, f.volume);
    }
  }
  let feeRises = null;
  for (const s of states) {
    const t = tables.get(s);
    for (let x = 0; x < N && !feeRises; x++) {
      if (!(t[x] & 8)) continue;
      const later = worst.get(t[x] >> 4);
      if (later && later.bps > bps(t[x])) feeRises = { state: s, x, bps: bps(t[x]), later };
    }
  }
  return {
    cases: states.length * N, states, latches: nLatch, nand: els.length - nLatch,
    reach, opens: Object.values(opens), sellBlocked, deniedBuy, maxBuy, maxSell, feeRises, feeVaries,
    freeBuyBucket: deniedBuy ? fields(deniedBuy.x).amount - 1 : 63, // every buy in this bucket or below is allowed in every state
    stateReadsTrade: (stateCone(els) & 0x7f) !== 0,
  };
}
