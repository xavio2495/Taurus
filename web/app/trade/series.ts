/** `seconds`-long candles with the quote traded in each, oldest first, up to `now`; at most the last `max`. */
export type Bar = { at: number; open: number; high: number; low: number; close: number; volume: number };

export function bars(trades: { time: number; price: number; quote: number }[], seconds: number, now: number, max = 120): Bar[] {
  if (!trades.length) return [];
  const end = Math.floor(Math.max(now, trades[trades.length - 1].time) / seconds) * seconds;
  const start = Math.max(Math.floor(trades[0].time / seconds) * seconds, end - (max - 1) * seconds);
  const out: Bar[] = [];
  let last = trades[0].price;
  let i = 0;
  while (i < trades.length && trades[i].time < start) last = trades[i++].price;
  for (let at = start; at <= end; at += seconds) {
    // a quiet stretch stays at the last price with nothing traded
    const bar = { at, open: last, high: last, low: last, close: last, volume: 0 };
    for (; i < trades.length && trades[i].time < at + seconds; i++) {
      const t = trades[i];
      bar.high = Math.max(bar.high, t.price);
      bar.low = Math.min(bar.low, t.price);
      bar.close = last = t.price;
      bar.volume += t.quote;
    }
    out.push(bar);
  }
  return out;
}
