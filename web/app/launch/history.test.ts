// run: node --test app/launch/history.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { SWAP, TRANSFER, apply, type Log } from "./history.ts";

const word = (n: bigint) => BigInt.asUintN(256, n).toString(16).padStart(64, "0");
const topic = (a: string) => "0x" + a.slice(2).padStart(64, "0");
const token = "0x" + "11".repeat(20);
const manager = "0x" + "22".repeat(20);
const alice = "0x" + "aa".repeat(20);
const pool = { token, poolId: "0x" + "33".repeat(32), poolManager: manager, tokenIs0: false, quoteDecimals: 18 };
const E = BigInt(10) ** BigInt(18);

const transfer = (from: string, to: string, value: bigint, tx: string): Log =>
  ({ address: token, topics: [TRANSFER, topic(from), topic(to)], data: "0x" + word(value), blockNumber: "0x10", transactionHash: tx });
const swap = (quote: bigint, tokens: bigint, tx: string): Log => ({
  // native quote is currency0; sqrt price 1000 * 2^96 = a million tokens per OKB
  address: manager, topics: [SWAP, pool.poolId], blockNumber: "0x10", transactionHash: tx,
  data: "0x" + word(quote) + word(tokens) + word(BigInt(1000) << BigInt(96)) + word(BigInt(0)) + word(BigInt(0)) + word(BigInt(0)),
});

test("a buy and a sell: direction, amounts, price, trader and balances", () => {
  const empty = { from: 0, next: 0, trades: [], balances: {} };
  const h = apply(empty, [
    transfer(manager, alice, BigInt(100) * E, "0x1"), swap(-E / BigInt(10000), BigInt(100) * E, "0x1"),
    transfer(alice, manager, BigInt(40) * E, "0x2"), swap(E / BigInt(25000), BigInt(-40) * E, "0x2"),
  ], pool);
  assert.deepEqual(h.trades.map((t) => [t.buy, t.tokens, t.quote, t.trader]), [[true, 100, 0.0001, alice], [false, 40, 0.00004, alice]]);
  assert.ok(Math.abs(h.trades[0].price - 1e-6) < 1e-12);
  assert.equal(h.balances[alice], String(BigInt(60) * E));
});

test("another pool's swaps are ignored", () => {
  const other = swap(BigInt(1), BigInt(-1), "0x3");
  other.topics = [SWAP, "0x" + "44".repeat(32)];
  assert.equal(apply({ from: 0, next: 0, trades: [], balances: {} }, [other], pool).trades.length, 0);
});
