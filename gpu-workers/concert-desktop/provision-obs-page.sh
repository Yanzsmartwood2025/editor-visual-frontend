#!/usr/bin/env bash
# Use a Raw GitHub URL pinned to a commit as PROVISIONING_SCRIPT in Vast.
set -Eeuo pipefail
umask 022
(( EUID == 0 )) || { echo 'Provisioning must run as root.' >&2; exit 1; }
[[ "${ENABLE_AUTH:-true}" == true && -z "${AUTH_EXCLUDE:-}" ]] || { echo 'Desktop authentication must stay enabled.' >&2; exit 1; }
[[ "${PROVISIONING_SCRIPT:-}" =~ ^https://raw\.githubusercontent\.com/Yanzsmartwood2025/editor-visual-frontend/([[:xdigit:]]{40})/gpu-workers/concert-desktop/provision-obs-page\.sh$ ]] ||
  { echo 'Set PROVISIONING_SCRIPT to a pinned repository commit.' >&2; exit 1; }
commit="${BASH_REMATCH[1]}"
base="https://raw.githubusercontent.com/Yanzsmartwood2025/editor-visual-frontend/$commit/gpu-workers/concert-desktop"
getent passwd user >/dev/null || { echo 'Vast desktop account user not found.' >&2; exit 1; }
command -v supervisorctl >/dev/null || { echo 'Vast Supervisor is missing.' >&2; exit 1; }
dest=/opt/ajn-concert
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
for f in bootstrap.sh open-obs-concert.sh start-obs-and-page.sh; do
  curl --fail --silent --show-error --proto '=https' --connect-timeout 10 --max-time 30 "$base/$f" -o "$tmp/$f"
  bash -n "$tmp/$f"
done
install -d -m 0755 "$dest" /var/log/portal
# Optional, temporary and authenticated browser route for the paid pilot only.
if [[ -n "${AJN_PILOT_EMAIL:-}" ]]; then
  [[ "${AJN_PILOT_EMAIL}" =~ ^[A-Za-z0-9][A-Za-z0-9._+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}$ ]] ||
    { echo 'A single operator email is required for the temporary tunnel.' >&2; exit 64; }
  [[ "$(uname -m)" == x86_64 ]] || { echo 'Tunnel pilot requires amd64.' >&2; exit 1; }
  # This pilot has its own email-gated tunnel. Do not leave Vast's parallel
  # automatic portal/desktop Quick Tunnels running on this disposable host.
  supervisorctl stop tunnel_manager
  echo 'Vast default tunnel manager stopped for private pilot.' 
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 10 --max-time 60 \
    https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-linux-amd64 -o "$tmp/cloudflared"
  printf '%s  %s\n' 758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2 "$tmp/cloudflared" | sha256sum -c
  curl --fail --silent --show-error --proto '=https' --connect-timeout 10 --max-time 25 "$base/start-protected-tunnel.sh" -o "$tmp/start-protected-tunnel.sh"
  bash -n "$tmp/start-protected-tunnel.sh"
  install -m 0755 "$tmp/cloudflared" "$tmp/start-protected-tunnel.sh" "$dest/"
  # Values passing the exact email regex cannot inject Supervisor syntax.
  cat > "$tmp/ajn-concert-access.conf" <<TUNNEL
[program:ajn-concert-access]
command=/opt/ajn-concert/start-protected-tunnel.sh
user=user
environment=HOME="/home/user",AJN_PILOT_EMAIL="${AJN_PILOT_EMAIL}"
autostart=true
autorestart=false
startretries=0
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/stdout
stdout_logfile_maxbytes=0
redirect_stderr=true
TUNNEL
  install -m 0644 "$tmp/ajn-concert-access.conf" /etc/supervisor/conf.d/ajn-concert-access.conf
  supervisorctl reread
  supervisorctl update ajn-concert-access
fi
bash "$tmp/bootstrap.sh"
install -m 0755 "$tmp/open-obs-concert.sh" "$tmp/start-obs-and-page.sh" "$dest/"
cat > "$tmp/ajn-concert-desktop.conf" <<'CONF'
[program:ajn-concert-desktop]
command=/opt/ajn-concert/start-obs-and-page.sh
user=user
environment=HOME="/home/user"
autostart=true
autorestart=false
startsecs=2
startretries=0
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/stdout
stdout_logfile_maxbytes=0
redirect_stderr=true
CONF
install -d -m 0755 /var/log/portal
install -m 0644 "$tmp/ajn-concert-desktop.conf" /etc/supervisor/conf.d/ajn-concert-desktop.conf
supervisorctl reread
supervisorctl update ajn-concert-desktop
