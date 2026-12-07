#!/usr/bin/env node
// "Should I buy from this launch?" for software that has nobody to ask. Anything short of every line proved,
// on a factory this package knows, is a refusal; errors refuse too.
// usage: taurus-check <launch id> [factory]       exit code 0 = ok, 1 = refused
import { existsSync, readFileSync } from "node:fs";
import { fetchRule, fetchBonds, fetchStatus } from "../checker/chain.js";
import { check } from "../checker/check.js";
import { card, bondLine } from "../checker/card.js";

// the card only means something if the factory's hook really runs the netlist, so factories are pinned
// the packed copy is made from the repository's deployment record, which is read directly in a checkout
const packed = new URL("./deployment.json", import.meta.url);
const deployed = JSON.parse(readFileSync(existsSync(packed) ? packed : new URL("../../contracts/deployments/1952-launch.json", import.meta.url)));
export const TESTNET = {
  factory: deployed.LaunchFactory,
  bond: deployed.LaunchBond,
  rpc: "https://testrpc.xlayer.tech,https://xlayer-testnet.drpc.org",
};

export async function checkLaunch({ launchId, factory = TESTNET.factory, rpc = TESTNET.rpc }) {
  const refuse = (...reasons) => ({ verdict: "refuse", checked: false, launchId: String(launchId), factory, reasons }); // checked: false = no card was produced
  if (String(factory).toLowerCase() !== TESTNET.factory.toLowerCase()) {
    return refuse("This is not a Taurus launch factory this checker knows, so nothing about its tokens can be proved.");
  }
  if (!/^\d+$/.test(String(launchId))) return refuse("The launch id must be a whole number.");
  try {
    const rule = await fetchRule(rpc, factory, launchId);
    const lines = card(check(rule.bytes));
    const [bonds, status] = await Promise.all([fetchBonds(rpc, TESTNET.bond, launchId), fetchStatus(rpc, factory)]);
    const reasons = lines.filter((l) => !l.ok).map((l) => (l.counterexample ? `${l.text} For example: ${l.counterexample}` : l.text));
    // the PoolManager's protocol fee is already part of the card's fee line; replaceable code is not
    for (const s of status) if (s.warn && s.name !== "Uniswap PoolManager") reasons.push(`The ${s.name} can still be changed: ${s.text}`);
    return {
      verdict: reasons.length ? "refuse" : "ok", checked: true,
      launchId: String(launchId), factory, token: rule.token, circuitId: String(rule.circuitId), netlistSha256: rule.sha,
      reasons,
      card: lines.map(({ ok, text, counterexample }) => ({ proved: ok, text, ...(counterexample && { counterexample }) })),
      bonds: bonds.map((b) => bondLine(b)),
      notes: [...status.filter((s) => s.warn).map((s) => `${s.name}: ${s.text}`),
        "Checked means the rule keeps these sentences. It does not mean the token is a good purchase: holders can still sell and the price can fall."],
    };
  } catch (e) {
    return refuse(`Could not check this launch: ${e.message}`);
  }
}

if (globalThis.process?.argv[1]?.match(/check-launch\.js$|taurus-check$/)) {
  const [launchId, factory] = process.argv.slice(2);
  const result = await checkLaunch({ launchId, ...(factory && { factory }) });
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.verdict === "ok" ? 0 : 1;
}
