#!/usr/bin/env bash
# Run in the authenticated Linux desktop session as its unprivileged user.
set -euo pipefail
umask 077
if (( EUID == 0 )); then
  printf '%s\n' 'Open the preset from your desktop user, not as root.' >&2
  exit 1
fi
command -v obs >/dev/null || { printf '%s\n' 'OBS Studio is not installed.' >&2; exit 1; }
profile="${XDG_CONFIG_HOME:-$HOME/.config}/obs-studio/basic/profiles/AJN-Concierto"
mkdir -p "$profile"
# Keep all edits an operator made to this profile; never overwrite preferences.
if [[ ! -e "$profile/basic.ini" ]]; then
  (set -o noclobber; cat > "$profile/basic.ini" <<'INI'
[General]
Name=AJN Concierto Vertical

[Video]
BaseCX=720
BaseCY=1280
OutputCX=720
OutputCY=1280
FPSType=0
FPSCommon=30
ColorFormat=NV12
ColorSpace=709
ColorRange=Partial

[Audio]
SampleRate=48000
ChannelSetup=Stereo

[Output]
Mode=Simple

[SimpleOutput]
VBitrate=2500
ABitrate=160
RecFormat2=mkv
RecQuality=Stream
StreamEncoder=x264
INI
  )
fi
exec obs --profile 'AJN Concierto Vertical'
