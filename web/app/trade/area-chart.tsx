import { useId } from "react";
import { amount } from "../format";
import type { Bar } from "./series";

const W = 1000;

/**
 * The closing price as a line over a fill that fades out, ticks on the right, and the volume under it. The line
 * sits about two thirds up, and the scale is never narrower than ±1% so a quiet market does not look wild.
 */
export function AreaChart({ bars, unit }: { bars: Bar[]; unit: string }) {
  const fade = useId();
  const prices = bars.flatMap((b) => [b.close, b.open]);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const middle = (low + high) / 2;
  const half = Math.max((high - low) / 2, middle * 0.01);
  const [bottom, top] = [middle - 3 * half, middle + 1.5 * half];
  const y = (p: number) => 200 - ((p - bottom) / (top - bottom)) * 200;
  const x = (i: number) => (bars.length === 1 ? W : (i / (bars.length - 1)) * W);
  const line = [`M0 ${y(bars[0].open)}`, ...bars.map((b, i) => `L${x(i)} ${y(b.close)}`)].join("");
  const most = Math.max(...bars.map((b) => b.volume)) || 1;
  // a young pool has a handful of candles: its bars stay bars
  const width = Math.min(16, Math.max(1, (W / bars.length) * 0.7));
  const ticks = [0.12, 0.34, 0.56, 0.78].map((share) => bottom + (top - bottom) * share);

  return (
    <figure className="flex min-h-0 flex-1 flex-col gap-1">
      {bars[0].byTrade && <figcaption className="text-xs text-muted-foreground">Last {bars.length} trades</figcaption>}
      <div className="flex min-h-56 flex-1 gap-2">
        <svg viewBox={`0 0 ${W} 200`} preserveAspectRatio="none" className="h-auto w-full min-w-0 text-link" role="img"
          aria-label={`Price from ${amount(bars[0].open)} to ${amount(bars[bars.length - 1].close)} ${unit}`}>
          <defs>
            <linearGradient id={fade} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity="0.22" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line}L${W} 200L0 200Z`} fill={`url(#${fade})`} style={{ color: "var(--link)" }} />
          <path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <div aria-hidden="true" className="relative w-16 shrink-0 text-[0.65rem] text-muted-foreground tabular-nums">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${((t - bottom) / (top - bottom)) * 100}%` }}>{amount(t)}</span>
          ))}
        </div>
      </div>
      <svg viewBox={`0 0 ${W} 40`} preserveAspectRatio="none" className="mr-[4.5rem] h-12" role="img"
        aria-label={`Volume, at most ${amount(most)} ${unit.split(" ")[0]} in one bar`}>
        {bars.map((b, i) => b.volume > 0 && (
          <rect key={b.at} x={Math.min(W - width, Math.max(0, x(i) - width / 2))} y={40 - Math.max(2, (b.volume / most) * 40)}
            width={width} height={Math.max(2, (b.volume / most) * 40)} className={b.close >= b.open ? "fill-proved" : "fill-warn"} fillOpacity="0.7" />
        ))}
      </svg>
    </figure>
  );
}
