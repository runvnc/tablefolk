#!/usr/bin/env bash
# play-box.sh: a rented vast.ai box for play tests (2026-12-13), so the laptop's own browser and GPU stay free.
# The box runs this working tree (uncommitted edits too) on its :8000 and a headless Chrome on :9223;
# the tests drive it through a tunnel (CDP_PORT=9231, the box's game at http://localhost:8031).
#
#   play-box.sh up [hours]   rent the cheapest fitting card (~$0.07/h), set it up, sync; it is destroyed
#                            after <hours> (default 4) by a watchdog on the laptop, whatever happens here
#   play-box.sh setup        Chrome, bun and the game on a box that is up (part of up)
#   play-box.sh sync         copy the working tree's tracked and new files over, restart its server
#   play-box.sh chrome       restart its Chrome with the same profile (before each long run: tablefolk-qa skill)
#   play-box.sh tunnel       ssh tunnel in the background: 9231 -> Chrome, 8031 -> the game (PLAYBOX_CDP, PLAYBOX_GAME)
#   play-box.sh mine         exit 1 unless that port is this box's own tunnel: ask it before driving (mind pipes: they hide exit codes)
#   play-box.sh ssh [cmd]    a shell (or a command) on the box
#   play-box.sh down         destroy it now (and the watchdog)
#   play-box.sh status
# Keys: VASTAI_API_KEY from .env. Only OPENROUTER_API_KEY goes to the box (its .env), nothing else.
# The browser's own OpenRouter key is set by the test itself (tfOwnModel, see play-or.mjs).
# PLAYBOX_GEO=ES,DE looks in other countries (default US,CA); PLAYBOX_NOKEY=1 sends no key to the box.
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd); HERE=$ROOT/tools/cloud-gpu
# PLAYBOX=<name> keeps a second box apart (its own state); PLAYBOX_QUERY, PLAYBOX_DISK pick a bigger one
# (a local AI server beside the game: PLAYBOX=strata PLAYBOX_QUERY='gpu_ram>=24 cpu_ram>=60 ...' PLAYBOX_DISK=150)
STATE=${PLAYBOX_STATE:-$HOME/.cache/tablefolk-playbox${PLAYBOX:+-$PLAYBOX}}; mkdir -p "$STATE"
envval() { grep -E "^$1=" "$ROOT/.env" | tail -1 | cut -d= -f2- | sed 's/^["'\'']//;s/["'\'']$//'; }
export VAST_API_KEY; VAST_API_KEY=$(envval VASTAI_API_KEY)   # by the environment: on a command line any process listing (and a test log) shows it
vast() { uvx -q vastai "$@"; }
ID() { cat "$STATE/id" 2>/dev/null; }
SSHO=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=20)
hostport() {   # the direct ssh address of the instance
  vast show instance "$(ID)" --raw 2>/dev/null | python3 -c "
import json,sys;o=json.load(sys.stdin);p=(o.get('ports') or {}).get('22/tcp')
print(o.get('public_ipaddr','').strip(), p[0]['HostPort'] if p else '', o.get('actual_status'))"
}
remote() { read -r H P _ < <(hostport); ssh "${SSHO[@]}" -p "$P" root@"$H" "$@"; }

case "${1:-status}" in
up)
  HOURS=${2:-4}
  [ -n "$(ID)" ] && { echo "a box is already up: $(ID) (play-box.sh down first)"; exit 1; }
  Q=${PLAYBOX_QUERY:-'gpu_ram>=8 cpu_ram>=15 cpu_cores_effective>=6 inet_down>300 gpu_name in [RTX_3060,RTX_3060_Ti,RTX_3070,RTX_3080,RTX_4060,RTX_4060_Ti,RTX_4070]'}
  # PLAYBOX_SKIP: addresses that rent but never answer over ssh (twice on 2026-12-20)
  OFFER=$(vast search offers "num_gpus=1 reliability>0.98 rentable=true direct_port_count>=2 cuda_vers>=12.4 geolocation in [${PLAYBOX_GEO:-US,CA}] $Q" -o dph+ --raw | python3 -c "import json,sys;bad='${PLAYBOX_SKIP:-173.206.155.161,192.227.223.216,68.146.68.229}'.split(',');d=[o for o in json.load(sys.stdin) if o.get('public_ipaddr') not in bad];print(d[0]['id'],d[0]['gpu_name'].replace(' ','_'),round(d[0]['dph_total'],3))")
  read -r OID GPU PRICE <<< "$OFFER"; echo "offer $OID $GPU \$$PRICE/h"
  NEW=$(vast create instance "$OID" --image vastai/linux-desktop:cuda-12.9-ubuntu24.04-2026-02-05 --env '-e NVIDIA_DRIVER_CAPABILITIES=all' --disk ${PLAYBOX_DISK:-30} --ssh --direct --label tablefolk-play${PLAYBOX:+-$PLAYBOX} --raw | python3 -c "import json,sys;print(json.load(sys.stdin)['new_contract'])")
  [ -z "$NEW" ] && { echo "create failed"; exit 1; }
  echo "$NEW" > "$STATE/id"; echo "instance $NEW, destroyed in ${HOURS} h"
  # the watchdog: on the laptop, independent of this shell and of Claude's session
  setsid nohup bash -c "sleep $((HOURS * 3600)); echo y | uvx -q vastai destroy instance $NEW; rm -f '$STATE/id'" > "$STATE/watchdog.log" 2>&1 < /dev/null &
  echo $! > "$STATE/watchdog.pid"
  for i in $(seq 1 24); do read -r H P S < <(hostport); echo "$(date +%T) $S $H:$P"; [ "$S" = running ] && [ -n "$P" ] && break; sleep 20; done
  [ "$S" = running ] || { echo "not running after 8 min or more (some offers never start): play-box.sh down, then up again for another machine"; exit 1; }
  "$0" setup
  ;;
setup)   # (also by itself, when "up" rented the box but a later step failed)
  read -r H P _ < <(hostport)
  OK=; for i in $(seq 1 60); do ssh "${SSHO[@]}" -o BatchMode=yes -p "$P" root@"$H" true 2>/dev/null && { OK=1; break; }; sleep 5; done
  [ -z "$OK" ] && { echo "the box does not answer ssh: run play-box.sh setup again in a minute, or down"; exit 1; }   # "running" comes before sshd answers
  timeout 420 ssh "${SSHO[@]}" -p "$P" root@"$H" 'bash -s' < "$HERE/remote-setup.sh" 2>&1 | tail -6
  # the image's Chrome cannot compile Bonsai 2's kernels: the current one (README step 2)
  timeout 300 ssh "${SSHO[@]}" -p "$P" root@"$H" 'bash -s' < "$HERE/chrome-up.sh" 2>&1 | tail -2
  "$0" sync
  ;;
sync)
  read -r H P _ < <(hostport)
  remote 'command -v rsync >/dev/null || (apt-get install -y -qq rsync >/dev/null 2>&1 || (apt-get update -qq && apt-get install -y -qq rsync >/dev/null))'
  (cd "$ROOT" && git ls-files -co --exclude-standard | grep -v '^tools/browser-test/tmp/' > "$STATE/files")
  rsync -az --checksum --files-from="$STATE/files" -e "ssh ${SSHO[*]} -p $P" "$ROOT/" root@"$H":/root/tablefolk/ && echo "synced $(wc -l < "$STATE/files") files"
  [ -z "${PLAYBOX_NOKEY:-}" ] && printf 'OPENROUTER_API_KEY=%s\n' "$(envval OPENROUTER_API_KEY)" | remote 'cat > /root/tablefolk/.env; chmod 600 /root/tablefolk/.env'
  remote 'cd /root/tablefolk; P=$(ss -ltnp | grep ":8000 " | grep -o "pid=[0-9]*" | head -1 | cut -d= -f2); [ -n "$P" ] && kill $P; sleep 1; BREEZE_AUTOSTART=0 setsid -f /root/.bun/bin/bun server/server.js 8000 > /root/server.log 2>&1 < /dev/null; sleep 3; curl -s -o /dev/null -w "server %{http_code}\n" localhost:8000/app/; curl -s localhost:9223/json/version | grep -c Browser | sed "s/^/chrome /"'
  ;;
chrome)   # a fresh Chrome, the same profile (saved games and downloaded models stay): it dies after about 17 minutes of drawing
  remote 'bash -s' < "$HERE/chrome-restart.sh" ;;
tunnel)
  read -r H P _ < <(hostport)
  [ -f "$STATE/tunnel.pid" ] && { kill "$(cat "$STATE/tunnel.pid")" 2>/dev/null && sleep 1; rm -f "$STATE/tunnel.pid"; }
  # another box's tunnel on these ports would answer in this one's place (2026-12-19: one tester drove another's Chrome)
  for p in ${PLAYBOX_CDP:-9231} ${PLAYBOX_GAME:-8031}; do ss -ltn | grep -q ":$p " && { echo "port $p is taken (another box's tunnel, or this one's old one): set PLAYBOX_CDP and PLAYBOX_GAME to free ports" >&2; exit 1; }; done
  setsid nohup ssh "${SSHO[@]}" -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L ${PLAYBOX_CDP:-9231}:localhost:9223 -L ${PLAYBOX_GAME:-8031}:localhost:8000 -p "$P" root@"$H" > "$STATE/tunnel.log" 2>&1 < /dev/null &
  echo $! > "$STATE/tunnel.pid"; for i in 1 2 3 4 5 6 7 8; do sleep 1; "$0" mine 2>/dev/null && break; done
  "$0" mine || { echo "the tunnel did not come up: $(tail -1 "$STATE/tunnel.log" | cut -c1-160)" >&2; exit 1; }
  curl -s localhost:${PLAYBOX_CDP:-9231}/json/version | grep -c Browser | sed "s/^/chrome via ${PLAYBOX_CDP:-9231}: /"
  ;;
mine)   # exit 0 only when PLAYBOX_CDP's port is held by this box's own tunnel (a pipe hides the exit code of "tunnel": a script drove
        # another tester's browser that way, 2026-12-19). Scripts ask this before they drive anything
  p=$(ss -ltnp | grep ":${PLAYBOX_CDP:-9231} " | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)
  [ -n "$p" ] && [ "$p" = "$(cat "$STATE/tunnel.pid" 2>/dev/null)" ] || { echo "port ${PLAYBOX_CDP:-9231} is not this box's tunnel" >&2; exit 1; } ;;
ssh) shift; remote "$@" ;;
down)
  [ -f "$STATE/tunnel.pid" ] && kill "$(cat "$STATE/tunnel.pid")" 2>/dev/null
  [ -f "$STATE/watchdog.pid" ] && kill "$(cat "$STATE/watchdog.pid")" 2>/dev/null
  [ -n "$(ID)" ] && echo y | vast destroy instance "$(ID)"
  rm -f "$STATE/id" "$STATE/tunnel.pid" "$STATE/watchdog.pid"
  vast show instances
  ;;
status) echo "box: $(ID)"; [ -n "$(ID)" ] && hostport ;;
esac
