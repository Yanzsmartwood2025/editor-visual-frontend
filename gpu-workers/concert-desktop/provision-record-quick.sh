#!/usr/bin/env bash
set -Eeuo pipefail
set +x
umask 022
(( EUID == 0 )) || exit 1
[[ ${ENABLE_AUTH:-true} == true && -z ${AUTH_EXCLUDE:-} ]] || exit 64
[[ ${PROVISIONING_SCRIPT:-} =~ ^https://raw\.githubusercontent\.com/Yanzsmartwood2025/editor-visual-frontend/([0-9a-f]{40})/gpu-workers/concert-desktop/provision-record-quick\.sh$ ]] || exit 64
base="https://raw.githubusercontent.com/Yanzsmartwood2025/editor-visual-frontend/${BASH_REMATCH[1]}/gpu-workers/concert-desktop"
email="${AJN_PILOT_EMAIL:-}"
[[ $email =~ ^[A-Za-z0-9][A-Za-z0-9._+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}$ ]] || exit 64
dest=/opt/ajn-record-concert
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
install -d -m 0755 "$dest" /etc/supervisor/conf.d
for f in start-final-obs.sh record-local.py prepare-obs-scene.py record-quick-gateway.py; do
  curl --proto '=https' --proto-redir '=https' -fSsL --max-time 20 "$base/$f" -o "$tmp/$f"
done
bash -n "$tmp/start-final-obs.sh"
install -m0755 "$tmp/start-final-obs.sh" "$dest/"
install -m0644 "$tmp/"{record-local.py,prepare-obs-scene.py,record-quick-gateway.py} "$dest/"
curl --proto '=https' --proto-redir '=https' -fSsL --connect-timeout 8 --max-time 38 \
  https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-linux-amd64 -o "$tmp/cloudflared"
printf '%s  %s\n' 758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2 "$tmp/cloudflared"|sha256sum -c
install -m0755 "$tmp/cloudflared" "$dest/"
"$dest/cloudflared" tunnel --help | grep -F -- '--allowed-mail' >/dev/null
export DEBIAN_FRONTEND=noninteractive
timeout 100 apt-get -o Acquire::Retries=1 -o Acquire::https::Timeout=12 update -qq
timeout 95 apt-get -o Acquire::Retries=1 -o Acquire::https::Timeout=12 -qq install -y --no-install-recommends python3-aiohttp
python3 -m py_compile "$dest/record-quick-gateway.py"
cat >/etc/supervisor/conf.d/ajn-quick-gateway.conf <<INI
[program:ajn-quick-gateway]
command=/usr/bin/python3 $dest/record-quick-gateway.py
user=user
environment=HOME="/home/user"
autostart=true
autorestart=true
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/stdout
stdout_logfile_maxbytes=0
redirect_stderr=true
INI
cat >/etc/supervisor/conf.d/ajn-quick-private.conf <<INI
[program:ajn-quick-private]
command=$dest/cloudflared tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:16415 --allowed-mail $email
user=user
environment=HOME="/home/user"
autostart=true
autorestart=true
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/stdout
stdout_logfile_maxbytes=0
redirect_stderr=true
INI
reload_only() {
 if [[ -S /var/run/supervisor.sock ]]; then supervisorctl reread; supervisorctl update "$@"; fi
}
reload_only ajn-quick-gateway ajn-quick-private
timeout 150 apt-get -o Acquire::Retries=1 -o Acquire::https::Timeout=12 -qq install -y --no-install-recommends obs-studio xdotool x11-utils pulseaudio-utils ffmpeg python3-websockets
desktop_uid="$(id -u user)"
cat >/etc/supervisor/conf.d/ajn-private-obs.conf <<INI
[program:ajn-private-obs]
command=/bin/bash -c 'for n in {1..55}; do xdpyinfo >/dev/null 2>&1 && pactl info >/dev/null 2>&1 && exec $dest/start-final-obs.sh; sleep 1; done; exit 1'
user=user
environment=HOME="/home/user",DISPLAY=":20",XDG_RUNTIME_DIR="/run/user/${desktop_uid}",PULSE_SERVER="unix:/run/user/${desktop_uid}/pulse/native"
startsecs=8
startretries=4
autostart=true
autorestart=true
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/stdout
stdout_logfile_maxbytes=0
redirect_stderr=true
INI
reload_only ajn-private-obs
