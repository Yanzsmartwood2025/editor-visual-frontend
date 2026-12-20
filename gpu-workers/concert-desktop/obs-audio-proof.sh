#!/usr/bin/env bash
# Short private OBS diagnostic: synthetic tones, no external destination or accounts.
set -Eeuo pipefail
umask 077
set +x
if ((EUID==0)); then
  [[ ${1:-} =~ ^[0-9a-f]{40}$ ]] || { echo 'Use a verified source commit.' >&2; exit 64; }
  id user >/dev/null
  for p in obs Xvfb pulseaudio paplay pactl ffmpeg ffprobe xdotool xmessage xauth openbox; do
    if ! command -v "$p" >/dev/null; then
      export DEBIAN_FRONTEND=noninteractive
      timeout 100 apt-get -o Acquire::Retries=1 -o Acquire::https::Timeout=12 update -qq
      timeout 160 apt-get -o Acquire::Retries=1 -o Acquire::https::Timeout=12 -qq install -y --no-install-recommends \
        obs-studio xvfb pulseaudio pulseaudio-utils ffmpeg xdotool x11-utils xauth openbox
      break
    fi
  done
  work=$(mktemp -d /tmp/nayla-audio-proof.XXXXXXXX)
  trap 'rm -rf -- "$work"' EXIT
  commit="$1"
  base="https://raw.githubusercontent.com/Yanzsmartwood2025/editor-visual-frontend/$commit/gpu-workers/concert-desktop"
  curl --proto '=https' --proto-redir '=https' -fSsL --max-time 30 "$base/obs-audio-proof.sh" -o "$work/proof.sh"
  curl --proto '=https' --proto-redir '=https' -fSsL --max-time 30 "$base/prepare-obs-scene.py" -o "$work/scene.py"
  chown -R user "$work"
  timeout --kill-after=8s 85s runuser -u user -- bash "$work/proof.sh" "$work"
  exit
fi

work="${1:?path to scratch directory}"
[[ $work == /tmp/nayla-audio-proof.* && -O $work ]] || exit 64
export HOME="$work" XDG_CONFIG_HOME="$work/cfg" XDG_RUNTIME_DIR="$work/run"
export DISPLAY=:94 XAUTHORITY="$work/Xauthority" PULSE_SERVER="unix:$work/run/pulse.sock"
mkdir -p "$work"/{out,run} "$XDG_CONFIG_HOME/obs-studio/basic/profiles/AJN-Concierto"
chmod 700 "$work/run"
pids=()
cleanup(){ for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done; wait || true; }
trap cleanup EXIT
xauth add "$DISPLAY" . "$(openssl rand -hex 16)"
Xvfb "$DISPLAY" -screen 0 900x1440x24 -nolisten tcp -auth "$XAUTHORITY" >"$work/X.log" 2>&1 & pids+=($!)
cat > "$work/pulse.pa" <<PULSE
load-module module-native-protocol-unix socket=$work/run/pulse.sock auth-anonymous=0
load-module module-null-sink sink_name=ajn_concert rate=48000 channels=2
load-module module-null-sink sink_name=outside_proof rate=48000 channels=2
set-default-sink outside_proof
PULSE
pulseaudio --daemonize=no --exit-idle-time=-1 --log-target=stderr -nF "$work/pulse.pa" >"$work/pulse.log" 2>&1 & pids+=($!)
for i in {1..40};do if xdpyinfo >/dev/null 2>&1 && pactl list short sources | grep -q ajn_concert.monitor; then break;fi; sleep .15; done
if ! xdpyinfo >/dev/null || ! pactl list short sources | grep -q ajn_concert.monitor; then
  tail -8 "$work/X.log" "$work/pulse.log" >&2
  exit 1
fi
openbox >"$work/wm.log" 2>&1 & pids+=($!)
xmessage -title 'Nayla OBS Audio' -name ajn-local-proof -geometry 720x1280+0+0 -bg navy -fg white -center 'Prueba privada OBS' >"$work/window.log" 2>&1 &
pids+=($!)
w=''
for i in {1..25};do w="$(xdotool search --onlyvisible --name 'Nayla OBS Audio' 2>/dev/null | head -1 || true)"; [[ -n $w ]] && break; sleep .15;done
[[ $w =~ ^[0-9]+$ ]]
collection=$(python3 -B "$work/scene.py" --window-id "$w" --window-title 'Nayla OBS Audio' --window-class ajn-local-proof \
  --monitor ajn_concert.monitor --directory "$XDG_CONFIG_HOME/obs-studio/basic/scenes")
cat > "$XDG_CONFIG_HOME/obs-studio/global.ini" <<'INI'
[General]
FirstRun=false

[Basic]
Profile=AJN Concierto Vertical
ProfileDir=AJN-Concierto
INI
cat > "$XDG_CONFIG_HOME/obs-studio/basic/profiles/AJN-Concierto/basic.ini" <<INI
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
FilePath=$work/out
RecFormat2=mkv
RecQuality=Stream
StreamEncoder=x264
VBitrate=2500
ABitrate=160
INI

ffmpeg -v error -y -f lavfi -i 'sine=frequency=587:sample_rate=48000:duration=14' -ac 2 "$work/own.wav"
ffmpeg -v error -y -f lavfi -i 'sine=frequency=997:sample_rate=48000:duration=14' -ac 2 "$work/excluded.wav"
obs --profile 'AJN Concierto Vertical' --collection "$collection" --disable-shutdown-check --startrecording >"$work/obs.log" 2>&1 &
obspid=$!; pids+=("$obspid")
for i in {1..100};do
  if grep -qE '(Recording Start|Writing file)' "$work/obs.log"; then break; fi
  kill -0 "$obspid" 2>/dev/null || break
  sleep .2
done
if ! grep -qE '(Recording Start|Writing file)' "$work/obs.log"; then echo 'OBS_PROOF=recording-not-started'; tail -30 "$work/obs.log"; exit 3; fi
paplay --device=ajn_concert "$work/own.wav" & pids+=($!)
paplay --device=outside_proof "$work/excluded.wav" & pids+=($!)
sleep 8
kill -TERM "$obspid" || true
wait "$obspid" || true
recording=$(find "$work/out" -name '*.mkv' -type f -print -quit)
[[ -n $recording ]] || { echo 'OBS_PROOF=no-file'; exit 4; }
ffprobe -v error -show_entries stream=codec_type,width,height,channels -of compact "$recording"
ffmpeg -v error -y -i "$recording" -ss 2 -t 3 -vn -ac 1 -ar 48000 -c:a pcm_s16le "$work/mix.wav"
python3 - "$work/mix.wav" <<'PY'
import math, sys, wave
from array import array
with wave.open(sys.argv[1], "rb") as f:
    rate=f.getframerate()
    values=array("h",f.readframes(f.getnframes()))
def amplitude(freq):
    c=sum(x*math.cos(2*math.pi*freq*i/rate) for i,x in enumerate(values))
    s=sum(x*math.sin(2*math.pi*freq*i/rate) for i,x in enumerate(values))
    return 2*math.hypot(c,s)/max(len(values),1)
capture,leak=amplitude(587),amplitude(997)
print(f"OBS_PROOF expected_587={capture:.1f} excluded_997={leak:.1f}",flush=True)
if len(values)<rate or capture<300 or leak>capture*.05:
    raise SystemExit("OBS_PROOF=FAIL")
print("OBS_PROOF=PASS",flush=True)
PY
