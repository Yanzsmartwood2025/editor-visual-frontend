#!/usr/bin/env bash
set -euo pipefail
# Runs on isolated standard GitHub runner, no registry push or artifacts.
tag=ajn-selkies-native:smoke
name=ajn-selkies-native-smoke
docker build --pull -t "$tag" .
docker image inspect "$tag" --format '{{json .Config.User}} {{json .Config.Entrypoint}}'
# The native wrapper must refuse to start without credentials.
set +e
timeout 15 docker run --rm --shm-size=2g "$tag"
rc=$?
set -e
[[ "$rc" == 64 ]] || { echo "FAIL: unexpected blank-credential exit $rc"; exit 1; }
pw=$(openssl rand -hex 24)
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -f /tmp/ajn-selkies-smoke.html' EXIT
docker run -d --name "$name" --shm-size=2g --init -p 127.0.0.1:18080:8080 \
  -e AJN_CPU_SMOKE=1 -e AJN_LEASE_SECONDS=180 -e AJN_GAME_APP_ID=0 \
  -e AJN_LEASE_PASSWORD="$pw" "$tag" >/dev/null
ready=0
for i in $(seq 1 45); do
  if [[ "$(docker inspect --format '{{.State.Running}}' "$name")" != true ]]; then break; fi
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:18080/ || true)
  if [[ "$code" == 401 ]]; then ready=1; break; fi
  sleep 2
done
(( ready==1 )) || { echo 'FAIL: native desktop or Basic Auth not ready'; docker logs "$name" 2>&1 | sed "s/$pw/[redacted]/g" | tail -50; exit 1; }
code=$(curl -s -u "nayla-pilot:$pw" -o /tmp/ajn-selkies-smoke.html -w '%{http_code}' --max-time 10 http://127.0.0.1:18080/)
[[ "$code" == 200 ]] && grep -qi 'selkies' /tmp/ajn-selkies-smoke.html
docker exec "$name" sh -c 'test "$(id -u)" = 1000; command -v selkies; command -v cloudflared; command -v ffmpeg; command -v vulkaninfo'
docker logs "$name" 2>&1 | grep 'AJN_NATIVE_CPU_MODE_NO_TUNNEL' >/dev/null
echo 'PASS: launch original desktop/rootless user, reject unauthenticated, authenticated HTML available, tunnel disabled (CPU only)'
