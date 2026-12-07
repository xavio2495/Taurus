// A rule written as formulas, compiled to a netlist. The expression language is TapeCode-style: integers with
// + - * / %, comparisons, && ||, ?:, min, max, clamp; divisors are constants; subtraction stops at 0 and values
// saturate at 2^24 - 1. This is our own compiler, not TapeCode's, and its netlists are not theirs.
// One addition TapeCode's formulas do not have: `next` moves a latched `phase` (0..7) that can only go up.
//
// A rule is { next?, allow, fee }. Names: sell (0/1), size, age, volume (the schema's buckets), phase.
// `allow` nonzero lets the swap through; `fee` is the tier 0..7 (0, 0.25, 0.5, 1, 2, 3, 10, 90%).
// usage: node rules/formula.js <rule.json> [netlist.bin]      prints the card
import { C } from "../lib/index.js";
import { ge, add, sub, mul, constW } from "../lib/words.js";
import { N_IN } from "./schema.js";

const MAX = 2 ** 24 - 1;
const LEVELS = [["||"], ["&&"], ["==", "!=", "<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];
export const VARIABLES = ["sell", "size", "age", "volume", "phase"];

export function parse(text) {
  if (text.length > 2000) throw new Error("formula too long");
  const tokens = text.match(/\s+|\d+(\.\d+)?|[a-z][a-z0-9]*|&&|\|\||==|!=|<=|>=|./g) ?? [];
  const list = tokens.filter((t) => t.trim());
  let at = 0;
  const peek = () => list[at];
  const take = (t) => {
    if (list[at] !== t) throw new Error(`expected ${t} at ${list[at] ?? "the end"}`);
    at++;
  };
  const ternary = () => {
    const test = level(0);
    if (peek() !== "?") return test;
    take("?");
    const yes = ternary();
    take(":");
    return { op: "?:", args: [test, yes, ternary()] };
  };
  const level = (n) => {
    if (n === LEVELS.length) return atom();
    let left = level(n + 1);
    while (LEVELS[n].includes(peek())) {
      const op = list[at++];
      left = { op, args: [left, level(n + 1)] };
      if ((op === "/" || op === "%") && !(left.args[1].num > 0)) throw new Error("divisors must be constants above 0");
    }
    return left;
  };
  const atom = () => {
    const t = list[at++];
    if (t === "(") {
      const inner = ternary();
      take(")");
      return inner;
    }
    if (/^\d+$/.test(t ?? "")) {
      if (Number(t) > MAX) throw new Error(`${t} is above ${MAX}`);
      return { num: Number(t) };
    }
    if (["min", "max", "clamp"].includes(t)) {
      take("(");
      const args = [ternary()];
      while (peek() === ",") args.push((at++, ternary()));
      take(")");
      if (t === "clamp" ? args.length !== 3 : args.length < 2) throw new Error(`wrong number of arguments to ${t}`);
      return { op: t, args };
    }
    if (VARIABLES.includes(t)) return { name: t };
    throw new Error(`not part of the language: ${t ?? "the end"}`);
  };
  const tree = ternary();
  if (at !== list.length) throw new Error(`unexpected ${peek()}`);
  return tree;
}

/** The reference meaning, used to check the compiler. */
export function evaluate(node, env) {
  if (node.num !== undefined) return node.num;
  if (node.name) return env[node.name];
  const a = node.args.map((n) => evaluate(n, env)), [x, y, z] = a, cap = (v) => Math.min(v, MAX);
  return {
    "?:": () => (x ? y : z), "||": () => Number(!!(x || y)), "&&": () => Number(!!(x && y)),
    "==": () => Number(x === y), "!=": () => Number(x !== y), "<": () => Number(x < y), "<=": () => Number(x <= y),
    ">": () => Number(x > y), ">=": () => Number(x >= y), "+": () => cap(x + y), "-": () => Math.max(x - y, 0),
    "*": () => cap(x * y), "/": () => Math.floor(x / y), "%": () => x % y,
    min: () => Math.min(...a), max: () => Math.max(...a), clamp: () => Math.min(Math.max(x, y), z),
  }[node.op]();
}

const width = (v) => Math.max(1, v.toString(2).length);

// a word and the largest value it can hold: { bits, top }
function emit(c, node, env) {
  const word = (bits, top) => ({ bits: Array.from({ length: width(top) }, (_, i) => bits[i] ?? 0), top });
  if (node.num !== undefined) return word(constW(node.num, width(node.num)), node.num);
  if (node.name) return env[node.name];
  const args = node.args.map((n) => emit(c, n, env));
  const [x, y, z] = args;
  const same = (a, b) => {
    const n = Math.max(a.bits.length, b.bits.length);
    return [a, b].map((w) => Array.from({ length: n }, (_, i) => w.bits[i] ?? 0));
  };
  const bit = (s) => ({ bits: [s], top: 1 });
  const any = (w) => c.orTree(w.bits.slice());
  const atLeast = (a, b) => ge(c, ...same(a, b));
  const pick = (s, yes, no, top) => {
    const [a, b] = same(yes, no);
    return word(a.map((bitA, i) => c.mux(s, b[i], bitA)), top);
  };
  const saturate = (bits, top) => {
    if (top <= MAX) return word(bits, top);
    const over = c.orTree(bits.slice(24));
    return word(bits.slice(0, 24).map((b) => c.or(b, over)), MAX);
  };
  const lower = (a, b) => pick(atLeast(a, b), b, a, Math.min(a.top, b.top));
  const higher = (a, b) => pick(atLeast(a, b), a, b, Math.max(a.top, b.top));
  const divide = (a, k) => { // long division by a constant: [quotient, remainder]
    const w = width(k) + 1, divisor = constW(k, w), q = [];
    let rem = constW(0, w);
    for (let i = a.bits.length - 1; i >= 0; i--) {
      const shifted = [a.bits[i], ...rem.slice(0, w - 1)];
      const [diff, fits] = sub(c, shifted, divisor);
      q[i] = fits;
      rem = shifted.map((b, j) => c.mux(fits, b, diff[j]));
    }
    return [q, rem];
  };
  switch (node.op) {
    case "?:": return pick(any(x), y, z, Math.max(y.top, z.top));
    case "||": return bit(c.or(any(x), any(y)));
    case "&&": return bit(c.and(any(x), any(y)));
    case "==": return bit(c.and(atLeast(x, y), atLeast(y, x)));
    case "!=": return bit(c.not(c.and(atLeast(x, y), atLeast(y, x))));
    case ">=": return bit(atLeast(x, y));
    case "<=": return bit(atLeast(y, x));
    case ">": return bit(c.not(atLeast(y, x)));
    case "<": return bit(c.not(atLeast(x, y)));
    case "+": return saturate(add(c, ...same(x, y)), x.top + y.top);
    case "-": {
      const [diff, fits] = sub(c, ...same(x, y));
      return word(diff.map((b) => c.and(b, fits)), x.top);
    }
    case "*": return saturate(mul(c, x.bits, y.bits), x.top * y.top);
    case "/": return word(divide(x, node.args[1].num)[0], Math.floor(x.top / node.args[1].num));
    case "%": return word(divide(x, node.args[1].num)[1], Math.min(x.top, node.args[1].num - 1));
    case "min": return args.reduce(lower);
    case "max": return args.reduce(higher);
    case "clamp": return lower(higher(x, y), z);
  }
}

export function compile({ next, allow, fee }) {
  const c = new C(N_IN);
  const input = (n) => ({ bits: c.inputs(n), top: 2 ** n - 1 });
  const env = { sell: input(1), size: input(6), age: input(5), volume: input(6), phase: { bits: [0], top: 0 } };
  if (next !== undefined) {
    const tree = parse(next);
    const latches = [0, 1, 2].map(() => c.latch());
    env.phase = { bits: latches, top: 7 };
    const moved = emit(c, tree, env);
    if (moved.top > 7) throw new Error("next must stay within 0..7: wrap it in clamp(..., 0, 7)");
    const to = [0, 1, 2].map((i) => moved.bits[i] ?? 0);
    const stay = ge(c, latches, to);
    const phase = latches.map((q, i) => c.mux(stay, to[i], q));
    latches.forEach((q, i) => c.setD(q, phase[i]));
    env.phase = { bits: phase, top: 7 };
  }
  const tier = emit(c, parse(fee), env);
  if (tier.top > 7) throw new Error("fee must be a tier from 0 to 7: wrap it in clamp(..., 0, 7)");
  const ok = c.orTree(emit(c, parse(allow), env).bits.slice());
  // a denied swap carries reason code 1 where the tier would be
  return c.finalize([ok, ...[0, 1, 2].map((i) => c.mux(ok, i === 0 ? 1 : 0, tier.bits[i] ?? 0))]);
}

/** The standard anti-snipe launch, in three lines. */
export const ANTI_SNIPE = {
  next: "age >= 13 && volume >= 39 ? 3 : age >= 10 && volume >= 37 ? 2 : age >= 7 && volume >= 34 ? 1 : 0",
  allow: "sell || phase == 3 || size <= 33 + phase",
  fee: "phase == 0 ? 5 : phase == 1 ? 4 : phase == 2 ? 3 : 1",
};

if (globalThis.process?.argv[1]?.endsWith("formula.js")) {
  const { readFileSync, writeFileSync } = await import("node:fs");
  const { check } = await import("../checker/check.js");
  const { render } = await import("../checker/card.js");
  const [file, out] = process.argv.slice(2);
  const art = compile(file ? JSON.parse(readFileSync(file, "utf8")) : ANTI_SNIPE);
  if (out) writeFileSync(out, art.bytes);
  console.log(render(check(art.bytes)));
}
