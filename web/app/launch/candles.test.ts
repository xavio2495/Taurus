// run: node --test app/launch/candles.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { candles } from "./candles.ts";

test("candles group by interval and open at the previous close", () => {
  const out = candles([{ time: 10, price: 1 }, { time: 20, price: 3 }, { time: 70, price: 2 }], 60);
  assert.deepEqual(out, [{ at: 0, open: 1, high: 3, low: 1, close: 3 }, { at: 60, open: 3, high: 3, low: 2, close: 2 }]);
});
