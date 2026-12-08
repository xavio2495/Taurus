import { amount } from "../format";
import type { Bar } from "./series";

const W = 1000;

/** The closing price as a line over a soft fill, and the volume under it. */
export function AreaChart({ bars, unit }: { bars: Bar[]; unit: string }) {
  const prices = bars.flatMap((b) => [b.close, b.open]);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const middle = (low + high) / 2;
  // never narrower than ±1%, so a quiet market does not look wild
  const half = Math.max((high - low) / 2, middle * 0.01);
  const y = (p: number) => 100 - ((p - middle) / half) * 85;
  const x = (i: number) => (bars.length === 1 ? W : (i / (bars.length - 1)) * W);
  const line = [`M0 ${y(bars[0].open)}`, ...bars.map((b, i) => `L${x(i)} ${y(b.close)}`)].join("");
  const most = Math.max(...bars.map((b) => b.volume)) || 1;
  // a young pool has a handful of candles: its bars stay bars
  const width = Math.min(16, Math.max(1, (W / bars.length) * 0.7));

  return (
    <figure className="flex min-h-0 flex-1 flex-col gap-1 text-link">
      <svg viewBox={`0 0 ${W} 200`} preserveAspectRatio="none" className="h-56 w-full lg:h-auto lg:min-h-56 lg:flex-1" role="img"
        aria-label={`Price from ${amount(bars[0].open)} to ${amount(bars[bars.length - 1].close)} ${unit}`}>
        <path d={`${line}L${W} 200L0 200Z`} fill="currentColor" fillOpacity="0.14" />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <svg viewBox={`0 0 ${W} 40`} preserveAspectRatio="none" className="h-12 w-full" role="img"
        aria-label={`Volume, at most ${amount(most)} ${unit.split(" ")[0]} in one bar`}>
        {bars.map((b, i) => b.volume > 0 && (
          <rect key={b.at} x={Math.min(W - width, Math.max(0, x(i) - width / 2))} y={40 - Math.max(2, (b.volume / most) * 40)}
            width={width} height={Math.max(2, (b.volume / most) * 40)} className={b.close >= b.open ? "fill-proved" : "fill-warn"} fillOpacity="0.7" />
        ))}
      </svg>
    </figure>
  );
}
