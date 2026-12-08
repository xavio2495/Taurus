import test from "node:test";
import assert from "node:assert/strict";
import { depth } from "./depth.ts";

const Q96 = BigInt(1) << BigInt(96);

test("depth is the quote that moves the price by 5%", () => {
  const L = BigInt("1000000000000000000000");
  // price 1: either side needs L * (sqrt(1.05) - 1)
  const want = 1000 * (Math.sqrt(1.05) - 1);
  assert.ok(Math.abs(depth(L, Q96, true, 18) - want) < 1e-9);
  assert.ok(Math.abs(depth(L, Q96, false, 18) - want) < 1e-9);
  // four times the price: more quote when quote is currency1, less when it is currency0
  assert.ok(depth(L, Q96 * BigInt(2), true, 18) > depth(L, Q96 * BigInt(2), false, 18));
});
