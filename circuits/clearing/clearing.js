// Uniform-price clearing netlist.
// Inputs, LSB first: per bid i (commit order) price[w], qty[q], then deposit[w+q] (funding: true)
// or one valid bit (funding: false); then reserve[w], supply[q+ceil(log2 n)].
// Outputs: clearing price[w], then alloc[q] for each bid in commit order, then one valid bit per bid
// (funded, at or above the reserve, quantity not zero).
import { C } from "../lib/index.js";
import { ge, casSlice, sub, mul, constW } from "../lib/words.js";
import { BEST16, BEST32 } from "./networks.js";

function batcher(n) {
  const ce = [];
  for (let p = 1; p < n; p <<= 1)
    for (let k = p; k >= 1; k >>= 1)
      for (let j = k % p; j <= n - 1 - k; j += 2 * k)
        for (let i = 0; i <= Math.min(k - 1, n - j - k - 1); i++)
          if (Math.floor((i + j) / (2 * p)) === Math.floor((i + j + k) / (2 * p))) ce.push([i + j, i + j + k]);
  return ce;
}
export const network = (n) => (n === 16 ? BEST16 : n === 32 ? BEST32 : batcher(n));

export function widths({ n, w, q, funding }) {
  const k = Math.max(1, Math.ceil(Math.log2(n)));
  return { k, s: q + k, d: funding ? w + q : 1, nIn: n * (w + q + (funding ? w + q : 1)) + w + q + k, nOut: w + n * q + n };
}

// 1 iff price * qty <= deposit. Inputs price[w], qty[q], deposit[w+q].
export function fundingCheck({ w, q }) {
  const c = new C(2 * (w + q));
  const price = c.word(w), qty = c.word(q), deposit = c.word(w + q);
  return c.finalize([ge(c, deposit, mul(c, price, qty))]);
}

export function clearing({ n, w, q, funding }) {
  const { k, s, d, nIn } = widths({ n, w, q, funding });
  const c = new C(nIn);
  const bids = Array.from({ length: n }, () => ({ price: c.word(w), qty: c.word(q), extra: c.word(d) }));
  const reserve = c.word(w);
  let rem = c.word(s);

  // sort key = (price, ~index): all keys differ, so a descending sort breaks price ties by commit index
  const key = [], qty = [], isValid = [];
  bids.forEach((b, i) => {
    const funded = funding ? ge(c, b.extra, mul(c, b.price, b.qty)) : b.extra[0];
    const valid = c.and(c.and(funded, ge(c, b.price, reserve)), c.orTree(b.qty.slice()));
    isValid[i] = valid;
    key[i] = [...constW(n - 1 - i, k), ...b.price.map((x) => c.and(x, valid))];
    qty[i] = b.qty.map((x) => c.and(x, valid));
  });

  const swaps = [];
  for (const [x, y] of network(n)) {
    const keep = ge(c, key[x], key[y]);
    const cas = (A) => {
      const out = A[x].map((a, t) => casSlice(c, a, A[y][t], keep));
      A[x] = out.map((o) => o[0]);
      A[y] = out.map((o) => o[1]);
    };
    cas(key);
    cas(qty);
    swaps.push([x, y, keep]);
  }

  // fill from the top until supply runs out; the last bid that gets anything sets the price
  let price = constW(0, w);
  const alloc = [];
  for (let i = 0; i < n; i++) {
    const [diff, fits] = sub(c, rem, [...qty[i], ...constW(0, k)]);
    alloc[i] = qty[i].map((x, t) => c.mux(fits, rem[t], x));
    rem = diff.map((x) => c.and(x, fits));
    const took = c.orTree(alloc[i].slice());
    price = price.map((x, t) => c.mux(took, x, key[i][k + t]));
  }

  // undo the swaps to return allocations to commit order
  for (const [x, y, keep] of swaps.reverse()) {
    const out = alloc[x].map((a, t) => casSlice(c, a, alloc[y][t], keep));
    alloc[x] = out.map((o) => o[0]);
    alloc[y] = out.map((o) => o[1]);
  }
  return c.finalize([...price, ...alloc.flat(), ...isValid]);
}
