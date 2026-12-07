#!/usr/bin/env bash
# X Layer testnet: bond the same claim on the honest and trap tokens, take the trap's bond with the checker's
# counterexample, and show that the honest one cannot be taken.
# usage: script/testnet-bond.sh     (deploys the bond contract if the current factory has none)
set -euo pipefail
cd "$(dirname "$0")/.."
export TMPDIR="$HOME/.cache/taurus-tmp"; mkdir -p "$TMPDIR"
RPC="${RPC_URL:-https://testrpc.xlayer.tech}"
[[ $(cast chain-id --rpc-url "$RPC") == 1952 ]] || { echo "testnet only" >&2; exit 1; }
FILE=deployments/1952-launch.json
addr() { node -p "require('./$FILE').$1 ?? ''"; }
export FACTORY=$(addr LaunchFactory) HONEST_LAUNCH=${HONEST_LAUNCH:-0} TRAP_LAUNCH=${TRAP_LAUNCH:-1}
LOCK="$HOME/.cache/taurus-keys/keyA.lock" # one sender at a time: the key is shared

# the key is read here only, and passed through the environment
set +x
. "${KEY_FILE:-$HOME/projects/celine/payee_private_key.env}"
export DEPLOYER_KEY="0x${KEY#0x}"; unset KEY

links() { node -p "require('./broadcast/$1/1952/run-latest.json').receipts.map((r) => 'https://web3.okx.com/explorer/x-layer-testnet/tx/' + r.transactionHash).join('\n')"; }

export BOND=$(addr LaunchBond)
if [[ ! $BOND ]]; then
  export BOND=$(flock "$LOCK" forge script script/DeployBond.s.sol --rpc-url "$RPC" --slow --broadcast | awk '$1 == "bond" {print $2}')
  for _ in $(seq 30); do [[ $(cast code --rpc-url "$RPC" "$BOND") != 0x ]] && break; read -rt 1 <> <(:) || true; done
  [[ $(cast code --rpc-url "$RPC" "$BOND") != 0x ]] || { echo "no code at $BOND" >&2; exit 1; }
  node -e 'const fs = require("fs"), [f, a] = process.argv.slice(1), j = require(f); j.LaunchBond = a; fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n")' "$PWD/$FILE" "$BOND"
  links DeployBond.s.sol
fi

read -r STATE X Y < <(cd ../circuits && RPC="$RPC" node --dns-result-order=ipv4first --input-type=module -e '
  import { fetchRule } from "./checker/chain.js";
  import { check } from "./checker/check.js";
  import { counterexample } from "./checker/refute.js";
  const rule = await fetchRule(process.env.RPC, process.env.FACTORY, process.env.TRAP_LAUNCH);
  const c = counterexample(check(rule.bytes), "FeeNeverRises");
  console.log(c.state, c.x, c.y);')
export STATE X Y
echo "== counterexample from the checker: state $STATE, swap $X, later swap $Y"

OUT=$(flock "$LOCK" forge script script/BondJourney.s.sol --rpc-url "$RPC" --slow --broadcast)
echo "== bond trap, bond honest, commit, commit, refute trap"
links BondJourney.s.sol
HONEST=$(awk '$1 == "honestClaim" {print $2}' <<<"$OUT")
SENDER=$(awk '$1 == "sender" {print $2}' <<<"$OUT")
echo "== the same inputs against the honest claim $HONEST"
SALT=$(cast format-bytes32-string journey)
if REPLY=$(cast call --rpc-url "$RPC" --from "$SENDER" "$BOND" 'refute(uint256,uint8,uint24,uint24,bytes32)' "$HONEST" "$STATE" "$X" "$Y" "$SALT" 2>&1); then
  echo "the honest claim was refuted" >&2; exit 1
fi
grep -q "$(cast sig 'NotACounterexample()')\|NotACounterexample" <<<"$REPLY" || { echo "unexpected failure: $REPLY" >&2; exit 1; }
echo "refused: not a counterexample"
