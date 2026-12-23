#!/bin/bash
# llama-box.sh: on a rented box, llama.cpp's release build, the decision model on :9931 and a chat model beside it on :9932 (run it there: play-box.sh ssh 'bash -s' < this)
CHAT=${CHAT:-unsloth/Qwen3.5-9B-GGUF:Q4_K_M}
B=b13638 L=/root/dec/llama; mkdir -p $L; cd $L
if [ ! -x $L/llama-$B/llama ]; then
  for f in llama-$B-bin-ubuntu-cuda-12.8-x64 cudart-llama-$B-bin-ubuntu-cuda-12.8-x64; do (curl -sL -o $f.tgz https://github.com/ggml-org/llama.cpp/releases/download/$B/$f.tar.gz; case $f in cudart*) mkdir -p $f; tar xzf $f.tgz -C $f;; *) tar xzf $f.tgz;; esac) & done; wait
fi
printf '#!/bin/bash\nexport LD_LIBRARY_PATH=%s\nexec %s "$@"\n' "$L/llama-$B:$L/cudart-llama-$B-bin-ubuntu-cuda-12.8-x64" "$L/llama-$B/llama" > /usr/local/bin/llama; chmod +x /usr/local/bin/llama; llama --version 2>&1 | head -2
(setsid llama serve -hf fxoz/pplx-decider-flash-v1.3-GGUF -np 1 -c 8192 -b 4096 -ub 4096 --port 9931 > /root/dec/s-dec.log 2>&1 < /dev/null &)
(setsid llama serve -hf $CHAT -c 16384 -np 2 --port 9932 > /root/dec/s-chat.log 2>&1 < /dev/null &)
for i in $(seq 1 80); do a=$(curl -s -m 2 localhost:9931/v1/models | head -c 200); b=$(curl -s -m 2 localhost:9932/v1/models | head -c 200); [ -n "$a" ] && [ -n "$b" ] && break; sleep 3; done
echo "dec: $a"; echo "chat: $b"; nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader
