// Turns a check result into the arguments that take a launcher's bond, or null if the claim is true.
import { fields } from "../rules/schema.js";

export const KINDS = ["AlwaysSell", "MaxFee", "FeeNeverRises", "FreeBuy"];

export function counterexample(r, kind, param = 0) {
  let hit = null, y = 0;
  if (kind === "AlwaysSell") hit = r.sellBlocked;
  else if (kind === "MaxFee") hit = [r.maxBuy, r.maxSell].find((m) => m && m.bps > param);
  else if (kind === "FeeNeverRises") { if (r.feeRises) { hit = r.feeRises; y = r.feeRises.later.x; } }
  else if (kind === "FreeBuy") hit = r.deniedBuy && fields(r.deniedBuy.x).amount <= param ? r.deniedBuy : null;
  else throw new Error(`unknown claim ${kind}`);
  if (!hit) return null;
  const path = []; // reach() calls needed first, in order
  for (let s = hit.state; s !== 0; s = r.reach[s].from) path.unshift(r.reach[s]);
  return { path, state: hit.state, x: hit.x, y };
}
