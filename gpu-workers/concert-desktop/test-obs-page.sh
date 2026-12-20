#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bash -n "$here/start-obs-and-page.sh"
bash -n "$here/provision-obs-page.sh"
if (( EUID == 0 )); then
  if "$here/start-obs-and-page.sh"; then exit 1; fi
  exit 0
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/config"
cat > "$tmp/bin/xdpyinfo" <<'STUB'
#!/bin/bash
exit 0
STUB
cat > "$tmp/bin/vglrun" <<'STUB'
#!/bin/bash
printf 'vglrun:%s\n' "$1" >> "$AJN_TEST_LOG"
exec "$@"
STUB
cat > "$tmp/bin/glxinfo" <<'STUB'
#!/bin/bash
printf 'OpenGL renderer string: %s\n' "${AJN_TEST_RENDERER:-NVIDIA GeForce RTX 3060 Ti}"
STUB
cat > "$tmp/bin/google-chrome-stable" <<'STUB'
#!/bin/bash
printf '%s\n' "$@" >> "$AJN_TEST_LOG"
sleep 1
STUB
cat > "$tmp/bin/obs" <<'STUB'
#!/bin/bash
printf '%s\n' "$@" >> "$AJN_TEST_LOG"
sleep 1
STUB
chmod +x "$tmp/bin/"*
export PATH="$tmp/bin:$PATH" XDG_CONFIG_HOME="$tmp/config" AJN_TEST_LOG="$tmp/args"
DISPLAY=:199 bash "$here/start-obs-and-page.sh"
grep -Fxq -- '--app=https://aria-llm.vercel.app/studio/ensayo-80s' "$AJN_TEST_LOG"
grep -Fxq -- '--window-size=720,1280' "$AJN_TEST_LOG"
grep -Fxq 'vglrun:glxinfo' "$AJN_TEST_LOG"
grep -Fxq 'vglrun:google-chrome-stable' "$AJN_TEST_LOG"
grep -Fxq 'AJN Concierto Vertical' "$AJN_TEST_LOG"
! grep -q -- '--startstreaming' "$AJN_TEST_LOG"
profile="$XDG_CONFIG_HOME/obs-studio/basic/profiles/AJN-Concierto/basic.ini"
grep -Fxq 'OutputCY=1280' "$profile"
! DISPLAY=:199 AJN_STAGE_MODE=unknown bash "$here/start-obs-and-page.sh"
DISPLAY=:199 AJN_STAGE_MODE=concert bash "$here/start-obs-and-page.sh"
grep -Fxq -- '--app=https://aria-llm.vercel.app/studio/concert' "$AJN_TEST_LOG"
echo 'OBS and page launch, vertical profile, manual mode, and no broadcast verified with stand-ins.'

cat > "$tmp/bin/sleep" <<'STUB'
#!/bin/bash
exit 0
STUB
chmod +x "$tmp/bin/sleep"
: > "$AJN_TEST_LOG"
! DISPLAY=:199 AJN_TEST_RENDERER='llvmpipe' bash "$here/start-obs-and-page.sh"
! grep -Fxq 'vglrun:google-chrome-stable' "$AJN_TEST_LOG"
! grep -Fxq 'AJN Concierto Vertical' "$AJN_TEST_LOG"
echo 'Software-only renderer rejected; neither Chrome nor OBS was launched.'
