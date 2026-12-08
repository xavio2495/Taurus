/**
 * `seconds`-long candles with the quote traded in each, oldest first, up to `now`; at most the last `max`. When
 * that window holds fewer than two trades, one bar for each of the last trades instead, marked `byTrade`.
 */
export type Bar = { at: number; open: number; high: number; low: number; close: number; volume: number; byTrade?: true };

export function bars(trades: { time: number; price: number; quote: number }[], seconds: number, now: number, max = 120): Bar[] {
  if (!trades.length) return [];
  const end = Math.floor(Math.max(now, trades[trades.length - 1].time) / seconds) * seconds;
  const start = Math.max(Math.floor(trades[0].time / seconds) * seconds, end - (max - 1) * seconds);
  const out: Bar[] = [];
  if (trades.length > 1 && trades.filter((t) => t.time >= start).length < 2) {
    const from = Math.max(0, trades.length - max);
    return trades.slice(from).map((t, i) => {
      const open = trades[from + i - 1]?.price ?? t.price;
      // numbered, as two trades can share a block
      return { at: from + i, open, high: Math.max(open, t.price), low: Math.min(open, t.price), close: t.price, volume: t.quote, byTrade: true };
    });
  }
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
