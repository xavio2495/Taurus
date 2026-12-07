// NAND/LATCH circuit builder -> TAP-02 bytes, plus an evaluator that runs on the emitted BYTES.
// Signal numbering (TAP-02 §2): 0 = const0, 1 = const1, 2..2+nIn-1 = inputs, then one signal per record.
// Outputs are the last nOut signals. LATCH (op 1, 3-byte d) outputs its previous-beat bit; new state = s[d].
class C {
  constructor(nIn) {
    this.nIn = nIn; this.g = [];            // g[k] = [a,b] (NAND) or {L:d} (LATCH); signal = 2+nIn+k
    this.h = new Map(); this.notOf = new Map(); this.nextIn = 0;
  }
  get base() { return 2 + this.nIn; }
  in(i) { if (i >= this.nIn) throw new Error("input out of range"); return 2 + i; }
  inputs(n) { const r = []; for (let i = 0; i < n; i++) r.push(this.in(this.nextIn++)); return r; }
  word(w) { return this.inputs(w); }               // LSB first
  isGate(s) { return s >= this.base && Array.isArray(this.g[s - this.base]); }
  nand(a, b) {
    if (a === 0 || b === 0) return 1;
    if (a === 1) return this.not(b);
    if (b === 1) return this.not(a);
    if (a === b) return this.not(a);
    if (this.notOf.get(a) === b || this.notOf.get(b) === a) return 1; // x & ~x = 0
    if (a > b) [a, b] = [b, a];
    const k = a + "," + b; const e = this.h.get(k); if (e !== undefined) return e;
    this.g.push([a, b]); const s = this.base + this.g.length - 1; this.h.set(k, s); return s;
  }
  not(a) {
    if (a === 0) return 1; if (a === 1) return 0;
    const n = this.notOf.get(a); if (n !== undefined) return n;
    const k = a + "," + a; let s = this.h.get(k);
    if (s === undefined) { this.g.push([a, a]); s = this.base + this.g.length - 1; this.h.set(k, s); }
    this.notOf.set(s, a); this.notOf.set(a, s); return s;
  }
  and(a, b) { return this.not(this.nand(a, b)); }
  or(a, b) { return this.nand(this.not(a), this.not(b)); }
  nor(a, b) { return this.not(this.or(a, b)); }
  xor(a, b) {
    if (a === 0) return b; if (b === 0) return a; if (a === 1) return this.not(b); if (b === 1) return this.not(a);
    if (a === b) return 0;
    const t = this.nand(a, b); return this.nand(this.nand(a, t), this.nand(b, t));
  }
  xnor(a, b) { return this.not(this.xor(a, b)); }
  mux(s, a, b) { // s ? b : a  (3 gates + shared NOT s)
    if (a === b) return a; if (s === 0) return a; if (s === 1) return b;
    return this.nand(this.nand(a, this.not(s)), this.nand(b, s));
  }
  latch() { this.g.push({ L: -1 }); return this.base + this.g.length - 1; }
  setD(l, d) { this.g[l - this.base].L = d; }
  orTree(xs) { if (!xs.length) return 0; while (xs.length > 1) { const y = []; for (let i = 0; i < xs.length; i += 2) y.push(i + 1 < xs.length ? this.or(xs[i], xs[i + 1]) : xs[i]); xs = y; } return xs[0]; }
  andTree(xs) { if (!xs.length) return 1; while (xs.length > 1) { const y = []; for (let i = 0; i < xs.length; i += 2) y.push(i + 1 < xs.length ? this.and(xs[i], xs[i + 1]) : xs[i]); xs = y; } return xs[0]; }

