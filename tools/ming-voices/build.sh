#!/usr/bin/env bash
# On the box: the four ming-runtime variants from the patched fusor-ai in /root/fusor-ai -> /root/mingdist
set -euo pipefail
export PATH=$HOME/.cargo/bin:$PATH
command -v rustup >/dev/null || curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none >/dev/null
cd /root/fusor-ai
rustup toolchain install 1.99.0 --profile minimal -t wasm32-unknown-unknown >/dev/null
rustup toolchain install nightly-2026-10-20 --profile minimal -c rust-src -t wasm32-unknown-unknown >/dev/null
node -e "process.exit(+process.versions.node.split(\".\")[0] < 20)" 2>/dev/null || { curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null; apt-get install -y -qq nodejs >/dev/null; }
bash scripts/install-tools.sh >/dev/null
for v in web-single web-single-relaxed web-threaded web-threaded-relaxed; do
  t0=$(date +%s); bash scripts/build-runtime.sh ming-runtime $v /root/mingdist > /root/build-$v.log 2>&1 || { tail -30 /root/build-$v.log; exit 1; }
  echo "$v built in $(( $(date +%s) - t0 )) s"
done
ls -la /root/mingdist/*/
