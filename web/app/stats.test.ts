// run: node --test app/stats.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { change, fill, totals } from "./stats.ts";

const clock = { head: 1000, headTime: 5000, blockSeconds: 1 };
const E = BigInt(10) ** BigInt(18);
const swap = (block: number, quote: bigint, tokens: bigint, root: number) => ({
  pool: "p", block, amount0: String(quote), amount1: String(tokens), sqrtPrice: String(BigInt(root) << BigInt(96)), tx: "0x",
});
// native quote is currency0, so tokenIs0 is false
const pool = { tokenIs0: false, quoteDecimals: 18 };

test("direction, time and price", () => {
  const buy = fill(swap(900, -E, BigInt(100) * E, 10), pool, clock);
  assert.deepEqual([buy.buy, buy.tokens, buy.quote, buy.time], [true, 100, 1, 4900]);
  assert.ok(Math.abs(buy.price - 0.01) < 1e-12);
  assert.equal(fill(swap(900, E, BigInt(-100) * E, 10), pool, clock).buy, false);
});

test("change over a window and totals", () => {
  const fills = [fill(swap(100, -E, E, 10), pool, clock), fill(swap(990, -E, E, 5), pool, clock)];
  // price went from 1/100 to 1/25
  assert.ok(Math.abs(change(fills, 0.04, 5000, 60) - 3) < 1e-9);
  assert.equal(change([], 0.04, 5000, 60), 0);
  assert.deepEqual(totals(fills), { volume: 2, buys: 2, sells: 0, last: 4990 });
});
