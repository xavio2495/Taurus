#!/usr/bin/env bash
# X Layer testnet: tape out any rule preset not yet recorded, and deploy the metadata contract if the current
# factory has none. usage: script/testnet-presets.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export TMPDIR="$HOME/.cache/taurus-tmp"; mkdir -p "$TMPDIR"
RPC="${RPC_URL:-https://testrpc.xlayer.tech}"
[[ $(cast chain-id --rpc-url "$RPC") == 1952 ]] || { echo "testnet only" >&2; exit 1; }
LOCK="$HOME/.cache/taurus-keys/keyA.lock" # one sender at a time: the key is shared
node script/netlists.mjs >/dev/null
export PROCESSOR=$(node -p 'require("./deployments/1952.json").Processor')
export FACTORY=$(node -p 'require("./deployments/1952-launch.json").LaunchFactory')

# the key is read here only, and passed through the environment
set +x
. "${KEY_FILE:-$HOME/projects/celine/payee_private_key.env}"
export DEPLOYER_KEY="0x${KEY#0x}"; unset KEY

# the public RPC's nodes can lag a few seconds behind a receipt
until_true() { for _ in $(seq 30); do "$@" && return; read -rt 1 <> <(:) || true; done; "$@"; }
taped() { [[ $(cast call --rpc-url "$RPC" "$PROCESSOR" 'netlist(uint256)(bytes)' "$1" 2>/dev/null) == "$(cat "netlists/$2.hex")" ]]; }
recorded() { node -p "(require('./deployments/1952.json').rulePresets ?? []).find((p) => p.key === '$1')?.circuitId ?? ''"; }
record() { # key, circuit id
  node --input-type=module -e '
    import { readFileSync, writeFileSync } from "node:fs";
    import { PRESETS } from "../circuits/rules/presets.js";
    const [key, id] = process.argv.slice(1), file = "deployments/1952.json", record = JSON.parse(readFileSync(file));
    const { name, description } = PRESETS.find((p) => p.key === key);
    record.rulePresets = [...(record.rulePresets ?? []).filter((p) => p.key !== key), { key, circuitId: Number(id), name, description }];
    writeFileSync(file, JSON.stringify(record, null, 2) + "\n");' "$1" "$2"
}

for NAME in $(node --input-type=module -e 'import { PRESETS } from "../circuits/rules/presets.js"; console.log(PRESETS.map((p) => p.key).join(" "))'); do
  ID=$(recorded "$NAME")
  [[ $NAME == honest && ! $ID ]] && ID=$(node -p 'require("./deployments/1952.json").honestCircuitId')
  if [[ ! $ID ]] || ! taped "$ID" "$NAME"; then
    ID=$(NAME=$NAME flock "$LOCK" forge script script/TapeOut.s.sol --rpc-url "$RPC" --slow --broadcast | awk '$1 == "circuit" {print $2}')
    until_true taped "$ID" "$NAME" || { echo "circuit $ID does not hold netlists/$NAME.hex" >&2; exit 1; }
  fi
  record "$NAME" "$ID"
  echo "$NAME = circuit $ID"
done

if [[ ! $(node -p 'require("./deployments/1952-launch.json").TokenMetadata ?? ""') ]]; then
  META=$(flock "$LOCK" forge script script/DeployMetadata.s.sol --rpc-url "$RPC" --slow --broadcast | awk '$1 == "metadata" {print $2}')
  has_code() { [[ $(cast code --rpc-url "$RPC" "$META") != 0x ]]; }
  until_true has_code || { echo "no code at $META" >&2; exit 1; }
  node -e 'const fs = require("fs"), f = "deployments/1952-launch.json", j = JSON.parse(fs.readFileSync(f)); j.TokenMetadata = process.argv[1]; fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n")' "$META"
fi
echo "TokenMetadata = $(node -p 'require("./deployments/1952-launch.json").TokenMetadata')"
