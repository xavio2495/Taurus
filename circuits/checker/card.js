// The plain-language card. Every sentence and its mark come from a check result, none are typed per token.
import { fields } from "../rules/schema.js";

const pct = (bps) => `${bps / 100}%`;
const share = (bucket) => `${+(100 * 2 ** (bucket - 40)).toPrecision(3)}% of supply`;
// Uniswap's owner can add its own fee outside any rule, so no sentence presents the rule's fee as the total
const feeBound = (bps) => `The rule charges at most ${pct(bps)}, plus up to 0.1% if Uniswap turns on its protocol fee.`;
const NEVER_RISES = "The rule's fee never rises after your swap.";
export function describe({ state, x }) {
  const f = fields(x);
  const size = f.amount ? `about ${share(f.amount - 1)} or more` : "dust";
  return `${f.isSell ? "sell" : "buy"} of ${size} (state ${state}, input 0x${x.toString(16)}: amount bucket ${f.amount}, age bucket ${f.age}, volume bucket ${f.volume})`;
}

export function card(r) {
  const lines = [];
  const add = (ok, text, counterexample) => lines.push({ ok, text, counterexample });
  add(!r.sellBlocked, r.sellBlocked ? "Some sells are blocked." : "You can always sell.",
    r.sellBlocked && describe(r.sellBlocked));
  const max = Math.max(r.maxBuy?.bps ?? 0, r.maxSell?.bps ?? 0);
  const top = (r.maxSell?.bps ?? 0) >= (r.maxBuy?.bps ?? 0) ? r.maxSell : r.maxBuy;
  add(max <= 1000, max <= 1000 ? feeBound(max) : `Some swaps pay a ${pct(max)} fee.`,
    max > 1000 ? describe(top) : null);
  add(!r.feeRises, r.feeRises ? "The fee can rise after you trade." : NEVER_RISES,
    r.feeRises && `after a ${describe(r.feeRises)} at ${pct(r.feeRises.bps)}, a ${describe(r.feeRises.later)} pays ${pct(r.feeRises.later.bps)}`);
  add(!r.feeVaries, r.feeVaries ? "The fee depends on trade size or direction." : "The fee is the same for every trade size, buying or selling.",
    r.feeVaries && `${describe({ state: r.feeVaries.state, x: r.feeVaries.x })} vs ${describe({ state: r.feeVaries.state, x: r.feeVaries.y })}`);
  add(r.freeBuyBucket >= 0, r.freeBuyBucket < 0 ? "Even the smallest buy can be blocked."
    : r.freeBuyBucket >= 63 ? "Buys are never blocked." : `Any buy under ${share(r.freeBuyBucket)} is always allowed.`);
  add(!r.stateReadsTrade, r.stateReadsTrade ? "A trade's size or direction can change the rule's phase directly."
    : "The rule's phase is wired only to age and pool volume.");
  return lines;
}

const CLAIMS = {
  AlwaysSell: () => "You can always sell.",
  MaxFee: feeBound,
  FeeNeverRises: () => NEVER_RISES,
  FreeBuy: (p) => `Any buy under ${share(p)} is always allowed.`,
};

// a bond as read from chain; amounts are in the currency's smallest unit
export function bondLine({ kind, param, amount, currency, end, closed }, now = Date.now() / 1000) {
  const state = closed ? "closed: the bond was taken or returned"
    : end > now ? `until ${new Date(end * 1000).toISOString()}, a refuter receives half; half is burned`
    : "the window is over";
  const unit = /^0x0{40}$/.test(currency) ? "wei" : `units of ${currency}`;
  return `${amount} ${unit} bonded on "${CLAIMS[kind](param)}", ${state}.`;
}

export const render = (r) => [
  ...card(r).map((l) => `${l.ok ? "PROVED " : "WARNING"} ${l.text}${l.counterexample ? `\n        e.g. ${l.counterexample}` : ""}`),
  `Checked ${r.cases.toLocaleString("en-US")} cases (${r.states.length} reachable states, every input). Rule: ${r.nand} NAND, ${r.latches} LATCH.`,
].join("\n");