  // ---- finalize: DCE from outputs (+ live latches' d), place outputs last, emit TAP-02 bytes ----
  finalize(outs) {
    const B = this.base, G = this.g, nS = B + G.length;
    const live = new Uint8Array(nS); const st = outs.slice();
    while (st.length) { const s = st.pop(); if (s < B || live[s]) continue; live[s] = 1; const e = G[s - B];
      if (Array.isArray(e)) st.push(e[0], e[1]); else { if (e.L < 0) throw new Error("latch without d"); st.push(e.L); } }
    // use counts among live records
    const used = new Uint32Array(nS);
    for (let s = B; s < nS; s++) if (live[s]) { const e = G[s - B]; if (Array.isArray(e)) { used[e[0]]++; if (e[1] !== e[0]) used[e[1]]++; } else used[e.L]++; }
    const cnt = new Map(); outs.forEach(o => cnt.set(o, (cnt.get(o) || 0) + 1));
    const movable = outs.map(o => o >= B && Array.isArray(G[o - B]) && used[o] === 0 && cnt.get(o) === 1);
    const tailSet = new Set(outs.filter((o, i) => movable[i]));
    const order = []; for (let s = B; s < nS; s++) if (live[s] && !tailSet.has(s)) order.push(s);
    const map = new Int32Array(nS).fill(-1); for (let i = 0; i < B; i++) map[i] = i;
    const recs = []; // {op:0,a,b} | {op:1,d(old)}
    for (const s of order) { map[s] = B + recs.length; const e = G[s - B]; recs.push(Array.isArray(e) ? { op: 0, a: e[0], b: e[1] } : { op: 1, d: e.L }); }
    let bufs = 0; const pre = [];
    outs.forEach((o, i) => { if (!movable[i] && !(o >= B && Array.isArray(G[o - B]))) { // input/const/latch: needs NOT then NOT
      recs.push({ op: 0, a: o, b: o, raw: true }); pre[i] = B + recs.length - 1; bufs++; } });
    outs.forEach((o, i) => {
      if (movable[i]) { const e = G[o - B]; map[o] = B + recs.length; recs.push({ op: 0, a: e[0], b: e[1] }); }
      else if (pre[i] !== undefined) { recs.push({ op: 0, a: pre[i], b: pre[i], fixed: true }); bufs++; }
      else { const e = G[o - B]; recs.push({ op: 0, a: e[0], b: e[1] }); bufs++; } // duplicate the output gate: 1 gate
    });
    // remap
    const R = recs.map(r => r.op === 1 ? { op: 1, d: map[r.d] } : r.fixed ? { op: 0, a: r.a, b: r.b } : { op: 0, a: r.raw ? map[r.a] : map[r.a], b: map[r.b] });
    for (const r of R) if ((r.op === 0 && (r.a < 0 || r.b < 0)) || (r.op === 1 && r.d < 0)) throw new Error("remap failure");
    const nG = R.filter(r => r.op === 0).length, nL = R.length - nG;
    const bytes = []; for (const r of R) { if (r.op === 0) bytes.push(0, r.a >> 16, (r.a >> 8) & 255, r.a & 255, r.b >> 16, (r.b >> 8) & 255, r.b & 255); else bytes.push(1, r.d >> 16, (r.d >> 8) & 255, r.d & 255); }
    return { nIn: this.nIn, nOut: outs.length, nand: nG, latch: nL, records: R.length, bufs, bytes: Buffer.from(bytes) };
  }
}

