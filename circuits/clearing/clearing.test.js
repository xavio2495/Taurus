import test from "node:test";
import assert from "node:assert/strict";
import { runVectors, toBits, fromBits } from "../lib/index.js";
import { clearing, fundingCheck, widths, network } from "./clearing.js";
import { referenceClearing } from "./reference.js";

const BATCH = 8192;

// vectors are { bids: [{price, qty, deposit | valid}], reserve, supply }
function check(p, art, count, vector) {
  const { w, q, funding } = p;
  const { s, d } = widths(p);
  let accepted = 0;
  for (let off = 0; off < count; off += BATCH) {
    const vs = Array.from({ length: Math.min(BATCH, count - off) }, (_, i) => vector(off + i));
    const ins = vs.map((v) => [
      ...v.bids.flatMap((b) => [...toBits(b.price, w), ...toBits(b.qty, q), ...toBits(funding ? b.deposit : b.valid, d)]),
      ...toBits(v.reserve, w), ...toBits(v.supply, s),
    ]);
    runVectors(art, ins).out.forEach((o, x) => {
      const v = vs[x];
      const want = referenceClearing({ ...v, bids: v.bids.map((b) => ({ ...b, funded: funding ? b.price * b.qty <= b.deposit : !!b.valid })) });
      const price = fromBits(o.slice(0, w));
      const alloc = v.bids.map((_, i) => fromBits(o.slice(w + i * q, w + (i + 1) * q)));
      const valid = o.slice(w + v.bids.length * q);
      assert.deepEqual({ price, alloc, valid }, want, JSON.stringify(v));
      if (price) accepted++;
    });
  }
  assert.ok(accepted > count / 10, "vectors barely exercise acceptance");
}

// every input assignment of a small instance
function exhaustive(p) {
  const { w, q, n, funding } = p;
  const { s, d, nIn } = widths(p);
  test(`exhaustive n=${n} w=${w} q=${q} funding=${funding}: 2^${nIn}`, () => {
    check(p, clearing(p), 2 ** nIn, (x) => {
      const take = (bits) => { const v = x % 2 ** bits; x = Math.floor(x / 2 ** bits); return v; };
      const bids = Array.from({ length: n }, () => ({ price: take(w), qty: take(q), [funding ? "deposit" : "valid"]: take(d) }));
      return { bids, reserve: take(w), supply: take(s) };
    });
  });
}
exhaustive({ n: 2, w: 2, q: 2, funding: true });
exhaustive({ n: 3, w: 2, q: 2, funding: false });
exhaustive({ n: 4, w: 1, q: 2, funding: false });

let seed = 7;
const rnd = (m) => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % m; };

// uniform, tie-heavy (few distinct prices) and boundary (extremes, deposit exactly at or below cost)
function sample(p) {
  const { n, w, q } = p;
  const { s } = widths(p);
  return (x) => {
    const mode = x % 3;
    const price = () => (mode === 0 ? rnd(2 ** w) : mode === 1 ? 100 + rnd(3) : [0, 1, 2 ** w - 2, 2 ** w - 1][rnd(4)]);
    const qty = () => (mode === 2 ? [0, 1, 2 ** q - 1][rnd(3)] : rnd(2 ** q));
    const bids = Array.from({ length: n }, () => {
      const b = { price: price(), qty: qty() };
      const cost = b.price * b.qty;
      b.deposit = [cost, cost, cost + 1, Math.max(0, cost - 1), 2 ** (w + q) - 1][rnd(5)];
      b.valid = rnd(8) ? 1 : 0;
      return b;
    });
    return { bids, reserve: mode === 1 ? 99 + rnd(3) : rnd(4) ? 0 : price(), supply: rnd(2) ? rnd(2 ** s) : rnd(2 ** q * 2) };
  };
}
for (const [p, count] of [
  [{ n: 16, w: 12, q: 8, funding: false }, 30000],
  [{ n: 16, w: 16, q: 16, funding: true }, 6000],
  [{ n: 32, w: 12, q: 8, funding: false }, 6000],
])
  test(`random and tie-heavy n=${p.n} w=${p.w} q=${p.q} funding=${p.funding}: ${count}`, () => check(p, clearing(p), count, sample(p)));

test("funding check, exhaustive at w=4 q=4", () => {
  const art = fundingCheck({ w: 4, q: 4 });
  const ins = Array.from({ length: 2 ** 16 }, (_, x) => toBits(x, 16));
  runVectors(art, ins).out.forEach((o, x) => assert.equal(o[0], Number((x & 15) * ((x >> 4) & 15) <= x >> 8)));
});

// The netlist has no identity inputs at all (price, qty, valid per bid, then reserve and supply), so what
// is left to check is that the price does not depend on which slot a bid sits in.
test("price does not depend on bid order", () => {
  const p = { n: 16, w: 12, q: 8, funding: false };
  const art = clearing(p), make = sample(p), { s, d } = widths(p);
  assert.equal(art.nIn, p.n * (p.w + p.q + 1) + p.w + s);
  const encode = (v, bids) => [
    ...bids.flatMap((b) => [...toBits(b.price, p.w), ...toBits(b.qty, p.q), ...toBits(b.valid, d)]),
    ...toBits(v.reserve, p.w), ...toBits(v.supply, s),
  ];
  const vectors = Array.from({ length: 4000 }, (_, x) => make(x));
  const shuffled = vectors.map((v) => {
    const bids = v.bids.slice();
    for (let i = bids.length - 1; i > 0; i--) { const j = rnd(i + 1); [bids[i], bids[j]] = [bids[j], bids[i]]; }
    return bids;
  });
  const a = runVectors(art, vectors.map((v) => encode(v, v.bids))).out;
  const b = runVectors(art, vectors.map((v, x) => encode(v, shuffled[x]))).out;
  a.forEach((o, x) => assert.deepEqual(b[x].slice(0, p.w), o.slice(0, p.w), `vector ${x}`));
});

// 0-1 principle: a comparator network sorts everything iff it sorts every binary input
test("16-wire network sorts every 0-1 input", () => {
  for (let v = 0; v < 2 ** 16; v++) {
    let x = v;
    for (const [a, b] of network(16)) if ((x >> a) & 1 && !((x >> b) & 1)) x ^= (1 << a) | (1 << b);
    // sorted means the ones fill the top wires
    assert.ok(((0xffff ^ x) & ((0xffff ^ x) + 1)) === 0, `input ${v}`);
  }
});
