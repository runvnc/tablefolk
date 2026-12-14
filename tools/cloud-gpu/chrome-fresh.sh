# chrome-fresh.sh (run on the box through 'bash -s'): Chrome with an empty profile, as a first-time player's
# (no HTTP or shader cache). Sent on stdin: a pkill pattern on the ssh command line would kill that shell too.
pkill -f remote-debugging-port=9223; for i in $(seq 1 20); do pgrep -f remote-debugging-port=9223 >/dev/null || break; sleep 1; done; pkill -9 -f remote-debugging-port=9223; sleep 1
rm -rf /root/tf-chrome
setsid -f google-chrome --headless=new --no-sandbox --user-data-dir=/root/tf-chrome --remote-debugging-port=9223 --no-first-run --no-default-browser-check --mute-audio --window-size=1280,800 --enable-unsafe-webgpu --use-angle=vulkan --enable-features=Vulkan --disable-vulkan-surface --ignore-gpu-blocklist --enable-dawn-features=allow_unsafe_apis,disable_adapter_blocklist,vulkan_enable_f16_on_nvidia about:blank > /root/chrome.log 2>&1 < /dev/null
sleep 3; curl -s localhost:9223/json/version | grep -c Browser
