#!/usr/bin/env bash
# Run ONLY in a disposable container with no external network and no host mounts.
set -Eeuo pipefail
[[ ${AJN_DISPOSABLE_SSH_FIXTURE:-} = run-isolated && $EUID = 0 && -e /.dockerenv ]] ||
  { echo 'Requires opt-in and root in a disposable no-network Docker container.' >&2; exit 64; }
cd "$(dirname "$0")"
root=$(pwd -P)
umask 022
work=$(mktemp -d /run/ajn-ssh-test.XXXXXXXX)
daemon= transport=
cleanup() { if [[ -n $transport ]];then kill "$transport" 2>/dev/null||:;fi; if [[ -n $daemon ]];then kill "$daemon" 2>/dev/null||:;fi; rm -rf "$work"; }
trap 'code=$?; if (( code != 0 )) && [[ -r $work/sshd.log ]];then cat "$work/sshd.log" >&2;fi; cleanup; exit "$code"' EXIT
chmod 755 "$work"
mkdir -p /run/sshd
useradd --no-create-home --shell /usr/sbin/nologin ajn-fixture
# Unlock only the disposable account; its password hash is intentionally unusable.
usermod -p '*NP*' ajn-fixture
ssh-keygen -q -N '' -t ed25519 -f "$work/host"
ssh-keygen -q -N '' -t ed25519 -f "$work/client"
cd "$work"
id=aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee
LIB="$root/authorize.mjs" DIR="$work" ID="$id" node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const {authorize}=await import(pathToFileURL(process.env.LIB));
authorize(process.env.DIR,{id:process.env.ID,instanceId:1,expiresAt:new Date(Date.now()+120000).toISOString(),publicKey:readFileSync('client.pub','utf8').trim().split(' ').slice(0,2).join(' ')});
JS
cat > sshd.conf <<CONF
Port 22222
ListenAddress 127.0.0.1
HostKey $work/host
PidFile $work/sshd.pid
AuthorizedKeysFile $work/authorized_keys
AllowUsers ajn-fixture
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
UsePAM no
PermitRootLogin no
GatewayPorts no
AllowTcpForwarding remote
PermitListen 127.0.0.1:16101
MaxSessions 0
PermitTTY no
AllowAgentForwarding no
X11Forwarding no
CONF
/usr/sbin/sshd -t -f "$work/sshd.conf"
/usr/sbin/sshd -D -e -f "$work/sshd.conf" > "$work/sshd.log" 2>&1 & daemon=$!
printf '[127.0.0.1]:22222 %s\n' "$(cut -d' ' -f1-2 host.pub)" > pinned-host
sleep .3
opts=(-p 22222 -i "$work/client" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$work/pinned-host" -o ExitOnForwardFailure=yes -o ConnectTimeout=2)
if timeout 4 ssh "${opts[@]}" -N -R 127.0.0.1:16103:127.0.0.1:16100 ajn-fixture@127.0.0.1 2> "$work/wrong-port.log"; then echo 'wrong forwarding port accepted';exit 1;else [[ $? = 255 ]] && grep -qi 'remote port forwarding failed' "$work/wrong-port.log";fi
ssh "${opts[@]}" -N -R 127.0.0.1:16101:127.0.0.1:16100 ajn-fixture@127.0.0.1 & transport=$!
sleep .4; kill -0 "$transport"
AJN_REAL_SSH=1 node "$root/test-ws.mjs"
LIB="$root/authorize.mjs" DIR="$work" ID="$id" node --input-type=module <<'JS'
import {pathToFileURL} from 'node:url';
const {revoke}=await import(pathToFileURL(process.env.LIB));revoke(process.env.DIR,process.env.ID);
JS
kill "$transport"; wait "$transport"||:; transport=
if timeout 3 ssh "${opts[@]}" -N -R 127.0.0.1:16101:127.0.0.1:16100 ajn-fixture@127.0.0.1; then echo 'revoked key accepted'; exit 1; else [[ $? = 255 ]]; fi
echo 'Real OpenSSH forwarding and revocation fixture passed'
