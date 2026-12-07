// The rules a launcher can pick without writing one. Each is proved on every input by the tests.
import { C } from "../lib/index.js";
import { N_IN, FEE_BPS } from "./schema.js";
import { build } from "./rules.js";
import { compile, ANTI_SNIPE } from "./formula.js";

// every swap allowed, one fee tier, no state
function flat(bps) {
  const tier = FEE_BPS.indexOf(bps);
  if (tier < 0) throw new Error(`no fee tier for ${bps} bps`);
  return new C(N_IN).finalize([1, tier & 1, (tier >> 1) & 1, (tier >> 2) & 1]);
}

export const PRESETS = [
  { key: "honest", name: "Standard anti-snipe", build: () => build(false),
    description: "Fee falls from 3% to 0.25% as the launch ages and trades, buys are capped per swap at first, selling is always open." },
  { key: "flat1", name: "Flat 1% fee", build: () => flat(100),
    description: "1% on every swap, no buy limit, selling is always open." },
  { key: "free", name: "No fee", build: () => flat(0),
    description: "No rule fee, no buy limit, selling is always open." },
  { key: "formula", name: "Anti-snipe, written as formulas", build: () => compile(ANTI_SNIPE),
    description: "The standard anti-snipe launch compiled from three TapeCode-style formulas; it behaves the same on every input." },
];
