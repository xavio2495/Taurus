#!/usr/bin/env bash
# X Layer testnet: deploy the factory if asked, launch the honest and trap tokens, buy and sell, check both.
# usage: [REDEPLOY=1] script/testnet-journey.sh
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

# one sender at a time: the key is shared
LOCK="$HOME/.cache/taurus-keys/keyA.lock"
if [[ ${REDEPLOY:-} ]]; then
  # the clearing verifier is fixed by the proving key, so a new factory keeps the one already deployed
  # VERIFIER and PROVER_KEY default to the recorded ones; pass them to change either
  export VERIFIER=${VERIFIER:-$(addr 1952-launch ClearingVerifier)} PROVER_KEY=${PROVER_KEY:-$(addr 1952-launch ProverKey)}
  export QUOTE=$(addr 1952 TestUSDT0)
  OUT=$(POOL_MANAGER=$(addr 1952 PoolManager) PROCESSOR=$(addr 1952 Processor) PROTOCOL_SHARE_BPS=2000 \
    flock "$LOCK" forge script script/DeployLaunch.s.sol --rpc-url "$RPC" --slow --broadcast)
  FACTORY=$(awk '$1 == "factory" {print $2}' <<<"$OUT")
  HOOK=$(awk '$1 == "hook" {print $2}' <<<"$OUT")
  for a in "$VERIFIER" "$FACTORY" "$HOOK"; do
    # the public RPC's nodes can lag a few seconds behind the receipt
    for _ in $(seq 30); do [[ $(cast code --rpc-url "$RPC" "$a") != 0x ]] && break; read -rt 1 <> <(:) || true; done
    [[ $(cast code --rpc-url "$RPC" "$a") != 0x ]] || { echo "no code at $a" >&2; exit 1; }
  done
  DEPLOYER=$(cast call --rpc-url "$RPC" "$FACTORY" 'auctionDeployer()(address)')
  # no bond contract yet: it pins the factory, so testnet-bond.sh deploys a new one
  printf '{\n  "AuctionDeployer": "%s",\n  "ClearingVerifier": "%s",\n  "LaunchFactory": "%s",\n  "ProverKey": "%s",\n  "RuleHook": "%s"\n}\n' \
    "$DEPLOYER" "$VERIFIER" "$FACTORY" "$PROVER_KEY" "$HOOK" > deployments/1952-launch.json
  links DeployLaunch.s.sol
fi

export FACTORY=$(addr 1952-launch LaunchFactory)
OUT=$(flock "$LOCK" forge script script/Journey.s.sol --rpc-url "$RPC" --slow --broadcast)
echo "== launch, launch, buy, approve, sell"
links Journey.s.sol
for ID in $(awk '$1 == "honest" || $1 == "trap" {print $2}' <<<"$OUT"); do
  echo "== launch $ID"
  node --dns-result-order=ipv4first ../circuits/checker/chain.js "$RPC" "$FACTORY" "$ID"
done
