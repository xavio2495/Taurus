#!/usr/bin/env bash
# usage: script/deploy-infra.sh [--broadcast]   (without it, only simulates and shows the gas estimate)
set -euo pipefail
cd "$(dirname "$0")/.."
export TMPDIR="$HOME/.cache/taurus-tmp"; mkdir -p "$TMPDIR" deployments
RPC="${RPC_URL:-https://testrpc.xlayer.tech}"

node script/netlists.mjs
FOUNDRY_PROFILE=v4 forge build >/dev/null

# the key is read here only, and passed through the environment
set +x
. "${KEY_FILE:-$HOME/projects/celine/payee_private_key.env}"
DEPLOYER_KEY="0x${KEY#0x}"; unset KEY
export DEPLOYER_KEY

forge script script/DeployInfra.s.sol --rpc-url "$RPC" --slow "$@"

if [[ " $* " == *" --broadcast "* ]]; then
  for a in $(grep -o '0x[0-9a-fA-F]\{40\}' deployments/1952.json); do
    # the public RPC can lag a few seconds behind the last block
    for try in 1 2 3 4 5; do [[ $(cast code --rpc-url "$RPC" "$a") != 0x ]] && break; sleep 3; done
    [[ $(cast code --rpc-url "$RPC" "$a") != 0x ]] || { echo "no code at $a" >&2; exit 1; }
  done
  echo "all addresses have code"
fi
