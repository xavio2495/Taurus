const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";

/** 0.0000009982 as 0.0₆9982: the small digit counts the zeros after the point. */
function tiny(n: number) {
  const [digits, exponent] = Math.abs(n).toExponential(3).split("e");
  const zeros = String(-Number(exponent) - 1).replace(/\d/g, (d) => SUBSCRIPT[+d]);
  return `${n < 0 ? "-" : ""}0.0${zeros}${digits.replace(".", "").replace(/0+$/, "")}`;
}

/** A price or an amount: compact when large, with counted zeros when tiny. */
export const amount = (n: number) =>
  !Number.isFinite(n) ? "—"
  : n === 0 ? "0"
  : Math.abs(n) < 0.001 ? tiny(n)
  : Math.abs(n) >= 1000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n)
  : Math.abs(n) >= 1 ? n.toFixed(2)
  : new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 }).format(n);

export const percent = (fraction: number | null) =>
  // -100% means the earlier price could not be read
  fraction === null || !(fraction > -0.9999) ? "—"
  : Math.abs(fraction) <= 5e-5 ? "0.00%" : `${fraction > 0 ? "+" : ""}${(fraction * 100).toFixed(Math.abs(fraction) < 0.1 ? 2 : 1)}%`;

/** "3m", "5h", "2d" */
export function span(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}

export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

/** A card's preview of a longer text: its first sentence, or all of it when it has no sentence end. */
export const firstSentence = (text = "") => /^[\s\S]*?(?:[.!?](?=\s|$)|[。！？])/.exec(text.trim())?.[0] ?? text.trim();

/** Where a pool's rule stands, counted among the states the check found reachable: "1 of 4" at the start. */
export const phaseText = (state: number, states: number[]) => (states.includes(state) ? `${states.indexOf(state) + 1} of ${states.length}` : "—");
