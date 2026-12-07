import test from "node:test";
import assert from "node:assert/strict";
import { check } from "./check.js";
import { card, render, bondLine, CLAIMS } from "./card.js";
import { counterexample } from "./refute.js";
import { build } from "../rules/rules.js";
import { PRESETS } from "../rules/presets.js";
import { fields } from "../rules/schema.js";
import { C } from "../lib/index.js";

test("honest rule: every line proved", () => {
  const r = check(build().bytes);
  assert.ok(card(r).every((l) => l.ok), render(r));
  assert.deepEqual(r.states, [0, 1, 3, 7]);
  assert.equal(r.cases, 4 * 2 ** 18);
  assert.equal(r.maxSell.bps, 300);
  assert.ok(card(r).some((l) => l.text === "The rule charges at most 3%, plus up to 0.1% if Uniswap turns on its protocol fee."));
  assert.equal(r.freeBuyBucket, 33);
  assert.ok(card(r).some((l) => l.text === "The rule's phases are reached only after at least 64 seconds and 0.781% of supply traded; then at least 9 minutes and 6.25% of supply traded; then at least 68 minutes and 25% of supply traded."), render(r));
});

test("trap rule: red, with the trapping input", () => {
  const r = check(build(true).bytes);
  assert.equal(r.maxSell.bps, 9000);
  const f = fields(r.feeRises.later.x);
  assert.ok(f.isSell && f.amount >= 31 && r.feeRises.later.bps === 9000);
  assert.equal(card(r).filter((l) => !l.ok).length, 4); // size-dependent 90% fee, rising, and hasty phases
});

test("a rule that blocks sells is caught", () => {
  const c = new C(18), [isSell] = c.inputs(1);
  const r = check(c.finalize([c.not(isSell), 0, 0, 0]).bytes);
  assert.equal(r.sellBlocked.x & 1, 1);
});

test("malformed or oversized netlists are refused", () => {
  const good = build().bytes;
  assert.throws(() => check(good.subarray(0, good.length - 1)), /truncated/);
  assert.throws(() => check(Uint8Array.from([2, 0, 0, 0])), /opcode/);
});

test("a violated fee bound reads as a warning", () => {
  assert.ok(card(check(build(true).bytes)).some((l) => !l.ok && l.text === "Some swaps pay a 90% fee."));
});

test("counterexamples for bonded claims: none on the honest rule, the trap input on the trap", () => {
  const honest = check(build().bytes), trapped = check(build(true).bytes);
  for (const [kind, param] of [["AlwaysSell"], ["MaxFee", 300], ["FeeNeverRises"], ["FreeBuy", 33]]) {
    assert.equal(counterexample(honest, kind, param), null, kind);
  }
  assert.deepEqual(counterexample(trapped, "FeeNeverRises"), { path: [], state: 0, x: 0, y: 0x53f });
  assert.equal(counterexample(trapped, "MaxFee", 300).x, 0x53f);
  // a claim broken only after the first phase comes with the swaps that get there
  const later = counterexample(honest, "FreeBuy", 34);
  assert.deepEqual([later.state, later.path.length], [0, 0]);
});

test("a bond reads as the card sentence it backs, and who gets what", () => {
  const bond = { kind: "FeeNeverRises", param: 0, amount: 10n, currency: "0x" + "0".repeat(40), end: 100, closed: false };
  assert.equal(bondLine(bond, 50), "10 wei bonded on \"The rule's fee never rises after your swap.\", until 1970-01-01T00:01:40.000Z, a refuter receives half; half is burned.");
  assert.match(bondLine({ ...bond, closed: true }), /taken or returned/);
});

test("every preset: all lines proved, the schema's shape, and the fee it names", () => {
  const expected = { honest: [300, 33, 3], flat1: [100, 63, 0], free: [0, 63, 0], formula: [300, 33, 3] };
  for (const p of PRESETS) {
    const art = p.build(), r = check(art.bytes);
    assert.ok(card(r).every((l) => l.ok), `${p.key}\n${render(r)}`);
    assert.deepEqual([art.nIn, art.nOut], [18, 4]);
    assert.deepEqual([Math.max(r.maxBuy.bps, r.maxSell.bps), r.freeBuyBucket, art.latch], expected[p.key], p.key);
  }
});

test("claim sentences are the card's own", () => {
  const r = check(build().bytes), texts = card(r).map((l) => l.text);
  for (const [kind, param] of [["AlwaysSell"], ["MaxFee", 300], ["FeeNeverRises"], ["FreeBuy", 33]]) {
    assert.ok(texts.includes(CLAIMS[kind](param)), kind);
  }
  assert.equal(CLAIMS.FreeBuy(63), "Buys are never blocked.");
});