// ---- decode + evaluate the emitted bytes (independent of the builder) ----
function decode(buf, nIn) { // buf may be untrusted chain data: accepts a Buffer or Uint8Array, throws on anything malformed
  const els = []; let p = 0;
  const u24 = (i) => buf[i] * 65536 + buf[i + 1] * 256 + buf[i + 2];
  while (p < buf.length) { const op = buf[p], len = op === 0 ? 7 : op === 1 ? 4 : 0;
    if (!len) throw new Error("opcode " + op);
    if (p + len > buf.length) throw new Error("truncated record");
    if (op === 0) { const a = u24(p + 1), b = u24(p + 4), self = 2 + nIn + els.length;
      if (a >= self || b >= self) throw new Error("forward NAND ref"); els.push({ op, a, b }); }
    else els.push({ op, d: u24(p + 1) });
    p += len; }
  if (els.some((e) => e.op === 1 && e.d >= 2 + nIn + els.length)) throw new Error("latch ref out of range");
  return els;
}
// bit-sliced beat: inp[i], st[k] are Int32Array(W) lane words; returns {out:[Int32Array], ns:[Int32Array]}
function beatSliced(els, nIn, nOut, inp, st, W) {
  const n = 2 + nIn + els.length; const S = new Array(n);
  S[0] = new Int32Array(W); S[1] = new Int32Array(W).fill(-1);
  for (let i = 0; i < nIn; i++) S[2 + i] = inp[i];
  let k = 0;
  for (let j = 0; j < els.length; j++) { const e = els[j];
    if (e.op === 0) { const A = S[e.a], Bv = S[e.b], R = new Int32Array(W); for (let x = 0; x < W; x++) R[x] = ~(A[x] & Bv[x]); S[2 + nIn + j] = R; }
    else S[2 + nIn + j] = st[k++]; }
  const ns = []; for (let j = 0; j < els.length; j++) if (els[j].op === 1) ns.push(S[els[j].d]);
  return { out: S.slice(n - nOut), ns };
}
function depthOf(els, nIn, nOut) { // combinational depth (LATCH outputs = depth 0)
  const d = new Int32Array(2 + nIn + els.length); let m = 0;
  els.forEach((e, j) => { const s = 2 + nIn + j; d[s] = e.op === 0 ? 1 + Math.max(d[e.a], d[e.b]) : 0; });
  for (let j = d.length - nOut; j < d.length; j++) m = Math.max(m, d[j]); return m;
}
// pack per-vector bit arrays into lanes: vecs = array of Uint8Array/arrays of bits (length nbits)
function pack(vecs, nbits) { const W = Math.ceil(vecs.length / 32); const r = [];
  for (let i = 0; i < nbits; i++) { const a = new Int32Array(W); vecs.forEach((v, x) => { if (v[i]) a[x >> 5] |= 1 << (x & 31); }); r.push(a); } return r; }
function unpack(words, nVec) { const r = []; for (let x = 0; x < nVec; x++) r.push(words.map(w => (w[x >> 5] >>> (x & 31)) & 1)); return r; }
// helpers for words
const toBits = (v, w) => { const r = []; for (let i = 0; i < w; i++) r.push(Number((BigInt(v) >> BigInt(i)) & 1n)); return r; };
const fromBits = (b) => b.reduce((acc, x, i) => acc + (x ? 2 ** i : 0), 0);
// run vectors through bytes: ins = array of input bit arrays (length nIn), st optional
function runVectors(art, ins, sts) {
  const els = art.els || (art.els = decode(art.bytes, art.nIn));
  const nL = els.filter(e => e.op === 1).length; const out = []; const nst = [];
  for (let off = 0; off < ins.length; off += 32 * 2048) {
    const chunk = ins.slice(off, off + 32 * 2048); const W = Math.ceil(chunk.length / 32);
    const I = pack(chunk, art.nIn); const S = pack(sts ? sts.slice(off, off + chunk.length) : chunk.map(() => []), nL);
    const r = beatSliced(els, art.nIn, art.nOut, I, S, W);
    out.push(...unpack(r.out, chunk.length)); if (nL) nst.push(...unpack(r.ns, chunk.length)); }
  return { out, ns: nst };
}
let seed = 0x9e3779b9; function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; }
function rint(bits) { let v = 0n; for (let i = 0; i < bits; i += 16) v |= BigInt(Math.floor(rnd() * 65536)) << BigInt(i); return Number(v & ((1n << BigInt(bits)) - 1n)); }
function setSeed(s) { seed = s >>> 0 || 1; }
export { C, decode, beatSliced, depthOf, pack, unpack, toBits, fromBits, runVectors, rnd, rint, setSeed };
