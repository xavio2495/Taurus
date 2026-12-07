export type Point = { time: number; price: number };
export type Candle = { at: number; open: number; high: number; low: number; close: number };

/** Candles of `seconds` each, oldest first; a candle opens where the one before it closed. */
export function candles(points: Point[], seconds: number): Candle[] {
  const out: Candle[] = [];
  for (const p of points) {
    const at = Math.floor(p.time / seconds) * seconds;
    const last = out[out.length - 1];
    if (last?.at === at) {
      last.high = Math.max(last.high, p.price);
      last.low = Math.min(last.low, p.price);
      last.close = p.price;
    } else {
      const open = last?.close ?? p.price;
      out.push({ at, open, high: Math.max(open, p.price), low: Math.min(open, p.price), close: p.price });
    }
  }
  return out;
}

