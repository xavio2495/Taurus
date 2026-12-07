import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decode, beatSliced } from "../lib/index.js";
import { encode, shareBucket, ageBucket, N_IN, N_OUT } from "./schema.js";
import { build, reference } from "./rules.js";
import { certificate, flatCertificate, path as certificatePath, flatPath } from "./gen-lean.js";
import { fixtures, path as fixturesPath } from "./gen-fixtures.js";

test("encoder bucket edges and shared vectors", () => {
  const s = 1n << 60n;
  assert.deepEqual([0n, (s >> 40n) - 1n, s >> 40n, s >> 7n, (s >> 7n) - 1n, s, s << 40n].map((x) => shareBucket(x, s)), [0, 0, 1, 34, 33, 41, 63]);
  assert.deepEqual([0, 1, 63, 64, 2 ** 40].map(ageBucket), [0, 1, 6, 7, 31]);
  const v = JSON.parse(readFileSync(new URL("./vectors.json", import.meta.url)));
  v.features.forEach((f, i) => assert.equal(encode({ isSell: v.isSell[i], amount: v.amount[i], age: v.age[i], volume: v.volume[i], supply: v.supply[i] }), f));
});

// every input in every reachable state; phases open in order, so only these four latch values occur
const STATES = [0, 1, 3, 7];
for (const trap of [false, true]) {
  test(`${trap ? "trap" : "honest"} netlist equals its reference on all inputs and reachable states`, () => {
    const art = build(trap), els = decode(art.bytes, N_IN), N = 1 << N_IN, W = N / 32;
    assert.equal(art.latch, 3);
    const lanes = Array.from({ length: N_IN }, (_, i) => {
      const a = new Int32Array(W);
      for (let x = 0; x < N; x++) if ((x >>> i) & 1) a[x >>> 5] |= 1 << (x & 31);
      return a;
    });
    let mismatches = 0;
    for (const state of STATES) {
      const st = [0, 1, 2].map((k) => new Int32Array(W).fill((state >> k) & 1 ? -1 : 0));
      const { out, ns } = beatSliced(els, N_IN, N_OUT, lanes, st, W);
      for (let x = 0; x < N; x++) {
        const get = (w) => w.reduce((v, a, i) => v | (((a[x >>> 5] >>> (x & 31)) & 1) << i), 0);
        const ref = reference(state, x, trap);
        if (get(out) !== ref.out || get(ns) !== ref.next) mismatches++;
      }
    }
    assert.equal(mismatches, 0);
  });
}

test("the Lean certificate is generated from the current netlist bytes", () => {
  assert.equal(readFileSync(certificatePath, "utf8"), certificate());
  assert.equal(readFileSync(flatPath, "utf8"), flatCertificate());
});

test("the Solidity fixtures match the current netlists", () => {
  assert.equal(readFileSync(fixturesPath, "utf8"), fixtures());
});
