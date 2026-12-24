#!/usr/bin/env bash
set -euo pipefail
umask 077
# s6 receives a copy of the original environment. Refuse unknown paths.
d="${AJN_NATIVE_STATE:-}"
[[ "$d" == /tmp/ajn-native.* && -d "$d" && ! -L "$d" && "$(stat -c %u "$d")" == 1000 ]] || exit 64
deadline=$(cat "$d/deadline")
[[ "$deadline" =~ ^[0-9]{10}$ ]] || exit 64
# Stop restart loops; s6 can restart this process but will never recreate a lease.
if [[ -e "$d/tunnel-started" ]]; then
  sleep 86400; exit 0
fi
if [[ "$(cat "$d/cpu")" == 1 ]]; then
  echo AJN_NATIVE_CPU_MODE_NO_TUNNEL
  sleep 86400; exit 0
fi
rxmax=$(cat "$d/rx");txmax=$(cat "$d/tx")
counters(){ awk -F'[: ]+' 'NR>2 && $2!="lo"{rx+=$3;tx+=$11} END{printf "%.0f %.0f\n",rx,tx}' /proc/net/dev; }
read -r rx0 tx0 < <(counters)
limited(){ read -r rx tx < <(counters); (( $(date +%s)>=deadline || rx<rx0 || tx<tx0 || rx-rx0>=rxmax || tx-tx0>=txmax )); }
while ! limited; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:8080/ || true)
  [[ "$code" == 401 ]] && break
  sleep 2
done
if limited; then echo AJN_NATIVE_LIMIT; sleep 86400; exit 0; fi
timeout 15 nvidia-smi -L >"$d/nvidia.log" || { echo AJN_NATIVE_GPU_FAILED; sleep 86400; exit 0; }
timeout 20 vulkaninfo --summary >"$d/vulkan.log" 2>&1 || { echo AJN_NATIVE_VULKAN_FAILED; sleep 86400; exit 0; }
grep -Eq 'deviceName[[:space:]]*=[[:space:]]*NVIDIA' "$d/vulkan.log" || { echo AJN_NATIVE_VULKAN_NOT_NVIDIA; sleep 86400; exit 0; }
timeout 20 ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc2=size=1280x720:rate=30 -frames:v 60 -an -c:v h264_nvenc -f null - >"$d/nvenc.log" 2>&1 || { echo AJN_NATIVE_NVENC_FAILED; sleep 86400; exit 0; }
if limited; then echo AJN_NATIVE_LIMIT; sleep 86400; exit 0; fi
touch "$d/tunnel-started"
echo AJN_NATIVE_GPU_AND_AUTH_READY
cloudflared tunnel --no-autoupdate run --token-file "$d/tunnel-token" >"$d/tunnel.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; rm -f "$d/tunnel-token"' EXIT INT TERM
while kill -0 "$pid" 2>/dev/null && ! limited; do sleep 2; done
echo AJN_NATIVE_TUNNEL_STOPPED
# Provider watchdog must independently destroy the rented instance.
