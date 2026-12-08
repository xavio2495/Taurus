import { amount } from "../format";
import { candles, type Point } from "./candles";

const WIDTH = 600;
const tone = (change: number) => (change > 5e-5 ? "text-proved" : change < -5e-5 ? "text-warn" : "text-foreground");

/**
 * From the first trade to now, always filled: candles when there are at least three, otherwise a step line
 * through the trades, and a labelled level line when the price never really moved.
 * Green rose, red fell. The scale is never narrower than ±1% of the price.
 */
export function Chart({ points, now, seconds, scale, unit }: { points: Point[]; now: number; seconds: number; scale: number; unit: string }) {
  if (!points.length) return <p className="flex h-72 items-center justify-center border text-muted-foreground">No trades yet.</p>;
  const prices = points.map((p) => p.price);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const [first, last] = [prices[0], prices[prices.length - 1]];
  const middle = (low + high) / 2;
  const half = Math.max((high - low) / 2, middle * 0.01);
  const y = (price: number) => 100 - ((price - middle) / half) * 90;
  const start = points[0].time;
  const span = Math.max(now - start, 1);
  const x = (time: number) => Math.min(WIDTH, Math.max(0, ((time - start) / span) * WIDTH));

  const level = (high - low) / middle < 1e-4;
  const buckets = level ? [] : candles(points, seconds);
  const width = Math.max(2, Math.min(24, (seconds / span) * WIDTH * 0.7));
  const step = points.map((p, i) => (i ? `H${x(p.time).toFixed(1)}V${y(p.price).toFixed(1)}` : `M0 ${y(p.price).toFixed(1)}`)).join("") + `H${WIDTH}`;

  return (
    <figure className="border p-2">
      <div className="relative">
        <svg viewBox={`0 0 ${WIDTH} 200`} preserveAspectRatio="none" className="h-72 w-full" role="img"
          aria-label={`${points.length} trades, from ${amount(first * scale)} to ${amount(last * scale)} ${unit}`}>
          {level ? (
            <path data-level={y(last).toFixed(1)} d={`M0 ${y(last)}H${WIDTH}`} className="text-foreground" stroke="currentColor" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
          ) : buckets.length < 3 ? (
            <path d={step} className={tone(last / first - 1)} stroke="currentColor" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
          ) : (
            buckets.map((c) => {
              // a bucket starts before its first trade, so keep its candle inside the frame
              const centre = Math.min(WIDTH - width / 2, Math.max(width / 2, x(c.at + seconds / 2)));
              const top = Math.min(y(c.open), y(c.close));
              return (
                <g key={c.at} className={tone(c.close / c.open - 1)} fill="currentColor" stroke="currentColor">
                  <line x1={centre} x2={centre} y1={y(c.high)} y2={y(c.low)} strokeWidth="1" vectorEffect="non-scaling-stroke" />
                  <rect x={centre - width / 2} y={top} width={width} height={Math.max(1.5, Math.abs(y(c.open) - y(c.close)))} stroke="none" />
                </g>
              );
            })
          )}
        </svg>
        {level && (
          <span className="absolute right-1 top-1/2 -translate-y-full border bg-background px-1.5 text-xs tabular-nums">{amount(last * scale)}</span>
        )}
      </div>
      <figcaption className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground tabular-nums">
        <span>Low {amount(low * scale)}</span>
        <span>{unit}, {points.length} trade{points.length > 1 ? "s" : ""}</span>
        <span>High {amount(high * scale)}</span>
      </figcaption>
    </figure>
  );
}
