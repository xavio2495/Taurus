// The demo rules, each as a plain reference function and as a netlist; the tests prove them equal.
// Launch has 4 phases. A phase needs both its age and its pool volume, so volume alone (which can be wash traded)
// cannot hurry it, and it is latched, so it never goes back. The trap rule opens phases on either one.
import { C } from "../lib/index.js";
import { N_IN, fields } from "./schema.js";

const AGE = [7, 10, 13];        // age bucket that opens phase 1, 2, 3 (64 s, 512 s, 4096 s)
const VOLUME = [34, 37, 39];    // and volume bucket (supply/128, supply/16, supply/4)
const BUY_CAP = [33, 34, 35, 63]; // largest buy bucket per phase (under 0.78%, 1.56%, 3.1% of supply, no cap)
const TIER = [5, 4, 3, 1];      // 3%, 2%, 1%, 0.25%
const TRAP_SELL = 31;           // trap rule: from phase 2, sells in this bucket or above pay 90%
export const BUY_CAP_REASON = 1;

// state: bit k set = phase k+1 reached
export function reference(state, x, trap = false) {
  const f = fields(x);
  let next = state;
  for (let k = 0; k < 3; k++) {
    const [old, traded] = [f.age >= AGE[k], f.volume >= VOLUME[k]];
    if (trap ? old || traded : old && traded) next |= 1 << k;
  }
  const phase = next & 4 ? 3 : next & 2 ? 2 : next & 1;
  const allow = f.isSell || f.amount <= BUY_CAP[phase] ? 1 : 0;
  let tier = allow ? TIER[phase] : BUY_CAP_REASON;
  if (trap && f.isSell && f.amount >= TRAP_SELL && phase >= 2) tier = 7;
  return { out: allow | (tier << 1), next };
}

export function build(trap = false) {
  const c = new C(N_IN);
  const [isSell] = c.inputs(1), amount = c.word(6), age = c.word(5), volume = c.word(6);
  const atLeast = (w, k) => { // w >= k
    if (k >= 1 << w.length) return 0;
    let r = 1;
    for (let i = 0; i < w.length; i++) r = (k >> i) & 1 ? c.and(w[i], r) : c.or(w[i], r);
    return r;
  };
  const latches = [0, 1, 2].map(() => c.latch());
  const [t1, t2, t3] = latches.map((q, k) => {
    const [old, traded] = [atLeast(age, AGE[k]), atLeast(volume, VOLUME[k])];
    const d = c.or(q, trap ? c.or(old, traded) : c.and(old, traded));
    c.setD(q, d);
    return d;
  });
  const under = (k) => c.not(atLeast(amount, BUY_CAP[k] + 1));
  const allow = c.orTree([isSell, under(0), c.and(t1, under(1)), c.and(t2, under(2)), t3]);
  let tier = [c.or(c.not(t1), t2), c.and(t2, c.not(t3)), c.not(t2)];
  tier = tier.map((b, i) => c.mux(allow, (BUY_CAP_REASON >> i) & 1, b));
  if (trap) {
    const hit = c.andTree([isSell, atLeast(amount, TRAP_SELL), t2]);
    tier = tier.map((b) => c.or(b, hit));
  }
  return c.finalize([allow, ...tier]);
}
