// The stamp on a token: how many lines of its card are warnings. A rule is immutable and launches share
// circuits, so each circuit is checked once and the answer cached by its netlist hash and checker version.
import { card } from "../../circuits/checker/card.js";
import { fetchRule, fetchStatus } from "../../circuits/checker/chain.js";
import { CHECK_RPCS } from "./chain";
import { checkRule } from "./check";
import { LAUNCH } from "./deployments";

const DAY = 86_400_000; // the card's sentences can change with a new version of the site
const pending = new Map<string, Promise<number | null>>();

async function read(launchId: number, key: string, tries: number): Promise<number | null> {
  try {
    const rule = await fetchRule(CHECK_RPCS, LAUNCH.LaunchFactory, launchId);
    const warnings = card(await checkRule(rule.bytes)).filter((l) => !l.ok).length;
    localStorage.setItem(key, JSON.stringify({ warnings, at: Date.now() }));
    return warnings;
  } catch {
    // two public nodes under load: one is often a moment behind
    if (tries <= 1) return null;
    await new Promise((done) => setTimeout(done, 3000));
    return read(launchId, key, tries - 1);
  }
}

/** Number of warnings, or null when the rule could not be checked. `netlistHash` is the launch record's. */
export function warningsOf(launchId: number, netlistHash: string): Promise<number | null> {
  const key = `taurus:badge:${process.env.NEXT_PUBLIC_CHECKER}:${LAUNCH.LaunchFactory}:${netlistHash}`;
  const saved = JSON.parse(localStorage.getItem(key) ?? "null") as { warnings: number; at: number } | null;
  if (saved && Date.now() - saved.at < DAY) return Promise.resolve(saved.warnings);
  let found = pending.get(key);
  if (!found) {
    found = read(launchId, key, 3).finally(() => pending.delete(key));
    pending.set(key, found);
  }
  return found;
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
