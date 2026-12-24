#!/bin/bash
# Vast VM on-start hook — Selkies 2.3.1, no Steam launch here.
# Install the pinned binary automatically, keep endpoints loopback-only.
# Provider-specific desktop context and private tunnel are required before exposing a session.
set -euo pipefail
umask 077
root_dir=/opt/ajn/selkies
release=2.3.1
artifact=selkies-2.3.1-x86_64
expected=690cb3291f0779ce2b547e4bb4407a1ac5b4eda48d154c9ac60c20325a57679a
[[ "$(uname -m)" == x86_64 ]] || { echo AJN_SELKIES_UNSUPPORTED_ARCH; exit 1; }
[[ "$(id -u)" == 0 ]] || { echo AJN_SELKIES_NEEDS_ROOT_ONSTART; exit 1; }
install -d -m 0755 "$root_dir"
tmp=$(mktemp "$root_dir/.download.XXXXXX"); trap 'rm -f "$tmp"' EXIT
if [[ ! -f "$root_dir/$artifact" ]] || [[ "$(sha256sum "$root_dir/$artifact" | cut -d ' ' -f1)" != "$expected" ]]; then
  curl --fail --show-error --silent --location --proto '=https' --proto-redir '=https' --connect-timeout 15 --max-time 180 --retry 1 \
    "https://github.com/selkies-project/selkies/releases/download/$release/$artifact" -o "$tmp"
  printf '%s  %s\n' "$expected" "$tmp" | sha256sum --check --status
  install -m 0755 "$tmp" "$root_dir/$artifact"
fi
"$root_dir/$artifact" --version
# Probe kernel capability; do not change global device permissions.
if [[ ! -c /dev/uinput ]]; then modprobe uinput || true; fi
[[ -c /dev/uinput ]] || { echo AJN_SELKIES_NO_UINPUT; exit 1; }
printf 'AJN_SELKIES_BINARY_VERIFIED_AND_KERNEL_DEVICE_PRESENT\n'
# Do not mark ready until actual desk session user, audio, and virtual pad are checked.
# Use approved private control-plane hook to launch ops/nayla-selkies-2.3.1-start.sh
# in the desktop session with one-use authentication file and HTTPS access tunnel.
# A missing hook is a deliberate failure rather than opening an unauthenticated endpoint.
hook=/opt/ajn/selkies/start-private-session
if [[ ! -x "$hook" ]]; then
  echo AJN_SELKIES_WAITING_FOR_PRIVATE_SESSION_HOOK
  exit 1
fi
exec "$hook"
