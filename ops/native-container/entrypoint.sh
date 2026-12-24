#!/usr/bin/env bash
set -euo pipefail
umask 077
AJN_CPU_SMOKE="${AJN_CPU_SMOKE:-0}"
[[ "$(id -u)" == 1000 && -x /etc/container-entrypoint.sh ]] || exit 64
[[ "${AJN_GAME_APP_ID:-0}" == 0 ]] || exit 64
[[ "${AJN_CPU_SMOKE:-0}" == 0 || "${AJN_CPU_SMOKE:-0}" == 1 ]] || exit 64
[[ "${AJN_LEASE_PASSWORD:-}" =~ ^[A-Za-z0-9_-]{24,96}$ ]] || exit 64
[[ "${AJN_LEASE_SECONDS:-}" =~ ^[0-9]{2,4}$ ]] && (( AJN_LEASE_SECONDS >= 60 && AJN_LEASE_SECONDS <= 1200 )) || exit 64
[[ $(df -B1 --output=size /dev/shm | tail -1) -ge 2147483648 ]] || exit 64
# Directory owned by the single-use user only. GPU pilot is owner-only;
# a separate service identity is required before any public customer rollout.
d=$(mktemp -d /tmp/ajn-native.XXXXXXXX)
chmod 0700 "$d"
printf '%s\n' "$(( $(date +%s) + AJN_LEASE_SECONDS ))" > "$d/deadline"
printf '%s\n' "$AJN_CPU_SMOKE" > "$d/cpu"
if [[ "$AJN_CPU_SMOKE" == 1 ]]; then
  [[ -z "${AJN_LEASE_TUNNEL_TOKEN:-}" ]] || exit 64
else
  [[ "${AJN_LEASE_TUNNEL_TOKEN:-}" =~ ^[A-Za-z0-9_+/=-]{32,8192}$ ]] || exit 64
  [[ "${AJN_RX_LIMIT_BYTES:-}" =~ ^[0-9]{10,11}$ && "${AJN_TX_LIMIT_BYTES:-}" =~ ^[0-9]{10,11}$ ]] || exit 64
  (( AJN_RX_LIMIT_BYTES>=1000000000 && AJN_RX_LIMIT_BYTES<=10000000000 && AJN_TX_LIMIT_BYTES>=1000000000 && AJN_TX_LIMIT_BYTES<=3000000000 )) || exit 64
  printf '%s\n' "$AJN_LEASE_TUNNEL_TOKEN" > "$d/tunnel-token"
  printf '%s\n' "$AJN_RX_LIMIT_BYTES" > "$d/rx"
  printf '%s\n' "$AJN_TX_LIMIT_BYTES" > "$d/tx"
fi
export AJN_NATIVE_STATE="$d"
export PASSWD="$AJN_LEASE_PASSWORD"
export SELKIES_BASIC_AUTH_USER=nayla-pilot SELKIES_BASIC_AUTH_PASSWORD="$AJN_LEASE_PASSWORD"
unset AJN_LEASE_PASSWORD AJN_LEASE_TUNNEL_TOKEN
export SELKIES_ENABLE_BASIC_AUTH=true SELKIES_ENABLE_HTTPS=false SELKIES_MODE=websockets
export SELKIES_COMMAND_ENABLED=false SELKIES_ENABLE_CLIPBOARD=false SELKIES_FILE_TRANSFERS=none
export SELKIES_UI_SIDEBAR_SHOW_FILES=false DISPLAY_SIZEW=1280 DISPLAY_SIZEH=720 DISPLAY_REFRESH=60
# Preserve native entrypoint; never inject SSH, do not expose ports publicly.
exec /etc/container-entrypoint.sh
