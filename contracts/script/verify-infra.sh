#!/usr/bin/env bash
# Publishes the source of the deployed infrastructure to Sourcify and the OKLink testnet explorer.
set -uo pipefail
cd "$(dirname "$0")/.."
export TMPDIR="$HOME/.cache/taurus-tmp"
at() { node -p "require('./deployments/1952.json').$1"; }
OKLINK=https://www.oklink.com/api/v5/explorer/contract/verify-source-code-plugin/XLAYER_TESTNET
ZERO=0x0000000000000000000000000000000000000000

both() { # address, path:Name, extra flags
  echo "== ${2##*:}"
  forge verify-contract "$1" "$2" --chain 1952 "${@:3}" --verifier sourcify --watch 2>&1 | grep -E 'Status|rror'
  forge verify-contract "$1" "$2" --chain 1952 "${@:3}" --verifier oklink --verifier-url "$OKLINK" --watch 2>&1 | grep -E 'Response|Details|rror'
}

# deployed with these settings, which differ from the default profile
(
  export FOUNDRY_SOLC=0.8.30 FOUNDRY_EVM_VERSION=prague FOUNDRY_SRC=infra FOUNDRY_TEST=none FOUNDRY_SCRIPT=none
  export FOUNDRY_SKIP='["infra/v4/**"]' FOUNDRY_OUT=out-verify FOUNDRY_CACHE_PATH=cache-verify
  forge build >/dev/null 2>&1
  for c in Processor RelayHub; do both "$(at $c)" "infra/$c.sol:$c" --compiler-version 0.8.30 --num-of-optimizations 200; done
)

export FOUNDRY_PROFILE=v4
forge build >/dev/null 2>&1
CORE=lib/v4-periphery/lib/v4-core
M=$(at PoolManager)
v4() { # address, path:Name, runs, constructor args
  both "$1" "$2" --compiler-version 0.8.26 --num-of-optimizations "$3" --via-ir --evm-version cancun --constructor-args "$4"
}
OWNER=$(cast call --rpc-url https://testrpc.xlayer.tech "$M" 'owner()(address)')
v4 "$M" $CORE/src/PoolManager.sol:PoolManager 44444444 "$(cast abi-encode 'c(address)' "$OWNER")"
v4 "$(at StateView)" lib/v4-periphery/src/lens/StateView.sol:StateView 44444444 "$(cast abi-encode 'c(address)' "$M")"
v4 "$(at PoolSwapTest)" $CORE/src/test/PoolSwapTest.sol:PoolSwapTest 44444444 "$(cast abi-encode 'c(address)' "$M")"
v4 "$(at PositionManager)" lib/v4-periphery/src/PositionManager.sol:PositionManager 500 \
  "$(cast abi-encode 'c(address,address,uint256,address,address)' "$M" "$(at Permit2)" 300000 $ZERO $ZERO)"
v4 "$(at TestUSDT0)" $CORE/lib/solmate/src/test/utils/mocks/MockERC20.sol:MockERC20 44444444 \
  "$(cast abi-encode 'c(string,string,uint8)' 'Test USDT0' tUSDT0 6)"
