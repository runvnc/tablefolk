#!/bin/bash
# llama-box.sh: on a rented box, llama.cpp's release build, the decision model and a chat model beside it, both on :9931 (run it there: play-box.sh ssh 'bash -s' < this)
CHAT=${CHAT:-unsloth/Qwen3.5-4B-GGUF:Q4_K_M}
B=b13638 L=/root/dec/llama; mkdir -p $L; cd $L
if [ ! -x $L/llama-$B/llama ]; then
  for f in llama-$B-bin-ubuntu-cuda-12.8-x64 cudart-llama-$B-bin-ubuntu-cuda-12.8-x64; do (curl -sL -o $f.tgz https://github.com/ggml-org/llama.cpp/releases/download/$B/$f.tar.gz; case $f in cudart*) mkdir -p $f; tar xzf $f.tgz -C $f;; *) tar xzf $f.tgz;; esac) & done; wait
fi
CU=$(dirname "$(find $L -name 'libcublas.so*' | head -1)")   # (wherever the archive put it)
printf '#!/bin/bash\nexport LD_LIBRARY_PATH=%s\nexec %s "$@"\n' "$L/llama-$B:$CU" "$L/llama-$B/llama" > /usr/local/bin/llama; chmod +x /usr/local/bin/llama; llama --version 2>&1 | head -2
# (llama.cpp keeps one background server for every model started this way: one port)
llama service stop 2>&1 | tail -1; sleep 1
(setsid llama serve -hf fxoz/pplx-decider-flash-v1.3-GGUF -np 1 -c 8192 -b 4096 -ub 4096 > /root/dec/s-dec.log 2>&1 < /dev/null &); sleep 3
(setsid llama serve -hf $CHAT -c 8192 -np 1 > /root/dec/s-chat.log 2>&1 < /dev/null &)
for i in $(seq 1 100); do n=$(curl -s -m 2 localhost:9931/v1/models | grep -o '"value":"loaded"' | wc -l); [ "$n" -ge 2 ] && break; sleep 3; done
curl -s localhost:9931/v1/models | python3 -c 'import json,sys;[print(m["id"],m.get("status",{}).get("value")) for m in json.load(sys.stdin)["data"]]'; nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader
