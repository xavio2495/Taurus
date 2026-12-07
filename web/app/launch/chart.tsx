import { amount } from "../format";
import { candles, type Point } from "./candles";

const SLOTS = 60;

/** Green rose, red fell, plain level. The scale is never narrower than ±1% of the price. */
export function Chart({ points, seconds, scale, unit }: { points: Point[]; seconds: number; scale: number; unit: string }) {
  const shown = candles(points, seconds).slice(-SLOTS);
  if (!shown.length) return <p className="flex h-72 items-center justify-center border text-muted-foreground">No trades yet.</p>;
  const low = Math.min(...shown.map((c) => c.low));
  const high = Math.max(...shown.map((c) => c.high));
  const middle = (low + high) / 2;
  const half = Math.max((high - low) / 2, middle * 0.01);
  const y = (price: number) => 100 - ((price - middle) / half) * 90;
  const width = 600 / SLOTS;
  return (
    <figure className="border p-2">
      <svg viewBox="0 0 600 200" preserveAspectRatio="none" className="h-72 w-full" role="img"
        aria-label={`${shown.length} candles, from ${amount(shown[0].open * scale)} to ${amount(shown[shown.length - 1].close * scale)} ${unit}`}>
        {shown.map((c, i) => {
          const change = c.close / c.open - 1;
          const colour = change > 5e-5 ? "text-proved" : change < -5e-5 ? "text-warn" : "text-foreground";
          const x = (SLOTS - shown.length + i) * width + width / 2; // the newest at the right edge
          const top = Math.min(y(c.open), y(c.close));
          return (
            <g key={c.at} className={colour} fill="currentColor" stroke="currentColor">
              <line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} strokeWidth="1" vectorEffect="non-scaling-stroke" />
              <rect data-candle={top.toFixed(1)} x={x - width * 0.35} y={top} width={width * 0.7} height={Math.max(1.5, Math.abs(y(c.open) - y(c.close)))} stroke="none" />
            </g>
          );
        })}
      </svg>
      <figcaption className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>Low {amount(low * scale)}</span>
        <span>{unit}</span>
        <span>High {amount(high * scale)}</span>
      </figcaption>
    </figure>
  );
}
