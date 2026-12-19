#!/usr/bin/env bash
# qa.sh: run a QA tool ON the rented box (play-box.sh up, first) and bring its results back.
#   tools/qa/qa.sh tour.mjs keeper-lair --run=k1      clips and manifest  -> tools/qa/work/k1/
#   tools/qa/qa.sh checks.mjs keeper-lair --run=k1    the measured checks -> tools/qa/work/k1/checks.json
# The reviewer (watch.mjs) runs here, on the clips brought back: the spending ledger is here.
# Recording through the ssh tunnel gives 8 frames a second, on the box 45.
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd); BOX=$ROOT/tools/cloud-gpu/play-box.sh
tool=$1; shift; run=run; for a in "$@"; do case $a in --run=*) run=${a#--run=};; esac; done
mkdir -p "$ROOT/tools/qa/work/$run"
tar -C "$ROOT/tools/qa" --exclude=work -cf - . | "$BOX" ssh 'mkdir -p /root/tablefolk/tools/qa; tar -C /root/tablefolk/tools/qa -xf -; cd /root/tablefolk/tools/browser-test; [ -d node_modules/playwright-core ] || npm install --silent --no-audit --no-fund >/dev/null 2>&1'
args=$(printf '%q ' "$@")
"$BOX" ssh "cd /root/tablefolk && CDP_PORT=9223 node tools/qa/$tool $args"; code=$?
"$BOX" ssh "cd /root/tablefolk/tools/qa/work/$run 2>/dev/null && tar -cf - ." | tar -C "$ROOT/tools/qa/work/$run" -xf - 2>/dev/null
echo "results: tools/qa/work/$run"; exit $code
