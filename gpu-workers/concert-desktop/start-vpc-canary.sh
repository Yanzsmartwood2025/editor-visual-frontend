#!/usr/bin/env bash
# One-off connectivity test. Does not start OBS, expose a desktop, or rent anything.
set -Eeuo pipefail
set +x
umask 077

if [[ ${1:-} == --check ]]; then
  for executable in python3 curl sha256sum timeout; do
    command -v "$executable" >/dev/null || { printf 'Falta %s\n' "$executable" >&2; exit 1; }
  done
  [[ $(uname -m) = x86_64 ]] || { echo 'Se necesita amd64.' >&2; exit 1; }
  exit 0
fi
[[ $# -eq 0 ]] || exit 64
bash "${BASH_SOURCE[0]}" --check
# Vault/instance-only credential. Never define it on a reusable template.
token=${NAYLA_VPC_CANARY_TOKEN:-}
unset NAYLA_VPC_CANARY_TOKEN
[[ ${#token} -ge 100 && ${#token} -le 2048 && $token =~ ^[A-Za-z0-9+/=_-]+$ ]] ||
  { echo 'Falta un token válido para este túnel de prueba.' >&2; exit 64; }

dir=$(mktemp -d -t nayla-vpc-canary.XXXXXXXX)
pid=''
cleanup() {
  if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf -- "$dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
printf '%s' "$token" > "$dir/token"
unset token

curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 8 --max-time 45 \
  https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-linux-amd64 -o "$dir/cloudflared"
printf '%s  %s\n' 758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2 "$dir/cloudflared" | sha256sum --status -c
chmod 700 "$dir/cloudflared"

python3 - <<'PY' &
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class Health(BaseHTTPRequestHandler):
    def do_HEAD(self):
        if self.path != '/healthz':
            self.send_error(404)
            return
        self.send_response(204)
        self.send_header('x-ajn-canary', 'vpc-only')
        self.send_header('cache-control', 'no-store')
        self.end_headers()
    def log_message(self, *args):
        pass
ThreadingHTTPServer(('127.0.0.1', 18761), Health).serve_forever()
PY
pid=$!
for _ in {1..20}; do
  if curl -fsSI --max-time 1 http://127.0.0.1:18761/healthz | grep -qi '^x-ajn-canary: vpc-only'; then break; fi
  kill -0 "$pid" 2>/dev/null || exit 1
  sleep .15
done
curl -fsSI --max-time 1 http://127.0.0.1:18761/healthz | grep -qi '^x-ajn-canary: vpc-only'
# Explicit catch-all 404 prevents unintended ingress; Workers VPC has its own fixed service binding.
cat > "$dir/config.yml" <<'YAML'
ingress:
  - service: http_status:404
YAML
echo 'Servidor de prueba listo solo en loopback; intentando registrar el túnel.'
# This expires the connector only. The control plane must separately destroy the billed instance.
timeout --signal=TERM --kill-after=5s 360 "$dir/cloudflared" tunnel --config "$dir/config.yml" \
  --no-autoupdate --loglevel warn run --token-file "$dir/token"
