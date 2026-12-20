#!/usr/bin/env bash
# Read-only acceptance check, run from the graphical workstation as its desktop user.
set -euo pipefail
if (( $# > 1 )); then
  echo 'Uso: bash check-metahuman-workstation.sh [ruta-de-Unreal]' >&2
  exit 64
fi
root=${1:-}
errors=0
fail() { printf 'FALTA: %s\n' "$1" >&2; errors=$((errors+1)); }

if [[ -z ${DISPLAY:-}${WAYLAND_DISPLAY:-} ]]; then fail 'Sesión gráfica activa.'; fi
ram=$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)
if (( ram < 30 * 1024 * 1024 )); then fail '32 GiB de RAM recomendados por Epic.'; fi
if [[ -z $root || ! -d $root ]]; then
  fail 'Ruta de Unreal instalada; no se puede verificar el editor ni MetaHuman Creator.'
else
  bin="$root/Engine/Binaries/Linux/UnrealEditor"
  [[ -x $bin ]] || fail 'Ejecutable UnrealEditor para Linux.'
  [[ -d $root/Engine/Plugins ]] || fail 'Carpeta de plugins de Unreal.'
  if [[ -d $root/Engine/Plugins ]] &&
     [[ -z $(find "$root/Engine/Plugins" -name MetaHumanCreator.uplugin -type f -print -quit) ]]; then
    fail 'Plugin MetaHuman Creator.'
  fi
fi

# Seeing NVIDIA in nvidia-smi is not sufficient if the desktop uses a software renderer.
if command -v vulkaninfo >/dev/null &&
   summary=$(timeout 15 vulkaninfo --summary 2>/dev/null) &&
   printf '%s\n' "$summary" | grep -Ei '^[[:space:]]*deviceName[[:space:]]*=[[:space:]]*(NVIDIA|AMD|Radeon)' >/dev/null; then
  printf '%s\n' 'Vulkan detecta una GPU física.'
else
  fail 'Vulkan no detecta una GPU física compatible. Revisar drivers; no usar render por CPU.'
fi
if ! command -v obs >/dev/null; then fail 'OBS Studio.'; fi
if ((errors)); then exit 1; fi
printf '%s\n' 'Revisión básica correcta. Aún falta abrir Creator, crear y reabrir un personaje, y probar una grabación.'
