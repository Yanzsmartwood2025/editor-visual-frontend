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
bash "$tmp/bootstrap.sh"
install -d -m 0755 "$dest"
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
stdout_logfile=/var/log/portal/ajn-concert-desktop.log
stderr_logfile=/var/log/portal/ajn-concert-desktop-error.log
CONF
install -d -m 0755 /var/log/portal
install -m 0644 "$tmp/ajn-concert-desktop.conf" /etc/supervisor/conf.d/ajn-concert-desktop.conf
supervisorctl reread
supervisorctl update ajn-concert-desktop
