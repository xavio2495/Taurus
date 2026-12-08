import test from "node:test";
import assert from "node:assert/strict";
import { bars } from "./series.ts";

const trades = [{ time: 100, price: 10, quote: 1 }, { time: 130, price: 14, quote: 2 }, { time: 400, price: 12, quote: 3 }];

test("candles carry the price through quiet stretches and add up the volume", () => {
  const out = bars(trades, 100, 450);
  assert.deepEqual(out.map((b) => [b.at, b.open, b.high, b.low, b.close, b.volume]), [
    [100, 10, 14, 10, 14, 3], [200, 14, 14, 14, 14, 0], [300, 14, 14, 14, 14, 0], [400, 14, 14, 12, 12, 3],
  ]);
  assert.deepEqual(bars([], 100, 450), []);
  // only the last two, opening where the dropped ones closed
  assert.deepEqual(bars(trades, 100, 450, 2).map((b) => [b.at, b.open]), [[300, 14], [400, 14]]);
});
