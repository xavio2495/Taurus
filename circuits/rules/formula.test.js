import test from "node:test";
import assert from "node:assert/strict";
import { decode, beatSliced, runVectors, toBits, fromBits } from "../lib/index.js";
import { compile, evaluate, parse, ANTI_SNIPE } from "./formula.js";
import { reference } from "./rules.js";
import { fields, N_IN, N_OUT } from "./schema.js";
import { check } from "../checker/check.js";
import { card, render } from "../checker/card.js";

test("the compiler agrees with the reference meaning of every operator", () => {
  const exprs = [
    "size + volume", "size - volume", "size * volume", "size * volume * volume * volume * volume",
    "(size * 1000 + volume) / 7", "(volume * 999) % 13", "size == volume || age != 3 && sell",
    "size < volume", "size <= volume", "size > volume", "size >= volume", "min(size, volume, age)",
    "max(size, volume, age)", "clamp(size, age, volume)", "sell ? size : volume - size", "16777215 + size", "0 - 5 + size / 1",
  ];
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) % (1 << N_IN);
  const xs = Array.from({ length: 400 }, random);
  for (const text of exprs) {
    // the value is read 3 bits at a time through the fee output
    const parts = Array.from({ length: 8 }, (_, k) => compile({ allow: "1", fee: `((${text}) / ${8 ** k}) % 8` }));
    const runs = parts.map((a) => runVectors(a, xs.map((x) => toBits(x, N_IN))).out);
    xs.forEach((x, i) => {
      const f = fields(x);
      const want = evaluate(parse(text), { sell: f.isSell, size: f.amount, age: f.age, volume: f.volume });
      const got = runs.reduce((v, out, k) => v + fromBits(out[i].slice(1)) * 8 ** k, 0);
      assert.equal(got, want, `${text} on input ${x}`);
    });
  }
});

test("only the language is accepted", () => {
  for (const bad of ["size / age", "size / 0", "2 ^ 3", "1.5 * size", "-1", "price + 1", "size +", "min(size)", "99999999"]) {
    assert.throws(() => parse(bad), bad);
  }
  assert.throws(() => compile({ allow: "1", fee: "size" }), /tier from 0 to 7/);
  assert.throws(() => compile({ next: "age", allow: "1", fee: "0" }), /0\.\.7/);
});

test("the anti-snipe formulas behave exactly like the standard rule, and every card line is proved", () => {
  const art = compile(ANTI_SNIPE), els = decode(art.bytes, N_IN), N = 1 << N_IN, W = N / 32;
  const lanes = Array.from({ length: N_IN }, (_, i) => {
    const a = new Int32Array(W);
    for (let x = 0; x < N; x++) if ((x >>> i) & 1) a[x >>> 5] |= 1 << (x & 31);
    return a;
  });
  const thermometer = [0, 1, 3, 7]; // the standard rule's latches for phases 0..3
  for (let phase = 0; phase < 4; phase++) {
    const st = Array.from({ length: art.latch }, (_, k) => new Int32Array(W).fill((phase >> k) & 1 ? -1 : 0));
    const { out, ns } = beatSliced(els, N_IN, N_OUT, lanes, st, W);
    let mismatches = 0;
    for (let x = 0; x < N; x++) {
      const get = (w) => w.reduce((v, a, i) => v | (((a[x >>> 5] >>> (x & 31)) & 1) << i), 0);
      const ref = reference(thermometer[phase], x);
      if (get(out) !== ref.out || thermometer[get(ns)] !== ref.next) mismatches++;
    }
    assert.equal(mismatches, 0, `phase ${phase}`);
  }
  const r = check(art.bytes);
  assert.ok(card(r).every((l) => l.ok), render(r));
  assert.deepEqual(r.states, [0, 1, 2, 3]);
});
