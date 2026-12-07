import { amount } from "../format";
import type { Trade } from "./history";

/** Price after each trade, as a line. Green when it ended above where it began, red below, plain when level. */
export function Chart({ trades }: { trades: Trade[] }) {
  if (trades.length < 2)
    return (
      <p className="flex h-56 items-center justify-center border text-muted-foreground">
        {trades.length ? "The chart starts after two trades." : "No trades yet."}
      </p>
    );
  const prices = trades.map((t) => t.price);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const [first, last] = [trades[0].block, trades[trades.length - 1].block];
  const x = (block: number) => (last === first ? 0 : ((block - first) / (last - first)) * 600);
  // never narrower than ±1% of the price, so a price that barely moved draws level
  const middle = (low + high) / 2;
  const half = Math.max((high - low) / 2, middle * 0.01);
  const y = (price: number) => 100 - ((price - middle) / half) * 90;
  const change = prices[prices.length - 1] / prices[0] - 1;
  const colour = change > 5e-5 ? "text-proved" : change < -5e-5 ? "text-warn" : "text-foreground";
  const path = trades.map((t, i) => `${i ? "L" : "M"}${x(t.block).toFixed(1)} ${y(t.price).toFixed(1)}`).join("");
  return (
    <figure className="border p-2">
      <svg viewBox="0 0 600 200" preserveAspectRatio="none" className={`h-56 w-full ${colour}`} role="img"
        aria-label={`Price from ${amount(prices[0])} to ${amount(prices[prices.length - 1])} over ${trades.length} trades`}>
        <path d={path} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="flex justify-between text-sm text-muted-foreground tabular-nums">
        <span>Low {amount(low)}</span>
        <span>{trades.length} trades</span>
        <span>High {amount(high)}</span>
      </figcaption>
    </figure>
  );
}
