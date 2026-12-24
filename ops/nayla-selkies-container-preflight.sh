#!/usr/bin/env bash
# Diagnostic only. Vast ssh_proxy launches this via onstart, retaining the
# image's real entrypoint explicitly. Never put a game order into this path.
set -euo pipefail
umask 077
[[ "$(id -u)" == 1000 && "$(uname -m)" == x86_64 ]] || { echo AJN_NATIVE_ROOTLESS_USER_REQUIRED; exit 1; }
[[ -x /etc/container-entrypoint.sh ]] || { echo AJN_NATIVE_ENTRYPOINT_MISSING; exit 1; }
[[ "${AJN_GAME_APP_ID:-0}" == 0 ]] || { echo AJN_DIAGNOSTIC_ONLY; exit 1; }
[[ "${AJN_LEASE_SECONDS:-}" =~ ^[0-9]{2,4}$ ]] && (( AJN_LEASE_SECONDS >= 60 && AJN_LEASE_SECONDS <= 1200 )) || exit 1
[[ "${AJN_LEASE_PASSWORD:-}" =~ ^[A-Za-z0-9_-]{24,96}$ ]] || exit 1
[[ "${AJN_LEASE_TUNNEL_TOKEN:-}" =~ ^[A-Za-z0-9_+/=-]{32,8192}$ ]] || exit 1
[[ "${AJN_RX_LIMIT_BYTES:-}" =~ ^[0-9]{10,11}$ ]] && [[ "${AJN_TX_LIMIT_BYTES:-}" =~ ^[0-9]{10,11}$ ]] || exit 1
(( AJN_RX_LIMIT_BYTES>=1000000000 && AJN_RX_LIMIT_BYTES<=10000000000 && AJN_TX_LIMIT_BYTES>=1000000000 && AJN_TX_LIMIT_BYTES<=3000000000 )) || exit 1
d=$(mktemp -d /tmp/ajn-container-preflight.XXXXXXXX)
chmod 0700 "$d"
printf '%s\n' "$AJN_LEASE_TUNNEL_TOKEN" > "$d/tunnel-token"
unset AJN_LEASE_TUNNEL_TOKEN
deadline=$(( $(date +%s) + AJN_LEASE_SECONDS ))
printf '%s\n' "$deadline" > "$d/deadline"
# No -p requested by the broker; no publicly mapped desktop port.
export PASSWD="$AJN_LEASE_PASSWORD" SELKIES_ENABLE_BASIC_AUTH=true
export SELKIES_BASIC_AUTH_USER=nayla-pilot SELKIES_BASIC_AUTH_PASSWORD="$AJN_LEASE_PASSWORD"
export SELKIES_MODE=websockets SELKIES_ENABLE_HTTPS=false SELKIES_COMMAND_ENABLED=false
export SELKIES_ENABLE_CLIPBOARD=false SELKIES_FILE_TRANSFERS=none SELKIES_UI_SIDEBAR_SHOW_FILES=false
export DISPLAY_SIZEW=1280 DISPLAY_SIZEH=720 DISPLAY_REFRESH=60
unset AJN_LEASE_PASSWORD
cleanup(){
  [[ -z "${budget_pid:-}" ]] || kill "$budget_pid" 2>/dev/null || true
  [[ -z "${tunnel_pid:-}" ]] || kill "$tunnel_pid" 2>/dev/null || true
  [[ -z "${desktop_pid:-}" ]] || kill "$desktop_pid" 2>/dev/null || true
  rm -f -- "$d/tunnel-token"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
# Stop this diagnostic if traffic exceeds its budget; provider-level watchdog
# remains independently responsible for destroying the instance.
counters(){ awk -F'[: ]+' 'NR>2 && $2!="lo"{rx+=$3;tx+=$11} END{printf "%.0f %.0f\n",rx,tx}' /proc/net/dev; }
read -r rx0 tx0 < <(counters)
parent=$$
(
  while sleep 2; do
    read -r rx tx < <(counters)
    if (( $(date +%s) >= deadline || rx<rx0 || tx<tx0 || rx-rx0>=AJN_RX_LIMIT_BYTES || tx-tx0>=AJN_TX_LIMIT_BYTES )); then
      echo AJN_GUEST_LIMIT_REACHED
      kill -TERM "$parent" 2>/dev/null || true
      exit
    fi
  done
) &
budget_pid=$!

# Shared memory and GPU visibility before any heavy operation.
[[ $(df -B1 --output=size /dev/shm | tail -1) -ge 2147483648 ]] || { echo AJN_SHM_INSUFFICIENT; exit 1; }
timeout 15 nvidia-smi -L >"$d/gpu.log" || { echo AJN_GPU_NOT_VISIBLE; exit 1; }
# Existing image is not modified; fetch only required diagnostic tools from signed package repositories.
if ! command -v cloudflared >/dev/null; then
  k=$(mktemp)
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 30 https://pkg.cloudflare.com/cloudflare-main.gpg -o "$k"
  printf '%s  %s\n' '98e9fc5b108bba854f03021a8ac38a5cbb01c32cb723c37433967c0d5d3db763' "$k" | sha256sum --check --status
  sudo -n install -m 0644 "$k" /usr/share/keyrings/ajn-cloudflare-main.gpg
  rm -f -- "$k"
  printf '%s\n' 'deb [signed-by=/usr/share/keyrings/ajn-cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo -n tee /etc/apt/sources.list.d/ajn-cloudflared.list >/dev/null
fi
timeout 90 sudo -n apt-get -o Acquire::Retries=1 update -qq
timeout 120 sudo -n apt-get -y --no-install-recommends -o Acquire::Retries=1 install cloudflared vulkan-tools ffmpeg
# Native s6 desktop starts; do not simulate GPU readiness with the API state.
# No Steam command, no game install or approval endpoint.
echo AJN_NATIVE_DESKTOP_STARTING
/etc/container-entrypoint.sh >"$d/desktop.log" 2>&1 &
desktop_pid=$!
ready=0
while (( $(date +%s) < deadline )); do
  kill -0 "$desktop_pid" 2>/dev/null || { echo AJN_NATIVE_DESKTOP_EXITED; exit 1; }
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:8080/ || true)
  # Only handoff through Cloudflare if the origin itself requires authentication.
  if [[ "$code" == 401 ]]; then ready=1; break; fi
  sleep 2
done
(( ready==1 )) || { echo AJN_DESKTOP_NOT_AUTHENTICATED_READY; exit 1; }
timeout 20 vulkaninfo --summary >"$d/vulkan.log" 2>&1
grep -Eq 'deviceName[[:space:]]*=[[:space:]]*NVIDIA' "$d/vulkan.log" || { echo AJN_VULKAN_NOT_NVIDIA; exit 1; }
timeout 20 ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc2=size=1280x720:rate=30 -frames:v 60 -an -c:v h264_nvenc -f null - >"$d/nvenc.log" 2>&1 || { echo AJN_NVENC_FAILED; exit 1; }
echo AJN_ORIGIN_HARDWARE_AND_AUTH_READY
cloudflared tunnel --no-autoupdate run --token-file "$d/tunnel-token" >"$d/tunnel.log" 2>&1 &
tunnel_pid=$!
while (( $(date +%s) < deadline )); do
  kill -0 "$desktop_pid" && kill -0 "$tunnel_pid" || exit 1
  sleep 2
done
# External provider watchdog destroys the paid instance even if this exits early.
echo AJN_GUEST_DEADLINE
