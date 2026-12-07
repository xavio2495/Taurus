// Word-level blocks over the NAND builder. Words are arrays of signals, LSB first.

// a >= b (5 NAND per bit)
export function ge(c, a, b) {
  let g = c.nand(c.not(a[0]), b[0]);
  for (let i = 1; i < a.length; i++) {
    const n = c.nand(a[i], b[i]), p = c.nand(a[i], n), q = c.nand(b[i], n);
    g = c.nand(p, c.nand(g, q));
  }
  return g;
}

// one bit of a compare-exchange (6 NAND): s ? [a, b] : [b, a]
export function casSlice(c, a, b, s) {
  const as = c.nand(a, s), bs = c.nand(b, s);
  return [c.nand(as, c.nand(b, bs)), c.nand(c.nand(a, as), bs)];
}

function fa(c, a, b, ci) {
  const n1 = c.nand(a, b), x = c.nand(c.nand(a, n1), c.nand(b, n1));
  const n5 = c.nand(x, ci);
  return [c.nand(c.nand(x, n5), c.nand(ci, n5)), c.nand(n1, n5)];
}

// ripple adder; the result is one bit wider than the longer input
export function add(c, a, b, ci = 0) {
  const r = [];
  let carry = ci;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [s, co] = fa(c, a[i] ?? 0, b[i] ?? 0, carry);
    r.push(s);
    carry = co;
  }
  r.push(carry);
  return r;
}

// [a - b mod 2^w, a >= b]
export function sub(c, a, b) {
  const nb = a.map((_, i) => c.not(b[i] ?? 0));
  const r = add(c, a, nb, 1);
  return [r.slice(0, a.length), r[a.length]];
}

export const constW = (v, w) => Array.from({ length: w }, (_, i) => Number((BigInt(v) >> BigInt(i)) & 1n));

// unsigned shift-and-add multiplier, result width a + b
export function mul(c, a, b) {
  const width = a.length + b.length;
  let acc = null;
  b.forEach((bj, j) => {
    const row = new Array(j).fill(0).concat(a.map((x) => c.and(x, bj)));
    acc = acc ? add(c, acc, row).slice(0, width) : row;
  });
  while (acc.length < width) acc.push(0);
  return acc;
}
