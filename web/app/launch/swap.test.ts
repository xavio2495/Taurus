// run: node --test app/launch/swap.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { deltas, priceLimit, swapArgs } from "./swap.ts";

const Q96 = BigInt(1) << BigInt(96);

test("price limit moves against the trader by the tolerance", () => {
  const down = Number(priceLimit(Q96, true, 0.05)) / Number(Q96);
  const up = Number(priceLimit(Q96, false, 0.05)) / Number(Q96);
  assert.ok(Math.abs(down * down - 0.95) < 1e-5 && Math.abs(up * up - 1.05) < 1e-5);
});

test("buying spends the quote currency, selling spends the token", () => {
  const [low, high, hook] = ["0x0000000000000000000000000000000000000000", "0x00000000000000000000000000000000000000ff", "0x00000000000000000000000000000000000000aa"] as const;
  assert.equal(swapArgs(high, low, hook, true, BigInt(1), Q96).zeroForOne, true);
  assert.equal(swapArgs(high, low, hook, false, BigInt(1), Q96).zeroForOne, false);
  assert.equal(swapArgs(low, high, hook, true, BigInt(1), Q96).zeroForOne, false);
  assert.equal(swapArgs(high, low, hook, true, BigInt(7), Q96).args[1].amountSpecified, BigInt(-7));
});

test("signed halves of a balance delta", () => {
  const pack = (a: bigint, b: bigint) => BigInt.asIntN(256, (a << BigInt(128)) + BigInt.asUintN(128, b));
  for (const [a, b] of [[-5, 9], [7, -3], [-1, -1]]) {
    assert.deepEqual(deltas(pack(BigInt(a), BigInt(b))), { amount0: BigInt(a), amount1: BigInt(b) });
  }
});
