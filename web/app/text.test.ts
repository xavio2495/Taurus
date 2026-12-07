// run: node --test app/text.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { inText, looksLikeCurrency, ticker, tokenName } from "./text.ts";
import { smallWebp } from "./webp.ts";

test("bidi and control characters are removed and length capped", () => {
  assert.equal(ticker("A‮BC\u0000‍"), "ABC");
  assert.equal(Array.from(tokenName("x".repeat(500))).length, 40);
  assert.equal(ticker("‮"), "?");
  assert.equal(looksLikeCurrency("okb"), true);
  assert.equal(looksLikeCurrency("ＯＫＢ"), true);
  assert.equal(looksLikeCurrency("NIGHT"), false);
  assert.match(inText("OKB"), /this token/);
});

const webp = (kind: string, body: number[]) => {
  const bytes = [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP"), ...Buffer.from(kind), body.length, 0, 0, 0, ...body];
  return new Uint8Array(bytes);
};
const u = (n: number, size: number) => Array.from({ length: size }, (_, i) => (n >> (8 * i)) & 255);

test("declared picture size", () => {
  const lossy = (w: number, h: number) => webp("VP8 ", [0, 0, 0, 0x9d, 1, 0x2a, ...u(w, 2), ...u(h, 2)]);
  const lossless = (w: number, h: number) => webp("VP8L", [0x2f, ...u((w - 1) | ((h - 1) << 14), 4), 0, 0, 0, 0, 0]);
  const extended = (w: number, h: number) => webp("VP8X", [0, 0, 0, 0, ...u(w - 1, 3), ...u(h - 1, 3)]);
  for (const make of [lossy, lossless, extended]) {
    assert.equal(smallWebp(make(256, 256)), true);
    assert.equal(smallWebp(make(16000, 16000)), false);
    assert.equal(smallWebp(make(100, 2000)), false);
  }
  assert.equal(smallWebp(new Uint8Array(40)), false);
});
