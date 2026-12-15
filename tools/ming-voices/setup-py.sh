set -e
cd /root
[ -d ming ] || git clone -q --depth 1 https://github.com/inclusionAI/Ming-3.0-tts.git ming
python3 -m venv /root/mv >/dev/null 2>&1 || { apt-get install -y -qq python3-venv >/dev/null; python3 -m venv /root/mv; }
/root/mv/bin/pip install -q -r ming/requirements.txt 2>&1 | tail -2
/root/mv/bin/pip install -q -U "huggingface_hub[cli]" hf_transfer 2>&1 | tail -1
HF_HUB_ENABLE_HF_TRANSFER=1 /root/mv/bin/hf download inclusionAI/Ming-3.0-tts-0.5B --local-dir /root/ming05 > /root/hf.log 2>&1
ls /root/ming05 | head -30
