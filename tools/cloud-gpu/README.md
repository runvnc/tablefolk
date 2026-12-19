# Testing on a rented GPU (vast.ai)

How the 12 GB tests of 2026-11-15 were run (maintainer skill, brains.md,
"Bonsai 2 on 12 GB cards"). Needs the `vastai` CLI (`uvx vastai`, key in
`.env` as `VASTAI_API_KEY` or `~/.vast_api_key`) and your SSH key on the
vast.ai account.

1. Rent: `uvx vastai search offers 'gpu_name=RTX_4070 num_gpus=1 reliability>0.98 rentable=true' -o dph+`,
   then `uvx vastai create instance <id> --image vastai/linux-desktop:cuda-12.9-ubuntu24.04-2026-02-05 --env '-e NVIDIA_DRIVER_CAPABILITIES=all' --disk 40 --ssh --direct`.
   Some hosts take 20+ minutes to pull the image; take another.
2. `ssh -p <port> root@<host> 'bash -s' < remote-setup.sh`: the public repo
   served on the box's :8000 (no voices), a headless Chrome with WebGPU on
   :9223. Then `bash -s < chrome-up.sh` once: the image's Chrome 144 cannot
   compile Bonsai 2's kernels; the current one can.
3. Tunnel the debugging port: `ssh -N -L 9231:localhost:9223 -p <port> root@<host>`.
   The test scripts take `CDP_PORT=9231`; `--base=http://localhost:8000`
   means the box's own server.
4. `queue.sh 9231 <log dir> bonsai2-27b`: survival (one wolf, two
   skeletons), hunger, knowing the player, using things, shop, roles,
   mind-check. `memrun.sh <ssh port> 9231 high bonsai2-27b <tag>`: peak
   graphics memory with the game drawing. `remote-update.sh` pulls the
   repo there and restarts its server; `chrome-restart.sh` gives a fresh
   Chrome (do it between models: the GPU is not freed by navigating).
5. `echo y | uvx vastai destroy instance <id>` when done.

`gpu-checks.sh <log dir> <kind:model ...>` runs the checks ON the box (copy nothing: it is in
the repo there): game modes (`living`, `adventure`, `turnsg`, `turnsf`, `when`, `live12`), the
decider (`godoff`, `godon`, `godauto`), windows and memory (`sweephigh`, `roleshigh`, `wg`:
the world builder through `wg-run.mjs`), each with a fresh Chrome and its peak graphics memory
in `<log dir>/peaks.txt` (2026-11-27, brains.md "Rented-card checks").

## Play tests on a rented box (`play-box.sh`, 2026-12-13)

For game tests with a remote model (OpenRouter) when the laptop is busy: `play-box.sh up [hours]`
rents the cheapest fitting card in the US or Canada (~$0.07/h), sets up Chrome and bun, and syncs this
working tree (uncommitted edits included); a watchdog on the laptop destroys it after the hours given
(default 4). `sync` after edits, `tunnel` (9231 → its Chrome, 8031 → its game), `down` when done. Only
`OPENROUTER_API_KEY` is copied to the box's `.env`; tests set the browser's own key themselves.

`PLAYBOX_GEO=ES,DE` looks in other countries (default `US,CA`); `PLAYBOX_NOKEY=1` sends no key to the box.

A second box (`PLAYBOX=<name>`, its own state, `PLAYBOX_CDP`/`PLAYBOX_GAME` for its tunnel's ports) for a
local AI server beside the game, e.g. Strata with Qwen 4 35B A3B at 3 bits on a 24 GB card (2026-12-13):

    PLAYBOX=strata PLAYBOX_DISK=150 PLAYBOX_QUERY='gpu_ram>=24 cpu_ram>=60 disk_space>=150 inet_down>500 gpu_name in [RTX_3090,RTX_4090]' play-box.sh up 4
    # on the box: Strata's control package from its GitHub releases (strata-feed.json names it), then
    #   python3.12 get-pip.py   (its bundled Python had no pip)
    #   python3.12 setup.py --family qwen4-35b-a3b --model UD-IQ3_XXS --context 32768 --yes --no-start --no-browser
    # add "http://localhost:8000" to cors_origins (and "effort": "low") in strata-<model>.json, start run-<model>.sh
    PLAYBOX=strata PLAYBOX_CDP=9241 PLAYBOX_GAME=8041 play-box.sh tunnel
    CDP_PORT=9241 node tools/browser-test/fight-freeze-test.mjs --brain=local --llm-model=qwen4-35b-a3b-ud-iq3_xxs

This is for testing on a rented machine only: the game never installs or recommends a back end (CLAUDE.md).
