#!/usr/bin/env bash
# Publishes the source of the launch contracts and the demo auction to Sourcify and the OKLink testnet explorer.
# Needs src/generated/ClearingVerifier.sol, exported from the testnet proving key (`npm run build` in zk/).
set -uo pipefail
cd "$(dirname "$0")/.."
export TMPDIR="$HOME/.cache/taurus-tmp"
RPC=https://testrpc.xlayer.tech
OKLINK=https://www.oklink.com/api/v5/explorer/contract/verify-source-code-plugin/XLAYER_TESTNET
at() { node -p "require('./deployments/$1.json').$2"; }
POSEIDON=lib/poseidon-solidity/contracts/PoseidonT5.sol:PoseidonT5
LIB="$POSEIDON:$(at 1952 PoseidonT5)"

both() { # address, path:Name, extra flags
  echo "== ${2##*:} $1"
  forge verify-contract "$1" "$2" --chain 1952 --rpc-url "$RPC" "${@:3}" --verifier sourcify --watch 2>&1 | grep -E 'Status|rror|already'
  forge verify-contract "$1" "$2" --chain 1952 --rpc-url "$RPC" "${@:3}" --guess-constructor-args --verifier oklink --verifier-url "$OKLINK" --watch 2>&1 | grep -E 'Response|Details|rror|already' | head -4
}

forge build >/dev/null 2>&1
both "$(at 1952-launch LaunchFactory)" src/LaunchFactory.sol:LaunchFactory
both "$(at 1952-launch RuleHook)" src/RuleHook.sol:RuleHook
# The factory's auctions link the library forge deployed with it (not the one recorded for the demo auction), and
# linking happened after compiling: passing --libraries would change the metadata and lose the exact match.
both "$(at 1952-launch AuctionDeployer)" src/AuctionDeployer.sol:AuctionDeployer
both "$(at 1952-launch LaunchBond)" src/LaunchBond.sol:LaunchBond
both "$(at 1952-launch TokenMetadata)" src/TokenMetadata.sol:TokenMetadata
both "$(at 1952-launch ClearingVerifier)" src/generated/ClearingVerifier.sol:ClearingVerifier
both "$(at 1952 PoseidonT5)" "$POSEIDON"
both "$(at 1952 OpeningAuction)" src/OpeningAuction.sol:OpeningAuction --libraries "$LIB"
