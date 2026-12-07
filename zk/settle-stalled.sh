#!/usr/bin/env bash
# Anyone can finish an auction whose prover did not: once its reveal window has closed, this proves the result
# from the revealed bids and settles it.   usage: KEY=0x… zk/settle-stalled.sh <auction address>
# KEY only pays the gas. Needs Node 24. Downloads the published proving key and checks its hash.
set -euo pipefail
cd "$(dirname "$0")"
[[ $# == 1 && -n ${KEY:-} ]] || { echo "usage: KEY=0x… $0 <auction address>" >&2; exit 2; }
[[ -d node_modules ]] || npm ci --omit=dev --no-audit --no-fund
# the settlement tool shares its message code with the site
[[ -d ../web/node_modules ]] || (cd ../web && npm ci --omit=dev --no-audit --no-fund)
exec node --max-old-space-size=2048 settle.js "$1"
