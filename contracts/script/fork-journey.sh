#!/usr/bin/env bash
# Journey on a local fork of X Layer mainnet: deploy, launch the honest and the trap rule, check both from
# chain, buy and sell. Uses anvil's unlocked development account and the testnet processor contract.
set -euo pipefail
cd "$(dirname "$0")/.."
export TMPDIR="${TMPDIR:-$HOME/.cache/taurus-tmp}"
PORT="${PORT:-8547}"
RPC="http://127.0.0.1:$PORT"
KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
ME=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
MANAGER=0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32

anvil --fork-url "${XLAYER_FORK_RPC:-https://rpc.xlayer.tech}" --port "$PORT" --silent &
ANVIL=$!
trap 'kill $ANVIL' EXIT
until cast block-number --rpc-url "$RPC" >/dev/null 2>&1; do read -rt 1 <> <(:) || true; done

# --constructor-args swallows what follows it, so it must come last
create() { local what=$1; shift; forge create "$what" --rpc-url "$RPC" --unlocked --from "$ME" --broadcast "$@" | awk '/Deployed to:/ {print $3}'; }
send() { cast send --rpc-url "$RPC" --unlocked --from "$ME" "$@" >/dev/null; }

PROCESSOR=$(create infra/Processor.sol:Processor)
VERIFIER=$(create test/Launch.t.sol:YesVerifier)
ROUTER=$(create lib/v4-periphery/lib/v4-core/src/test/PoolSwapTest.sol:PoolSwapTest --constructor-args "$MANAGER")
send "$PROCESSOR" 'tapeout(bytes,uint32,uint32)' "$(node -p 'require("./test/fixtures/rules.json").honest')" 18 4
send "$PROCESSOR" 'tapeout(bytes,uint32,uint32)' "$(node -p 'require("./test/fixtures/rules.json").trap')" 18 4

FACTORY=$(DEPLOYER_KEY=$KEY POOL_MANAGER=$MANAGER PROCESSOR=$PROCESSOR VERIFIER=$VERIFIER PROTOCOL=$ME PROTOCOL_SHARE_BPS=2000 PROVER_KEY=0x$(printf %064x 1) QUOTE=$MANAGER \
  forge script script/DeployLaunch.s.sol --rpc-url "$RPC" --broadcast | awk '$1 == "factory" {print $2}')
HOOK=$(cast call --rpc-url "$RPC" "$FACTORY" 'hook()(address)')
for CIRCUIT in 1 2; do
  send "$FACTORY" 'launch(string,string,uint256,uint256,address,int24)' Demo DEMO 1000000000000000000000000000 "$CIRCUIT" \
    0x0000000000000000000000000000000000000000 138180
done

for ID in 0 1; do
  echo "== launch $ID"
  node --dns-result-order=ipv4first ../circuits/checker/chain.js "$RPC" "$FACTORY" "$ID"
done

TOKEN=$(cast call --rpc-url "$RPC" "$FACTORY" 'getLaunch(uint256)((address,address,address,address,uint256,bytes32,bytes32))' 0 | tr -d '(' | cut -d, -f1)
KEYT="(0x0000000000000000000000000000000000000000,$TOKEN,0,60,$HOOK)"
SWAP='swap((address,address,uint24,int24,address),(bool,int256,uint160),(bool,bool),bytes)'
send "$ROUTER" "$SWAP" "$KEYT" '(true,-1000000000000000,4295128740)' '(false,false)' 0x --value 1000000000000000
BOUGHT=$(cast call --rpc-url "$RPC" "$TOKEN" 'balanceOf(address)(uint256)' "$ME" | awk '{print $1}')
echo "== bought $BOUGHT token units for 0.001 coin"
send "$TOKEN" 'approve(address,uint256)' "$ROUTER" "$BOUGHT"
send "$ROUTER" "$SWAP" "$KEYT" "(false,-$BOUGHT,1461446703485210103287273052203988822378723970341)" '(false,false)' 0x
echo "== sold; token balance now $(cast call --rpc-url "$RPC" "$TOKEN" 'balanceOf(address)(uint256)' "$ME")"
