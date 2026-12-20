#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if (( EUID == 0 )); then
  printf '%s\n' 'Use the unprivileged Vast desktop user.' >&2
  exit 1
fi

# Vast supplies DISPLAY, audio, and its remote desktop login. Fail closed if
# there is no desktop rather than starting a separate, unauthenticated one.
[[ -n "${DISPLAY:-}" ]] || { echo 'Vast did not provide DISPLAY.' >&2; exit 1; }
if command -v xdpyinfo >/dev/null; then
  for ((i=0;i<40;i++)); do
    if xdpyinfo >/dev/null 2>&1; then break; fi
    sleep 1
  done
  xdpyinfo >/dev/null 2>&1 || { echo 'Vast desktop is not ready.' >&2; exit 1; }
fi
for cmd in google-chrome-stable obs; do
  command -v "$cmd" >/dev/null || { echo "$cmd is missing." >&2; exit 1; }
done
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Open as an app window without changing the user's primary Chrome profile.
# No stream key, remote WebSocket control, schedules, or automatic broadcast.
case "${AJN_STAGE_MODE:-practice}" in
  practice) stage=https://aria-llm.vercel.app/studio/ensayo-80s ;;
  concert) stage=https://aria-llm.vercel.app/studio/concert ;;
  *) printf '%s\n' 'AJN_STAGE_MODE must be practice or concert.' >&2; exit 64 ;;
esac

profile="${XDG_CONFIG_HOME:-$HOME/.config}/ajn-concert-chrome"
mkdir -p "$profile"
google-chrome-stable --user-data-dir="$profile" --no-first-run --no-default-browser-check \
  --app="$stage" --window-position=0,0 --window-size=720,1280 &
chrome_pid=$!
bash "$here/open-obs-concert.sh" &
obs_pid=$!
cleanup(){
  # Only the two processes started by this template, never another user app.
  kill "$chrome_pid" "$obs_pid" 2>/dev/null || true
  wait "$chrome_pid" "$obs_pid" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 0' TERM INT
wait -n "$chrome_pid" "$obs_pid"
