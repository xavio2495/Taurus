#!/usr/bin/env bash
# Tapes out the current clearing netlist on the testnet processor if the recorded circuit holds other bytes,
# and records the new circuit id. usage: script/retape-clearing.sh [--broadcast]
set -euo pipefail
cd "$(dirname "$0")/.."
export TMPDIR="$HOME/.cache/taurus-tmp"; mkdir -p "$TMPDIR"
RPC="${RPC_URL:-https://testrpc.xlayer.tech}"
addr() { node -p "require('./deployments/1952.json').$1"; }
export PROCESSOR=$(addr Processor)
OLD=$(addr clearingCircuitId)

node script/netlists.mjs >/dev/null
same() { [[ $(cast call --rpc-url "$RPC" "$PROCESSOR" 'netlist(uint256)(bytes)' "$1") == "$(cat netlists/clearing.hex)" ]]; }
if same "$OLD"; then echo "circuit #$OLD is current"; exit 0; fi

# the key is read here only, and passed through the environment
set +x
. "${KEY_FILE:-$HOME/projects/celine/payee_private_key.env}"
export DEPLOYER_KEY="0x${KEY#0x}"; unset KEY
OUT=$(flock "$HOME/.cache/taurus-keys/keyA.lock" forge script script/RetapeClearing.s.sol --rpc-url "$RPC" --slow "$@")
grep -E 'circuit|Estimated|ONCHAIN|SIMULATION' <<<"$OUT"
[[ " $* " == *" --broadcast "* ]] || exit 0

NEW=$(awk '$1 == "circuit" {print $2}' <<<"$OUT")
for _ in $(seq 20); do same "$NEW" && break; sleep 3; done
same "$NEW" || { echo "circuit #$NEW does not hold the netlist" >&2; exit 1; }
node -e 'const fs = require("fs"), f = "deployments/1952.json", [id, old] = process.argv.slice(1).map(Number), j = JSON.parse(fs.readFileSync(f));
  j.clearingCircuitId = id; j.supersededClearingCircuitIds = [...(j.supersededClearingCircuitIds ?? []), old];
  fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n")' "$NEW" "$OLD"
echo "recorded circuit #$NEW, #$OLD superseded"
