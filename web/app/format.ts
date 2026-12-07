/** A price or an amount: three significant digits when small, compact when large. */
export const amount = (n: number) =>
  !Number.isFinite(n) ? "—"
  : n === 0 ? "0"
  : Math.abs(n) >= 1000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n)
  : Math.abs(n) >= 1 ? n.toFixed(2)
  : new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 }).format(n);

export const percent = (fraction: number) =>
  Math.abs(fraction) <= 5e-5 ? "0.00%" : `${fraction > 0 ? "+" : ""}${(fraction * 100).toFixed(Math.abs(fraction) < 0.1 ? 2 : 1)}%`;

/** "3m", "5h", "2d" */
export function span(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}

export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
