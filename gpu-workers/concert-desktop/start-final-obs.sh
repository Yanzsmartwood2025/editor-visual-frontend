#!/usr/bin/env bash
# Isolated OBS proof. Never starts recording or broadcasting on its own.
set -Eeuo pipefail
umask 077
deps=(obs google-chrome-stable xdotool xprop pactl python3 openssl ffmpeg vglrun glxinfo)
for bin in "${deps[@]}"; do command -v "$bin" >/dev/null || { echo "Falta $bin" >&2; exit 2; }; done
if [[ ${1:-} == --check ]]; then exit 0; fi
if ((EUID==0)) || [[ -z ${DISPLAY:-} || $# != 0 ]]; then
  echo 'Abre la prueba como el usuario gráfico de X11.' >&2
  exit 2
fi
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
runtime="$(mktemp -d -t nayla-obs-private.XXXXXXXX)"
# Keep the dedicated browser profile and finished output on this rental only.
# A service restart must not erase the operator's session or a finished clip.
session_dir="$HOME/.local/state/ajn-record-concert"
install -d -m 0700 "$session_dir" "$session_dir/chrome" "$session_dir/out"
chrome='' obs_pid='' recorder='' sink='' mirror=''
cleanup(){
  for pid in "$recorder" "$obs_pid" "$chrome"; do
    if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  done
  if [[ -n $mirror ]]; then pactl unload-module "$mirror" >/dev/null 2>&1 || true; fi
  if [[ -n $sink ]]; then pactl unload-module "$sink" >/dev/null 2>&1 || true; fi
  # Keep downloaded recordings outside this temporary configuration directory.
  rm -rf -- "$runtime"
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
if pactl list short sinks | awk '{print $2}' | grep -Fxq ajn_concert; then
  echo 'Ya existe una sesión de audio AJN; no se modificó.' >&2
  exit 1
fi
output="$(pactl get-default-sink)"
sink="$(pactl load-module module-null-sink sink_name=ajn_concert format=s16le rate=48000 channels=2)"
[[ $sink =~ ^[0-9]+$ ]] || exit 1
pactl list short sources | awk '{print $2}' | grep -Fxq ajn_concert.monitor
if [[ -n $output && $output != ajn_concert ]]; then mirror="$(pactl load-module module-loopback source=ajn_concert.monitor sink="$output" latency_msec=75)" || true; fi
export VGL_DISPLAY=${VGL_DISPLAY:-egl}
renderer="$(timeout 7 vglrun glxinfo -B 2>/dev/null | awk '/OpenGL renderer string:/ { print; exit }' || true)"
[[ "$renderer" == *NVIDIA* && "$renderer" != *llvmpipe* && "$renderer" != *SwiftShader* ]] || { echo 'La aceleración NVIDIA no está lista.' >&2; exit 4; }
echo "$renderer"
PULSE_SINK=ajn_concert vglrun google-chrome-stable --user-data-dir="$session_dir/chrome" \
  --no-first-run --no-default-browser-check --app=https://aria-llm.vercel.app/studio/ensayo-80s \
  --window-position=0,0 --window-size=720,1280 &
chrome=$!
window=''
for ((n=0;n<40;n++)); do
  kill -0 "$chrome" 2>/dev/null || { echo 'El Chrome de la sesión se cerró.' >&2; exit 1; }
  mapfile -t windows < <(xdotool search --onlyvisible --pid "$chrome" 2>/dev/null || true)
  if ((${#windows[@]} == 1)); then window="${windows[0]}"; break; fi
  sleep .5
done
[[ $window =~ ^[0-9]+$ ]] || { echo 'No encontré una ventana inequívoca para capturar.' >&2; exit 1; }
title="$(xdotool getwindowname "$window")"
klass="$(xprop -id "$window" -notype WM_CLASS | python3 -c 'import csv,sys; row=sys.stdin.read().strip().split("=",1)[1].strip(); print(next(csv.reader([row],skipinitialspace=True))[0])')"

# A fresh configuration has no stream keys or destinations and doesn't touch the operator's settings.
export XDG_CONFIG_HOME="$runtime/config"
export XDG_CACHE_HOME="$runtime/cache"
profile="$XDG_CONFIG_HOME/obs-studio/basic/profiles/AJN-Concierto"
mkdir -p "$profile"
cat > "$profile/basic.ini" <<INI
[General]
Name=AJN Concierto Vertical

[Video]
BaseCX=720
BaseCY=1280
OutputCX=720
OutputCY=1280
FPSType=0
FPSCommon=30

[Audio]
SampleRate=48000
ChannelSetup=Stereo

[Output]
Mode=Simple

[SimpleOutput]
FilePath=$session_dir/out
RecFormat2=mkv
RecQuality=Stream
StreamEncoder=x264
INI
collection="$(python3 "$here/prepare-obs-scene.py" --window-id "$window" --window-title "$title" --window-class "$klass" \
  --monitor ajn_concert.monitor --directory "$XDG_CONFIG_HOME/obs-studio/basic/scenes")"
export AJN_RECORD_DIR="$session_dir/out"
export AJN_OBS_LOCAL_PASSWORD="$(openssl rand -hex 24)"
mkdir -p "$XDG_CONFIG_HOME/obs-studio/plugin_config/obs-websocket"
python3 - <<'PLUGIN'
import json, os, pathlib
target=pathlib.Path(os.environ["XDG_CONFIG_HOME"])/"obs-studio/plugin_config/obs-websocket/config.json"
target.write_text(json.dumps({"first_load":False,"server_enabled":True,"server_port":4455,
    "auth_required":True,"server_password":os.environ["AJN_OBS_LOCAL_PASSWORD"]}))
PLUGIN
python3 "$here/record-local.py" &
recorder=$!
obs --profile 'AJN Concierto Vertical' --collection "$collection" --disable-shutdown-check &

obs_pid=$!
wait -n "$chrome" "$obs_pid" "$recorder"
