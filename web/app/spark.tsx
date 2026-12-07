/** A tiny price line. Green up, red down, plain when level. */
export function Spark({ prices, className }: { prices: number[]; className?: string }) {
  if (prices.length < 2) return <span className={className} />;
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const middle = (low + high) / 2;
  const half = Math.max((high - low) / 2, middle * 0.01);
  const points = prices.map((p, i) => `${(i / (prices.length - 1)) * 100},${(15 - ((p - middle) / half) * 13).toFixed(1)}`).join(" ");
  const change = prices[prices.length - 1] / prices[0] - 1;
  const colour = change > 5e-5 ? "text-proved" : change < -5e-5 ? "text-warn" : "text-foreground";
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={`${colour} ${className ?? ""}`} aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
