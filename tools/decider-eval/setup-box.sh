# setup-box.sh: on a rented box (48 GB card, 170 GB disk): the environments and the models of run.py. Piped to it by ssh; logs in /root/dec/*.log
set -u; mkdir -p /root/dec && cd /root/dec; nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader; df -h /root | tail -1
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh >/dev/null 2>&1; export PATH=$HOME/.local/bin:$PATH
[ -d lightdecision-1 ] || git clone -q --depth 1 https://github.com/LightDecision/lightdecision-1
E1='uv venv -q --python 3.12 a && uv pip install -q -p a/bin/python "torch==2.11.*" torchvision transformers==5.12.1 fla-core==0.5.2 pillow accelerate peft huggingface-hub safetensors numpy && uv pip install -q -p a/bin/python --no-deps -e lightdecision-1 && echo env-a ok'
E2='uv venv -q --python 3.12 v && uv pip install -q -p v/bin/python vllm==0.29.0 fastapi "uvicorn[standard]" jinja2 huggingface_hub pillow && uv pip install -q -p v/bin/python --no-deps "decider-ai>=1.10.0" && echo env-v ok'
E3='uv venv -q --python 3.12 m && uv pip install -q -p m/bin/python torch "transformers>=5" flash-linear-attention "decider-ai>=1.10.0" fastapi "uvicorn[standard]" pillow torchvision && echo env-m ok'
for i in 1 2 3; do e=E$i; setsid -f bash -c "cd /root/dec; ${!e}" > env$i.log 2>&1; done
setsid -f bash -c 'cd /root/dec; export HF_HUB_ENABLE_HF_TRANSFER=0; for m in Qwen/Qwen3.5-4B shenjunhao/lightdecision-1-4b perplexity-ai/pplx-decider-flash-v1.3 Mapika/decider-4b Qwen/Qwen3.5-9B Mapika/decider-12b-vision; do uvx -q --from huggingface_hub hf download $m --exclude "locate-span/*" >/dev/null 2>>dl.err && echo "got $m $(date +%T)"; done; uvx -q --from huggingface_hub hf download autotrust/JEV-9B --include "vl/*" --local-dir JEV-9B >/dev/null && echo got jev; echo all-done' > dl.log 2>&1
echo started
