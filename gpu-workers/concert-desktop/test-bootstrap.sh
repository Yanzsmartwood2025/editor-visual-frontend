#!/usr/bin/env bash
set -euo pipefail
source_file="$(cd "$(dirname "$0")" && pwd)/bootstrap.sh"
bash -n "$source_file"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"
ln -s "$(command -v bash)" "$tmp/bin/bash"
cat > "$tmp/bin/google-chrome-stable" <<'STUB'
#!/bin/bash
[[ "$*" == --version ]]
printf "%s\n" "Chrome fake"
STUB
cat > "$tmp/bin/timeout" <<'STUB'
#!/bin/bash
printf '%s\n' "$*" >> "$NAYLA_TEST_LOG"
if [[ " $* " == *" install "* ]]; then
  printf '#!/bin/bash\nexit 0\n' > "$NAYLA_TEST_BIN/obs"
  /bin/chmod +x "$NAYLA_TEST_BIN/obs"
fi
STUB
chmod +x "$tmp/bin/"{google-chrome-stable,timeout}

export NAYLA_TEST_BIN="$tmp/bin" NAYLA_TEST_LOG="$tmp/calls"
run() { PATH="$tmp/bin" /bin/bash "$source_file" "$@"; }

run --check >"$tmp/check-missing" 2>&1 && exit 1
grep -q 'OBS Studio is missing' "$tmp/check-missing"
run invalid >"$tmp/usage" 2>&1 && exit 1
grep -q Usage "$tmp/usage"
if (( EUID == 0 )); then
  ENABLE_AUTH=false run >"$tmp/guard" 2>&1 && exit 1
  grep -q 'unauthenticated desktop' "$tmp/guard"
  [[ ! -e "$tmp/calls" ]]
  run >"$tmp/installed"
  grep -q 'Chrome fake' "$tmp/installed"
  grep -q '^120 apt-get .* update$' "$tmp/calls"
  grep -q '^240 apt-get .* install -y --no-install-recommends obs-studio$' "$tmp/calls"
  [[ "$(wc -l <"$tmp/calls")" == 2 ]]
  run >"$tmp/again"
  [[ "$(wc -l <"$tmp/calls")" == 2 ]]
else
  run >"$tmp/non-root" 2>&1 && exit 1
  grep -q 'Run the installer as root' "$tmp/non-root"
  printf '#!/bin/bash\nexit 0\n' > "$tmp/bin/obs"
  chmod +x "$tmp/bin/obs"
fi
run --check >"$tmp/success"
grep -q 'OBS Studio is installed' "$tmp/success"
printf '%s\n' 'OK: syntax, missing dependency, CLI guard, and installed verification'
