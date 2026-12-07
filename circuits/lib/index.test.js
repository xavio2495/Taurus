import test from "node:test";
import assert from "node:assert/strict";
import { C, runVectors, toBits, fromBits } from "./index.js";

test("4-bit adder: all inputs, evaluated from the emitted bytes", () => {
  const c = new C(8), a = c.word(4), b = c.word(4), out = [];
  let carry = 0;
  for (let i = 0; i < 4; i++) {
    const x = c.xor(a[i], b[i]);
    out.push(c.xor(x, carry));
    carry = c.or(c.and(a[i], b[i]), c.and(x, carry));
  }
  const art = c.finalize([...out, carry]);
  const ins = Array.from({ length: 256 }, (_, v) => toBits(v, 8));
  runVectors(art, ins).out.forEach((o, v) => assert.equal(fromBits(o), (v & 15) + (v >> 4)));
});

test("latch: outputs the previous bit, stores d", () => {
  const c = new C(1), [x] = c.inputs(1), q = c.latch();
  c.setD(q, c.or(q, x)); // sticky bit
  const art = c.finalize([q]);
  assert.equal(art.latch, 1);
  const r = runVectors(art, [[0], [1], [0], [0]], [[0], [0], [1], [0]]);
  assert.deepEqual(r.out.map((o) => o[0]), [0, 0, 1, 0]);
  assert.deepEqual(r.ns.map((s) => s[0]), [0, 1, 1, 0]);
});
