#!/usr/bin/env bash
# AJN Nayla Play: start Selkies before the game (isolated x86_64 pilot).
# Run as the desktop session user, not root. No provider rental or secret creation here.
set -euo pipefail
umask 077
bin="${SELKIES_BIN:-/opt/ajn/selkies/selkies-2.3.1-x86_64}"
password_file="${SELKIES_AUTH_FILE:-}"
port="${SELKIES_PILOT_PORT:-8080}"
expected=690cb3291f0779ce2b547e4bb4407a1ac5b4eda48d154c9ac60c20325a57679a
fail(){ printf 'AJN_NOT_READY: %s\n' "$*" >&2; exit 1; }
[[ "$(uname -m)" == x86_64 ]] || fail "Se necesita x86_64"
[[ -x "$bin" ]] || fail "Binario oficial 2.3.1 ausente"
actual="$(sha256sum "$bin" | cut -d ' ' -f1)"
[[ "$actual" == "$expected" ]] || fail "SHA256 incorrecto"
[[ "$("$bin" --version 2>&1)" == *2.3.1* ]] || fail "Versión incorrecta"
[[ -c /dev/uinput && -w /dev/uinput ]] || fail "Mandos: /dev/uinput no es escribible por el usuario de escritorio"
[[ -n "${DISPLAY:-}" ]] || fail "DISPLAY X11 no está definido"
command -v xdpyinfo >/dev/null || fail "Falta xdpyinfo"
xdpyinfo >/dev/null 2>&1 || fail "El escritorio X11 todavía no responde"
[[ "$port" =~ ^[0-9]{1,5}$ ]] && (( 10#$port >= 1024 && 10#$port <= 65535 )) || fail "Puerto inválido"
[[ -f "$password_file" && -r "$password_file" && -s "$password_file" ]] || fail "Falta archivo de autenticación privado"
[[ "$(stat -c %a "$password_file")" == 600 ]] || fail "Archivo de autenticación debe tener modo 0600"
[[ "$(stat -c %u "$password_file")" == "$(id -u)" ]] || fail "Dueño del secreto incorrecto"
if [[ "${1:-}" == --check-only ]]; then
  printf 'AJN_HOST_PREFLIGHT_OK: aún falta verificar video/audio y mandos reales\n'; exit 0
fi
# Clear inherited direct credentials so the file is authoritative. No public bind.
unset SELKIES_BASIC_AUTH_PASSWORD PASSWORD PASSWD SELKIES_PUBLIC CUSTOM_WS_PORT
exec "$bin" \
  --addr=127.0.0.1 --port="$port" \
  --mode=websockets --enable-dual-mode=true --encoder=h264enc \
  --manual-width=1280 --manual-height=720 \
  --video-on-start=true --audio-enabled=true --audio-on-start=true \
  --microphone-enabled=false --webcam-enabled=false \
  --gamepad-enabled=true --gamepad-on-start=true \
  --ui-sidebar-show-gamepads=true --ui-sidebar-show-keyboard-button=true \
  --ui-sidebar-show-soft-buttons=true --uinput-gamepad=true --publish-input-devices=true \
  --enable-basic-auth=true --basic-auth-user=nayla-pilot --basic-auth-password-file="$password_file" \
  --enable-sharing=false --enable-clipboard=false --command-enabled=false --file-transfers=none
