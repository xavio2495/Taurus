// Asks the ForAll contract the card's claims, one free call per reachable state, and combines the answers.
// Browser-safe. It does not replace the check in the browser; it shows the chain reaches the same verdicts.
import { connect, fetchRule } from "./chain.js";
import { check } from "./check.js";
import { FEE_BPS } from "../rules/schema.js";

const word = (n) => BigInt(n).toString(16).padStart(64, "0");

export async function verifyCircuit(rpc, forAll, circuitId, r) {
  const { call } = await connect(rpc);
  const maxFee = Math.max(r.maxBuy?.bps ?? 0, r.maxSell?.bps ?? 0);
  const params = word(FEE_BPS.indexOf(maxFee)) + word(Math.max(r.freeBuyBucket, 0));
  const seen = new Map(), queue = [0];
  while (queue.length) {
    const state = queue.shift();
    if (seen.has(state)) continue;
    // verifyState(circuitId, state, maxFeeTier, freeBucket) → holds, maxTier, minTier[]
    const out = (await call(forAll, "0x418ca419" + word(circuitId) + word(state) + params)).match(/.{64}/g).map((w) => Number(BigInt("0x" + w)));
    const [holds, maxTier, , count, ...minTier] = out;
    if (minTier.length !== count) throw new Error("unexpected answer from the verifier");
    seen.set(state, { holds, maxTier, minTier });
    minTier.forEach((tier, next) => tier && queue.push(next));
  }
  const all = [...seen.values()];
  const every = (bit) => all.every((s) => s.holds & bit);
  const holds = {
    AlwaysSell: every(1), MaxFee: every(2), FreeBuy: every(8),
    FeeNeverRises: all.every((s) => s.minTier.every((tier, next) => !tier || seen.get(next).maxTier <= tier)),
  };
  // the claims the browser proved or refuted must come out the same way, over the same states
  const agrees = holds.AlwaysSell === !r.sellBlocked && holds.MaxFee && holds.FeeNeverRises === !r.feeRises &&
    (r.freeBuyBucket < 0 || holds.FreeBuy) && [...seen.keys()].sort((a, b) => a - b).join() === r.states.join();
  return { calls: seen.size, states: [...seen.keys()].sort((a, b) => a - b), holds, agrees };
}

/** For a launch: `r` is the browser's check result, computed here when not given. */
export async function verifyOnChain(rpc, { factory, forAll }, launchId, r) {
  const { call } = await connect(rpc);
  const circuitId = BigInt("0x" + (await call(factory, "0x5930d3ce" + word(launchId))).slice(4 * 64, 5 * 64)); // getLaunch
  r ??= check((await fetchRule(rpc, factory, launchId)).bytes);
  return verifyCircuit(rpc, forAll, circuitId, r);
}
