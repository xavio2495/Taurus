// A factory auction sells a token under a trading rule, so no bid is offered until that rule has been checked,
// and what the check could not promise is shown first. The standalone demo auction has no rule.
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { card } from "../../../circuits/checker/card.js";
import { fetchRule } from "../../../circuits/checker/chain.js";
import { contractsCanChange } from "../badge";
import { CHECK_RPCS } from "../chain";
import { checkRule } from "../check";
import { ADDRESSES, LAUNCH } from "../deployments";
import { launches } from "../launches";
import { ruleOf } from "./find.ts";

export type Gate = { warned: string[]; noNewBids?: string };

const WAIT: Gate = { warned: [], noNewBids: "Checking the trading rule before offering a bid…" };

async function check(auction: Address): Promise<Gate> {
  const launch = await ruleOf(auction, ADDRESSES.OpeningAuction, launches);
  if (!launch) return { warned: [] };
  const [rule, canChange] = await Promise.all([
    fetchRule(CHECK_RPCS, LAUNCH.LaunchFactory, launch.id).then((r) => checkRule(r.bytes)),
    contractsCanChange(),
  ]);
  return {
    warned: [
      ...(canChange ? ["The code around this rule can still be changed."] : []),
      ...(canChange === null ? ["Contracts not checked: whether the code around this rule can change could not be read."] : []),
      ...card(rule).filter((l) => !l.ok).map((l) => l.text),
    ],
  };
}

/** `undefined` for the address when the page around the panel does this check itself. */
export function useRuleGate(auction: Address | undefined): Gate {
  const [found, setFound] = useState<{ of: Address; gate: Gate }>();
  useEffect(() => {
    if (!auction) return;
    check(auction).then(
      (gate) => setFound({ of: auction, gate }),
      () => setFound({ of: auction, gate: { warned: [], noNewBids: "This token's rule could not be checked, so nothing new is offered for it here." } }),
    );
  }, [auction]);
  if (!auction) return { warned: [] };
  return found?.of === auction ? found.gate : WAIT;
}
