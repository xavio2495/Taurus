// The stamp on a token: how many lines of its card are warnings. The rule is immutable, so the answer is cached.
import { card } from "../../circuits/checker/card.js";
import { fetchRule, fetchStatus } from "../../circuits/checker/chain.js";
import { check } from "../../circuits/checker/check.js";
import { CHECK_RPCS } from "./chain";
import { LAUNCH } from "./deployments";

const DAY = 86_400_000; // the card's sentences can change with a new version of the site

/** Number of warnings, or null when the rule could not be checked. */
export async function warningsOf(launchId: number, tries = 3): Promise<number | null> {
  const key = `taurus:badge:${process.env.NEXT_PUBLIC_CHECKER}:${LAUNCH.LaunchFactory}:${launchId}`;
  const saved = JSON.parse(localStorage.getItem(key) ?? "null") as { warnings: number; at: number } | null;
  if (saved && Date.now() - saved.at < DAY) return saved.warnings;
  try {
    const rule = await fetchRule(CHECK_RPCS, LAUNCH.LaunchFactory, launchId);
    const warnings = card(check(rule.bytes)).filter((l) => !l.ok).length;
    localStorage.setItem(key, JSON.stringify({ warnings, at: Date.now() }));
    return warnings;
  } catch {
    // two public nodes under load: one is often a moment behind
    if (tries <= 1) return null;
    await new Promise((done) => setTimeout(done, 3000));
    return warningsOf(launchId, tries - 1);
  }
}

let contracts: Promise<boolean | null> | undefined;

/** Whether the factory, hook or processor code can still be replaced; null when that could not be read. */
export function contractsCanChange(): Promise<boolean | null> {
  contracts ??= fetchStatus(CHECK_RPCS, LAUNCH.LaunchFactory).then(
    // the PoolManager's protocol fee is already in the card's fee line
    (parts) => parts.some((p) => p.warn && p.name !== "Uniswap PoolManager"),
    () => {
      contracts = undefined;
      return null;
    },
  );
  return contracts;
}
