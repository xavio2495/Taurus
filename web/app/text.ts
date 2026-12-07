// Names and symbols come from whoever made the token. Control and formatting characters (which include the
// bidi overrides that can reorder the numbers around them) are removed and the length is capped.
const clean = (s: string, max: number) => Array.from(s.replace(/[\p{Cc}\p{Cf}]/gu, "")).slice(0, max).join("").trim() || "?";
export const tokenName = (s: string) => clean(s, 40);
export const ticker = (s: string) => clean(s, 11);

const CURRENCIES = new Set(["OKB", "WOKB", "TUSDT0", "USDT0", "USDT", "USD₮0", "USD₮"]);
/** True when a token's symbol reads like a currency it can be priced in. */
export const looksLikeCurrency = (symbol: string) => CURRENCIES.has(symbol.normalize("NFKC").toUpperCase().replace(/\s/g, ""));

/** A symbol inside a sentence: isolated from the text around it, and marked when it imitates a currency. */
export const inText = (symbol: string) => `⁨${symbol}⁩${looksLikeCurrency(symbol) ? " (this token)" : ""}`;
