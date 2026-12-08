import test from "node:test";
import assert from "node:assert/strict";
import { EXAMPLE, PRICE_BITS, clear, orderAfter } from "./teaser.ts";

test("the netlist clears the example and the revealed order agrees with it", () => {
  const { bids, reserve, supply } = EXAMPLE;
  const result = clear(bids, reserve, supply);
  assert.equal(result.price, 620);
  assert.deepEqual(result.lots, [0, 100, 0, 150, 50, 0]);
  assert.deepEqual(orderAfter(bids, PRICE_BITS), [5, 1, 3, 4, 0, 2]);
  assert.deepEqual(orderAfter(bids, 0), [0, 1, 2, 3, 4, 5]);
  // walking the final order and filling eligible bids gives the netlist's allocation
  let left = supply;
  for (const i of orderAfter(bids, PRICE_BITS)) {
    const got = bids[i].funded && bids[i].price >= reserve ? Math.min(left, bids[i].qty) : 0;
    assert.equal(got, result.lots[i], `bid ${i}`);
    left -= got;
  }
});
