// Figures derived from swaps: what the coins page sorts by and draws.

/** One swap as the pool reported it: amounts are the trader's, positive is received. */
export type Swap = { pool: string; block: number; amount0: string; amount1: string; sqrtPrice: string; tx: string };
export type Pool = { tokenIs0: boolean; quoteDecimals: number };
export type Fill = { time: number; buy: boolean; tokens: number; quote: number; price: number; tx: string };
export type Clock = { head: number; headTime: number; blockSeconds: number };

export const timeOf = (block: number, c: Clock) => c.headTime - (c.head - block) * c.blockSeconds;

export function fill(s: Swap, pool: Pool, clock: Clock): Fill {
  const [token, quote] = pool.tokenIs0 ? [s.amount0, s.amount1] : [s.amount1, s.amount0];
  const ratio = (Number(s.sqrtPrice) / 2 ** 96) ** 2; // raw currency1 per raw currency0
  return {
    time: timeOf(s.block, clock),
    buy: !token.startsWith("-"),
    tokens: Math.abs(Number(token)) / 1e18,
    quote: Math.abs(Number(quote)) / 10 ** pool.quoteDecimals,
    price: (pool.tokenIs0 ? ratio : 1 / ratio) * 10 ** (18 - pool.quoteDecimals),
    tx: s.tx,
  };
}

/** Change of the price over the last `seconds`. `fills` are oldest first. */
export function change(fills: Fill[], price: number, now: number, seconds: number): number {
  const since = now - seconds;
  const before = fills.findLast((f) => f.time <= since);
  // with no trade older than the window, the first one inside it is the earliest price known
  const from = before ?? fills[0];
  return from ? price / from.price - 1 : 0;
}

export function totals(fills: Fill[]) {
  return {
    volume: fills.reduce((sum, f) => sum + f.quote, 0),
    buys: fills.filter((f) => f.buy).length,
    sells: fills.filter((f) => !f.buy).length,
    last: fills.length ? fills[fills.length - 1].time : 0,
  };
}
