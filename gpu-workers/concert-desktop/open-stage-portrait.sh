#!/usr/bin/env bash
# Launch the normal practice stage (never the production concert) in portrait.
set -euo pipefail
if (( EUID == 0 )); then
  printf '%s\n' 'Open the stage from the unprivileged desktop session.' >&2
  exit 1
fi
command -v google-chrome-stable >/dev/null || { printf '%s\n' 'Chrome is missing from the desktop template.' >&2; exit 1; }
if [[ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
  printf '%s\n' 'Open this shortcut from inside the remote desktop.' >&2
  exit 1
fi
# Do not rotate or resize the user's whole desktop. Let its window manager
# place this dedicated stage window; OBS/output stays 9:16 independently.
exec google-chrome-stable --app=https://aria-llm.vercel.app/studio/ensayo-80s \
  --window-position=0,0 --window-size=720,1280
