import test from "node:test";
import assert from "node:assert/strict";
import { lotsFor, pricePerToken, ticksFor, tokensOf } from "./data.ts";

// the testnet launch units: 1000 tokens a lot, a price step of 1e10 wei per lot
const u = { tick: BigInt("10000000000"), lot: BigInt("1000000000000000000000"), tokenDecimals: 18, quoteDecimals: 18 };

test("prices per token round trip and never round a bid up", () => {
  assert.equal(pricePerToken(BigInt(600), u), "0.000000006");
  assert.equal(ticksFor("0.000000006", u), 600);
  assert.equal(ticksFor("0.0000000060099", u), 600);
  assert.equal(ticksFor("0.000000000001", u), 0);
});

test("quantities are whole lots", () => {
  assert.equal(lotsFor("150000", u), 150);
  assert.equal(lotsFor("1500", u), null);
  assert.equal(tokensOf(150, u), "150000");
});
