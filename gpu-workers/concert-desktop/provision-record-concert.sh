#!/usr/bin/env bash
set -Eeuo pipefail
set +x
umask 022
(( EUID == 0 )) || exit 1
[[ "${ENABLE_AUTH:-true}" == true && -z "${AUTH_EXCLUDE:-}" ]] || exit 64
[[ "${PROVISIONING_SCRIPT:-}" =~ ^https://raw\.githubusercontent\.com/Yanzsmartwood2025/editor-visual-frontend/([0-9a-f]{40})/gpu-workers/concert-desktop/provision-record-concert\.sh$ ]] || exit 64
base="https://raw.githubusercontent.com/Yanzsmartwood2025/editor-visual-frontend/${BASH_REMATCH[1]}/gpu-workers/concert-desktop"
ticket=${AJN_PILOT_TICKET:-}
unset AJN_PILOT_TICKET
[[ $ticket =~ ^[0-9a-f]{64}$ ]] || exit 64
dest=/opt/ajn-record-concert
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
install -d -m 0755 "$dest" /var/log/portal /etc/supervisor/conf.d
for f in start-final-obs.sh record-local.py prepare-obs-scene.py; do
  curl --proto '=https' --proto-redir '=https' -fSsL --max-time 28 "$base/$f" -o "$tmp/$f"
done
bash -n "$tmp/start-final-obs.sh"
install -m 0755 "$tmp/start-final-obs.sh" "$dest/"
install -m 0644 "$tmp/"{record-local.py,prepare-obs-scene.py} "$dest/"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 8 --max-time 45 \
  https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-linux-amd64 -o "$tmp/cloudflared"
printf '%s  %s\n' 758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2 "$tmp/cloudflared"|sha256sum -c
install -m 0755 "$tmp/cloudflared" "$dest/"
# Temporary token for this tunnel only. Do not log or include it in supervisor config.
chmod 700 "$tmp"
curl --proto '=https' -fSs --max-time 20 -X POST \
  -H "Authorization: Bearer $ticket" https://ajn-final-bootstrap.jusntrader38.workers.dev/bootstrap -o "$tmp/token"
unset ticket
if ! grep -Eq '^[A-Za-z0-9+/=_-]{100,2048}$' "$tmp/token"; then exit 1; fi
install -m 0600 "$tmp/token" "$dest/token"
printf 'ingress:\n  - service: http_status:404\n' > "$dest/tunnel.yml"
cat > /etc/supervisor/conf.d/ajn-private-vpc.conf <<'INI'
[program:ajn-private-vpc]
; QUIC timed out on the Vast pilot. Use the supported TCP transport directly.
command=/opt/ajn-record-concert/cloudflared tunnel --config /opt/ajn-record-concert/tunnel.yml --protocol http2 --metrics 127.0.0.1:20241 --no-autoupdate --loglevel info run --token-file /opt/ajn-record-concert/token
startsecs=5
startretries=6
user=root
autostart=true
autorestart=true
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/stdout
stdout_logfile_maxbytes=0
redirect_stderr=true
INI
# Register the tunnel independently of OBS: an apt or browser failure must not
# block the recovery channel. If this hook ran before Supervisor started, it
# will discover these files during its regular boot.
load_concert_service() {
  if [[ -S /var/run/supervisor.sock ]]; then
    supervisorctl reread
    supervisorctl update "$1"
  fi
}
load_concert_service ajn-private-vpc
export DEBIAN_FRONTEND=noninteractive
timeout 100 apt-get -o Acquire::Retries=1 -o Acquire::https::Timeout=12 update -qq
timeout 150 apt-get -o Acquire::Retries=1 -o Acquire::https::Timeout=12 -qq install -y --no-install-recommends \
  obs-studio xdotool x11-utils pulseaudio-utils ffmpeg python3-websockets
# Desktop display in the Vast Linux container. Wait for X11 before starting Chrome.
desktop_uid="$(id -u user)"
cat > /etc/supervisor/conf.d/ajn-private-obs.conf <<INI
[program:ajn-private-obs]
command=/bin/bash -c 'for n in {1..55}; do xdpyinfo >/dev/null 2>&1 && pactl info >/dev/null 2>&1 && exec /opt/ajn-record-concert/start-final-obs.sh; sleep 1; done; exit 1'
startsecs=8
startretries=4
user=user
environment=HOME="/home/user",DISPLAY=":20",XDG_RUNTIME_DIR="/run/user/${desktop_uid}",PULSE_SERVER="unix:/run/user/${desktop_uid}/pulse/native"
autostart=true
autorestart=true
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/stdout
stdout_logfile_maxbytes=0
redirect_stderr=true
INI
load_concert_service ajn-private-obs
