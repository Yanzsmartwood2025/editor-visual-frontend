#!/usr/bin/env bash
# Provision the two apps needed for a private concert rehearsal.
# The existing Vast desktop/portal owns display, audio, and authentication.
set -Eeuo pipefail
umask 077

if [[ ${1:-} == --check ]]; then
  if command -v google-chrome-stable >/dev/null; then
    google-chrome-stable --version
  elif command -v firefox >/dev/null; then
    firefox --version
  else
    printf '%s\n' 'No compatible browser found in the official Vast desktop image.' >&2
    exit 1
  fi
  if ! command -v obs >/dev/null; then
    printf '%s\n' 'OBS Studio is missing.' >&2
    exit 1
  fi
  printf '%s\n' 'OBS Studio is installed; inspect encoder and renderer from the desktop.'
  exit 0
fi

if [[ $# != 0 ]]; then
  printf '%s\n' 'Usage: bootstrap.sh [--check]' >&2
  exit 64
fi
if [[ ${EUID} != 0 ]]; then
  printf '%s\n' 'Run the installer as root at provisioning; run the apps as the desktop user.' >&2
  exit 1
fi
if [[ ${ENABLE_AUTH:-true} != true ]]; then
  printf '%s\n' 'Refusing to provision an unauthenticated desktop.' >&2
  exit 1
fi

packages=()
if ! command -v obs >/dev/null; then packages+=(obs-studio); fi
if ! command -v glxinfo >/dev/null; then packages+=(mesa-utils); fi

# Official desktop images bundle a real browser. For older images, only install
# Firefox if its official Mozilla repository is configured. Ubuntu's snap
# transition package does not work in this container.
if ! command -v google-chrome-stable >/dev/null && ! command -v firefox >/dev/null; then
  if ! grep -Rqs 'https://packages.mozilla.org/apt' /etc/apt/sources.list.d; then
    printf '%s\n' 'Use an official Vast Linux Desktop image with Chrome or Firefox.' >&2
    exit 1
  fi
  packages+=(firefox)
fi

if (( ${#packages[@]} )); then
  export DEBIAN_FRONTEND=noninteractive
  retry=(-o Acquire::Retries=2 -o Acquire::http::Timeout=20 -o Acquire::https::Timeout=20)
  timeout 120 apt-get "${retry[@]}" update
  # Do not apt-upgrade the container or use third-party OBS package sources.
  if [[ " ${packages[*]} " == *" firefox "* ]] &&
      ! apt-cache policy firefox | grep 'https://packages.mozilla.org/apt' >/dev/null; then
    printf '%s\n' 'Official Firefox repository is unavailable.' >&2
    exit 1
  fi
  if [[ " ${packages[*]} " == *" firefox "* ]]; then
    # Select the exact version listed under Mozilla origin, not Ubuntu Snap.
    firefox_version="$(apt-cache madison firefox | awk -F'|' '
      $3 ~ /https:\/\/packages\.mozilla\.org\/apt/ {
        gsub(/^[[:space:]]+|[[:space:]]+$/, "", $2); print $2; exit
      }')"
    [[ -n "${firefox_version}" ]] || exit 1
    for i in "${!packages[@]}"; do
      if [[ ${packages[i]} == firefox ]]; then packages[i]="firefox=${firefox_version}"; fi
    done
  fi
  timeout 240 apt-get "${retry[@]}" install -y --no-install-recommends "${packages[@]}"
fi

exec bash "${BASH_SOURCE[0]}" --check
