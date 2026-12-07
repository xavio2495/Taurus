#!/usr/bin/env bash
# X Layer testnet: deploy the factory once, launch the honest and trap tokens, buy and sell, check both.
# usage: script/testnet-journey.sh     (needs ZKEY, the testnet proving key, for the first deploy)
set -euo pipefail
cd "$(dirname "$0")/.."
export TMPDIR="$HOME/.cache/taurus-tmp"; mkdir -p "$TMPDIR"
RPC="${RPC_URL:-https://testrpc.xlayer.tech}"
[[ $(cast chain-id --rpc-url "$RPC") == 1952 ]] || { echo "testnet only" >&2; exit 1; }
addr() { node -p "require('./deployments/$1.json').$2"; }
export ROUTER=$(addr 1952 PoolSwapTest) HONEST_ID=$(addr 1952 honestCircuitId) TRAP_ID=$(addr 1952 trapCircuitId)

# the key is read here only, and passed through the environment
set +x
. "${KEY_FILE:-$HOME/projects/celine/payee_private_key.env}"
export DEPLOYER_KEY="0x${KEY#0x}"; unset KEY

# transaction links of the last broadcast of a script
links() { node -p "require('./broadcast/$1/1952/run-latest.json').receipts.map((r) => 'https://web3.okx.com/explorer/x-layer-testnet/tx/' + r.transactionHash).join('\n')"; }

if [[ ! -f deployments/1952-launch.json ]]; then
  mkdir -p src/generated
  (cd ../zk && node --max-old-space-size=2048 -e '
    const snarkjs = require("snarkjs"), fs = require("fs");
    const groth16 = fs.readFileSync("node_modules/snarkjs/templates/verifier_groth16.sol.ejs", "utf8");
    snarkjs.zKey.exportSolidityVerifier(process.env.ZKEY, { groth16 }).then((sol) => {
      fs.writeFileSync("../contracts/src/generated/ClearingVerifier.sol", sol.replace("contract Groth16Verifier", "contract ClearingVerifier"));
      process.exit(0);
    });')
  OUT=$(POOL_MANAGER=$(addr 1952 PoolManager) PROCESSOR=$(addr 1952 Processor) PROTOCOL_SHARE_BPS=2000 \
    forge script script/DeployLaunch.s.sol --rpc-url "$RPC" --slow --broadcast)
  VERIFIER=$(awk '$1 == "verifier" {print $2}' <<<"$OUT")
  FACTORY=$(awk '$1 == "factory" {print $2}' <<<"$OUT")
  HOOK=$(awk '$1 == "hook" {print $2}' <<<"$OUT")
  for a in "$VERIFIER" "$FACTORY" "$HOOK"; do
    # the public RPC's nodes can lag a few seconds behind the receipt
    for _ in $(seq 30); do [[ $(cast code --rpc-url "$RPC" "$a") != 0x ]] && break; read -rt 1 <> <(:) || true; done
    [[ $(cast code --rpc-url "$RPC" "$a") != 0x ]] || { echo "no code at $a" >&2; exit 1; }
  done
  DEPLOYER=$(cast call --rpc-url "$RPC" "$FACTORY" 'auctionDeployer()(address)')
  printf '{\n  "AuctionDeployer": "%s",\n  "ClearingVerifier": "%s",\n  "LaunchFactory": "%s",\n  "RuleHook": "%s"\n}\n' \
    "$DEPLOYER" "$VERIFIER" "$FACTORY" "$HOOK" > deployments/1952-launch.json
  links DeployLaunch.s.sol
fi

export FACTORY=$(addr 1952-launch LaunchFactory)
OUT=$(forge script script/Journey.s.sol --rpc-url "$RPC" --slow --broadcast)
echo "== launch, launch, buy, approve, sell"
links Journey.s.sol
for ID in $(awk '$1 == "honest" || $1 == "trap" {print $2}' <<<"$OUT"); do
  echo "== launch $ID"
  node --dns-result-order=ipv4first ../circuits/checker/chain.js "$RPC" "$FACTORY" "$ID"
done
