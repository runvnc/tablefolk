set -euo pipefail
export PATH=$HOME/.cargo/bin:$PATH
cd /root/fusor-ai
bash /root/mingclone/fetch-checkpoint.sh /root/ckpt > /root/ckpt.log 2>&1 &
t0=$(date +%s); cargo +1.99.0 build --release -p ming-cli --locked > /root/cli.log 2>&1 || { tail -20 /root/cli.log; exit 1; }
echo "cli built in $(( $(date +%s) - t0 )) s"; wait; tail -2 /root/ckpt.log
t0=$(date +%s); target/release/ming compile /root/ckpt /root/mingmodel --profile mix; echo "compiled in $(( $(date +%s) - t0 )) s"
du -sh /root/mingmodel; ls /root/mingmodel | head; head -c 200 /root/mingmodel/manifest.json
