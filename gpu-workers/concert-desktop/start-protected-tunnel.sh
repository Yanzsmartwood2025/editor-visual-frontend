#!/usr/bin/env bash
set -Eeuo pipefail
email="${AJN_PILOT_EMAIL:-}"
[[ "$email" =~ ^[A-Za-z0-9][A-Za-z0-9._+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}$ ]] ||
  { echo 'A single operator email is required; no anonymous tunnel.' >&2; exit 64; }
bin=/opt/ajn-concert/cloudflared
"$bin" tunnel --help | grep -F -- '--allowed-mail' >/dev/null ||
  { echo 'Installed cloudflared cannot enforce email access.' >&2; exit 1; }
# Cloudflare terminates public HTTPS. The only origin is the private loopback
# Selkies listener. Never publish the Jupyter or portal management endpoints.
origin=http://127.0.0.1:16100
for ((i=0;i<30;i++)); do
  if curl -fsS --max-time 2 "$origin/" -o /dev/null; then
    exec "$bin" tunnel --no-autoupdate --protocol http2 --url "$origin" --allowed-mail "$email"
  fi
  sleep 2
done
echo 'Selkies did not answer on the private desktop port.' >&2
exit 1
