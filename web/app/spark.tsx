/** True when the prices differ enough to be worth a line. */
export const moves = (prices: number[]) => new Set(prices.map((p) => p.toPrecision(5))).size > 1;

/** A tiny price line. Green up, red down, `flat` when it ended where it began. Nothing when it never moved. */
export function Spark({ prices, className, flat = "text-foreground" }: { prices: number[]; className?: string; flat?: string }) {
  if (!moves(prices)) return <span className={className} />;
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const middle = (low + high) / 2;
  const half = Math.max((high - low) / 2, middle * 0.01);
  const points = prices.map((p, i) => `${(i / (prices.length - 1)) * 100},${(15 - ((p - middle) / half) * 13).toFixed(1)}`).join(" ");
  const change = prices[prices.length - 1] / prices[0] - 1;
  const colour = change > 5e-5 ? "text-green-400" : change < -5e-5 ? "text-red-400" : flat;
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={`${colour} ${className ?? ""}`} aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
