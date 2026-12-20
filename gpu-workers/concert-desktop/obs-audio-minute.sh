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
  curl --proto '=https' --proto-redir '=https' -fSsL --max-time 30 "$base/obs-audio-minute.sh" -o "$work/proof.sh"
  curl --proto '=https' --proto-redir '=https' -fSsL --max-time 30 "$base/prepare-obs-scene.py" -o "$work/scene.py"
  chown -R user "$work"
  timeout --kill-after=8s 155s runuser -u user -- bash "$work/proof.sh" "$work"
  echo "NAYLA_SAMPLE_READY"
  sleep 200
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

python3 - "$work/music.wav" <<'SYNTH'
import math, struct, sys, wave
rate=48000
chords=((57,60,64,67),(53,57,60,64),(60,64,67,71),(55,59,62,65))
lead=(72,76,79,76,74,72,67,69)
ef=lambda note: 440.0*2**((note-69)/12)
with wave.open(sys.argv[1],"wb") as out:
    out.setparams((2,2,rate,0,"NONE","not compressed"))
    frames=bytearray()
    for i in range(rate*66):
        t=i/rate
        beat=t*1.58
        c=chords[int(beat//4)%4]
        j=int(beat*2)
        phase=(beat*2)%1
        mel=ef(lead[j%len(lead)] if int(beat//4)%4 in (0,2) else lead[j%len(lead)]-2)
        envelope=min(1,phase*24)*math.exp(-4*phase)
        common=(.085*math.sin(math.tau*ef(c[0]-12)*t)*math.exp(-1.25*(beat%1))
              +.055*math.sin(math.tau*mel*t)*envelope
              +.026*math.sin(math.tau*mel*2*t)*envelope)
        pad1=.035*(math.sin(math.tau*ef(c[1])*t)+math.sin(math.tau*ef(c[3])*t))
        pad2=.035*(math.sin(math.tau*ef(c[2])*t)+math.sin(math.tau*ef(c[3]+12)*t))
        blend=min(1,t/.7,(66-t)/1.1)
        frames.extend(struct.pack("<hh",int(27000*(common+pad1)*blend),int(27000*(common+pad2)*blend)))
        if len(frames)>=384000: out.writeframesraw(frames); frames.clear()
    if frames: out.writeframesraw(frames)
SYNTH
obs --profile 'AJN Concierto Vertical' --collection "$collection" --disable-shutdown-check --startrecording >"$work/obs.log" 2>&1 &
obspid=$!; pids+=("$obspid")
for i in {1..100};do
  if grep -qE '(Recording Start|Writing file)' "$work/obs.log"; then break; fi
  kill -0 "$obspid" 2>/dev/null || break
  sleep .2
done
if ! grep -qE '(Recording Start|Writing file)' "$work/obs.log"; then echo 'NAYLA_SAMPLE=recording-not-started'; tail -30 "$work/obs.log"; exit 3; fi
paplay --device=ajn_concert "$work/music.wav" & pids+=($!)
sleep 65
kill -TERM "$obspid" || true
wait "$obspid" || true
recording=$(find "$work/out" -name '*.mkv' -type f -print -quit)
[[ -n $recording ]] || { echo 'NAYLA_SAMPLE=no-file'; exit 4; }
ffprobe -v error -show_entries stream=codec_type,width,height,channels -of compact "$recording"
ffmpeg -v error -y -i "$recording" -ss 0.8 -t 60 -vn -ac 2 -c:a libopus -b:a 32k -vbr off "$work/sample.ogg"
python3 - "$work/sample.ogg" <<'EXPORT'
import base64, hashlib, pathlib, sys
data=pathlib.Path(sys.argv[1]).read_bytes()
if not (20000<=len(data)<=520000): raise SystemExit("Invalid preview size")
txt=base64.b64encode(data).decode("ascii")
print("NAYLA_AUDIO_HASH "+hashlib.sha256(data).hexdigest(),flush=True)
for i in range(0,len(txt),440):
    print(f"NAYLA_AUDIO {i//440:04d} {txt[i:i+440]}",flush=True)
print("NAYLA_AUDIO_END",flush=True)
EXPORT
