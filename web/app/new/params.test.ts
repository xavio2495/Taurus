// run: node --test app/new/params.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "../../../circuits/rules/rules.js";
import { check } from "../../../circuits/checker/check.js";
import { counterexample, KINDS } from "../../../circuits/checker/refute.js";
import { auctionParams, checkDetails, provedClaims, ruleBytes, simpleAuction, startTick, type AuctionForm } from "./params.ts";

test("hex files and raw files give the same bytes", () => {
  const bytes = new Uint8Array(build(false).bytes);
  const hex = new TextEncoder().encode(`0x${Buffer.from(bytes).toString("hex")}\n`);
  assert.deepEqual(ruleBytes(hex), bytes);
  assert.deepEqual(ruleBytes(bytes), bytes);
  assert.throws(() => ruleBytes(new TextEncoder().encode("hello")));
});

test("start tick", () => {
  assert.equal(startTick(1_000_000), 138180);
  assert.throws(() => startTick(0));
});

test("only claims without a counterexample are offered", () => {
  for (const trap of [false, true]) {
    const r = check(build(trap).bytes);
    const claims = provedClaims(r);
    for (const c of claims) assert.equal(counterexample(r, KINDS[c.kind], c.param), null, c.text);
    assert.equal(claims.some((c) => c.kind === 2), !trap);
    assert.equal(claims.some((c) => c.kind === 1), !trap);
  }
});

test("auction bounds", () => {
  const good: AuctionForm = {
    lots: "100", lotSize: "1000", priceStep: "0.000001", reserve: "0.00001", minDeposit: "0.0001", forfeitPercent: "10",
    biddingMinutes: "60", proofMinutes: "30", revealHours: "24", settleHours: "24",
  };
  const supply = BigInt(10) ** BigInt(27);
  const p = auctionParams(good, supply, 18, 1000);
  assert.equal(p.reservePrice, BigInt(10));
  assert.equal(p.voidAt - p.revealEnd, BigInt(86400));
  for (const bad of [
    { proofMinutes: "9" }, { proofMinutes: "1441" }, { revealHours: "23" }, { settleHours: "1" }, { forfeitPercent: "4" },
    { forfeitPercent: "11" }, { lots: "4096" }, { reserve: "0.005" }, { reserve: "0.0000015" }, { lotSize: "10000000" },
  ]) {
    assert.throws(() => auctionParams({ ...good, ...bad }, supply, 18, 1000), JSON.stringify(bad));
  }
});

test("the simple auction choices pass the full bounds", () => {
  for (const [supply, price] of [["1000000000", "0.000001"], ["1000000", "0.0000000015"], ["21000000", "0.5"]]) {
    const total = BigInt(supply) * BigInt(10) ** BigInt(18);
    const p = auctionParams(simpleAuction({ percentForSale: "30", lowestPrice: price, biddingMinutes: "60" }, total, 18), total, 18, 1000);
    assert.equal(p.reservePrice, BigInt(100));
    assert.equal(p.supplyLots * p.lot, (total * BigInt(3)) / BigInt(10));
  }
  assert.throws(() => simpleAuction({ percentForSale: "100", lowestPrice: "1", biddingMinutes: "60" }, BigInt(10) ** BigInt(24), 18));
  assert.throws(() => checkDetails("x".repeat(281), "", ""));
  assert.throws(() => checkDetails("", "http://example.com", ""));
  checkDetails("é".repeat(140), "https://example.com", "");
});
