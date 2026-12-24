#!/bin/bash
# AJN pilot template: software only, no secrets are included in the saved template.
set -euo pipefail
umask 077
[[ $(id -u) == 0 && $(uname -m) == x86_64 ]] || exit 1
install -d -m 0700 /run/ajn-lease
# Read only per-lease variables supplied by the authorized rental control plane.
# The ordinary permanent template contains no values, and without them it stops.
# On Vast VM these variables may be written to /etc/environment by the platform.
# Remove the two exact entries from the file immediately in this disposable VM.
python3 - <<'PY'
import os,pathlib,re,shlex,tempfile,base64,json,time
p=pathlib.Path('/etc/environment')
keys={'AJN_LEASE_PASSWORD':'selkies-password','AJN_LEASE_TUNNEL_TOKEN':'tunnel-token','AJN_LEASE_SECONDS':'hard-seconds','AJN_RTC_CONFIG_B64':'rtc-config-b64','AJN_GAME_APP_ID':'steam-app-id','AJN_RX_LIMIT_BYTES':'rx-max','AJN_TX_LIMIT_BYTES':'tx-max','AJN_VIEWPORT':'viewport','AJN_STREAM_DEFAULT':'stream-default'}
vals={k:os.environ.get(k,'') for k in keys}
lines=p.read_text().splitlines(keepends=True) if p.exists() else []
keep=[]
for line in lines:
    m=re.match(r'^\s*(?:export\s+)?(AJN_LEASE_PASSWORD|AJN_LEASE_TUNNEL_TOKEN|AJN_LEASE_SECONDS|AJN_RTC_CONFIG_B64|AJN_GAME_APP_ID|AJN_RX_LIMIT_BYTES|AJN_TX_LIMIT_BYTES|AJN_VIEWPORT|AJN_STREAM_DEFAULT)\s*=\s*(.*?)\s*$',line)
    if not m:
        keep.append(line); continue
    if not vals[m[1]]:
        parts=shlex.split(m[2],comments=False)
        if len(parts)==1: vals[m[1]]=parts[0]
if not re.fullmatch('[A-Za-z0-9_-]{24,96}', vals['AJN_LEASE_PASSWORD']) or not re.fullmatch('[A-Za-z0-9_=+/-]{32,8192}', vals['AJN_LEASE_TUNNEL_TOKEN']):
    print('AJN_PRIVATE_LEASE_SECRETS_MISSING'); raise SystemExit(1)
if not re.fullmatch(r'[0-9]{1,4}',vals['AJN_LEASE_SECONDS']) or not 60<=int(vals['AJN_LEASE_SECONDS'])<=3600:
    raise SystemExit('AJN_INVALID_EXPLICIT_HARD_DURATION')
if not re.fullmatch(r'(?:0|[1-9][0-9]{0,9})',vals['AJN_GAME_APP_ID']) or int(vals['AJN_GAME_APP_ID'])>4294967295:
    raise SystemExit('AJN_GAME_ORDER_REQUIRED')
for key,minimum,maximum in [('AJN_RX_LIMIT_BYTES',1000000000,150000000000),('AJN_TX_LIMIT_BYTES',1000000000,5000000000)]:
    if not re.fullmatch(r'[1-9][0-9]{9,11}',vals[key]) or not minimum<=int(vals[key])<=maximum:
        raise SystemExit('AJN_EXPLICIT_NETWORK_BUDGET_REQUIRED')
# Only validated display profiles; no arbitrary dimensions or upscaling.
vals['AJN_VIEWPORT']=vals['AJN_VIEWPORT'] or '1280x720'
if vals['AJN_VIEWPORT'] not in {'1280x720','1600x720','1920x1080'}:
    raise SystemExit('AJN_INVALID_VIEWPORT')
# Stable fallback: do not force WebRTC if the TURN credential could not be issued.
vals['AJN_STREAM_DEFAULT']=vals['AJN_STREAM_DEFAULT'] or 'websockets'
if vals['AJN_STREAM_DEFAULT'] not in {'webrtc','websockets'}:
    raise SystemExit('AJN_INVALID_STREAM_MODE')
try:
    cfg=json.loads(base64.b64decode(vals['AJN_RTC_CONFIG_B64'],validate=True))
    assert cfg.get('iceTransportPolicy')=='all' and isinstance(cfg.get('iceServers'),list)
    assert 1<=len(cfg['iceServers'])<=8
    allow={'stun:stun.cloudflare.com:3478','stun:stun.cloudflare.com:443','turn:turn.cloudflare.com:3478?transport=udp','turn:turn.cloudflare.com:443?transport=udp','turn:turn.cloudflare.com:3478?transport=tcp','turn:turn.cloudflare.com:80?transport=tcp','turns:turn.cloudflare.com:5349?transport=tcp','turns:turn.cloudflare.com:443?transport=tcp'}
    for item in cfg['iceServers']:
        urls=item['urls']; assert isinstance(urls,list) and urls and set(urls)<=allow
        if any(u.startswith(('turn:','turns:')) for u in urls):
            assert isinstance(item.get('username'),str) and 1<=len(item['username'])<=126
            assert isinstance(item.get('credential'),str) and 16<=len(item['credential'])<=512
except Exception:
    raise SystemExit('AJN_RTC_CONFIG_INVALID')
vals['AJN_RTC_CONFIG_B64']=json.dumps(cfg,separators=(',',':'))
keys['AJN_RTC_CONFIG_B64']='rtc-config.json'
keys['AJN_LEASE_SECONDS']='hard-deadline'
vals['AJN_LEASE_SECONDS']=str(int(time.time())+int(vals['AJN_LEASE_SECONDS']))
for k,n in keys.items():
    fd=os.open('/run/ajn-lease/'+n,os.O_WRONLY|os.O_CREAT|os.O_TRUNC|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,'w') as f: f.write(vals[k]+'\n')
if p.exists() and len(keep)!=len(lines):
    st=p.stat()
    fd,tmp=tempfile.mkstemp(prefix='.ajn-env-',dir='/etc')
    with os.fdopen(fd,'w') as f: f.writelines(keep)
    os.chown(tmp,st.st_uid,st.st_gid); os.chmod(tmp,st.st_mode & 0o777); os.replace(tmp,p)
PY
unset AJN_LEASE_PASSWORD AJN_LEASE_TUNNEL_TOKEN AJN_LEASE_SECONDS AJN_RTC_CONFIG_B64 AJN_GAME_APP_ID AJN_RX_LIMIT_BYTES AJN_TX_LIMIT_BYTES AJN_VIEWPORT AJN_STREAM_DEFAULT
# Bound guest transfer conservatively before installing packages or launching Steam.
# Fixed hourly charges are separately bounded by provider-side cleanup.
(
  counters(){ awk -F'[: ]+' 'NR>2 && $2!="lo"{rx+=$3;tx+=$11} END{printf "%.0f %.0f\n",rx,tx}' /proc/net/dev; }
  rxmax=$(cat /run/ajn-lease/rx-max); txmax=$(cat /run/ajn-lease/tx-max)
  read -r rx0 tx0 < <(counters)
  while sleep 2; do
    read -r rx tx < <(counters)
    if (( rx < rx0 || tx < tx0 || rx-rx0 >= rxmax || tx-tx0 >= txmax )); then
      echo AJN_GUEST_NETWORK_LIMIT_REACHED >/dev/kmsg || true
      systemctl poweroff --no-wall
      exit
    fi
  done
) >/dev/null 2>&1 &
install -d -m 0755 /opt/ajn/selkies
cat > /opt/ajn/selkies/nayla-game-session <<'AJN_STEAM_SH'
#!/bin/bash
set -euo pipefail
# Run ONLY as the isolated ajnplay user. No Steam credentials are embedded.
[[ $(id -u) != 0 && $(id -un) == ajnplay ]] || exit 1
[[ -n ${DISPLAY:-} ]] || { echo AJN_STEAM_XWAYLAND_NOT_READY; exit 1; }
[[ -x /usr/bin/steam ]] || { echo AJN_STEAM_MISSING; exit 1; }
# Owner must log in using their own account; Steam confirms ownership and installs the current licensed title.
# AppID comes only from the authorized current rental order.
appid=$(cat /run/ajn-play/steam-app-id)
[[ "$appid" =~ ^[1-9][0-9]{0,9}$ ]] && (( appid<=4294967295 )) || exit 1
exec /usr/bin/steam -bigpicture "steam://install/$appid"
AJN_STEAM_SH
chmod 0755 /opt/ajn/selkies/nayla-game-session
cat > /opt/ajn/selkies/nayla-gamepad-probe.py <<'AJN_PROBE_PY'
#!/usr/bin/python3
"""AJN kernel gamepad probe — SDL events received inside the streaming VM."""
import sys
import pygame
pygame.init()
pygame.joystick.init()
screen = pygame.display.set_mode((1280, 720))
pygame.display.set_caption("AJN Nayla — prueba de mandos")
clock = pygame.time.Clock()
font = pygame.font.Font(None, 38)
small = pygame.font.Font(None, 26)
pads = {}
seen = {}
def connect(index):
    j=pygame.joystick.Joystick(index); j.init()
    pads[j.get_instance_id()]=j
    seen.setdefault(j.get_instance_id(),set())
for i in range(pygame.joystick.get_count()): connect(i)
def label(t,x,y,color=(220,230,255),f=font):
    screen.blit(f.render(t,True,color),(x,y))
running=True
while running:
    for e in pygame.event.get():
        if e.type==pygame.QUIT: running=False
        elif e.type==pygame.JOYDEVICEADDED: connect(e.device_index)
        elif e.type==pygame.JOYDEVICEREMOVED: pads.pop(e.instance_id,None)
        elif e.type==pygame.JOYBUTTONDOWN: seen.setdefault(e.instance_id,set()).add(e.button)
    screen.fill((12,16,26))
    label("AJN NAYLA — MANDO EN LA GPU",32,28)
    label("Pulsa A y mueve ambas palancas. Esta pantalla lee el mando virtual remoto.",32,82,f=small)
    if not pads: label("Esperando dispositivo SDL...",32,150,(255,170,100))
    for k,(i,j) in enumerate(list(pads.items())[:3]):
        y=132+k*185
        label(f"{j.get_name()} | ID {i}",32,y,(100,255,180))
        label("Botones activos: "+",".join(str(b) for b in range(j.get_numbuttons()) if j.get_button(b)),32,y+44,f=small)
        label("Ejes: "+ "  ".join(f"{j.get_axis(a):+.2f}" for a in range(min(6,j.get_numaxes()))),32,y+80,f=small)
        label("Botones distintos detectados: "+str(len(seen.get(i,set()))),32,y+116,f=small)
    pygame.display.flip()
    clock.tick(30)
pygame.quit()
sys.exit(0)

AJN_PROBE_PY
cat > /opt/ajn/selkies/nayla-proxy.conf <<'AJN_PROXY_CONF'
worker_processes 1;
user ajnplay;
pid /run/ajn-lease/nginx.pid;
error_log /var/log/ajn-nayla-proxy.log warn;
events { worker_connections 256; }
http {
  access_log off;
  server_tokens off;
  client_max_body_size 1m;
  client_body_temp_path /run/ajn-play/nginx/body;
  proxy_temp_path /run/ajn-play/nginx/proxy;
  map $http_upgrade $ajn_connection { default upgrade; "" close; }
  server {
    listen 127.0.0.1:18080;
    server_name _;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $ajn_connection;
    proxy_set_header Authorization $http_authorization;
    proxy_set_header Cookie $http_cookie;
    proxy_set_header Accept-Encoding "";
    proxy_buffering off;
    proxy_request_buffering off;
    proxy_read_timeout 120s;
    proxy_send_timeout 120s;
    location ~ ^/(index[.]html)?$ {
      proxy_pass http://127.0.0.1:18081;
      proxy_hide_header ETag;
      proxy_hide_header Last-Modified;
      proxy_hide_header Cache-Control;
      add_header Cache-Control "no-store" always;
      sub_filter_once on;
      sub_filter '</head>' '<script>/* AJN touch policy for the pinned Selkies 2.3.1 dashboard. Uses its native same-origin messages, not a substitute gamepad protocol. */ (function (w) { "use strict"; if (!w || w.__AJN_TOUCH_V1__) return; w.__AJN_TOUCH_V1__ = true; const s = { role: null, settings: null, input: null, visible: false, automaticDone: false, requestedEnable: false, touched: false }; const send = (type, fields = {}) => w.postMessage({ type, ...fields }, w.location.origin); const excluded = () => /^(#shared|#player[234]|#display2)/i.test(w.location.hash || ""); const touches = () => s.touched || w.matchMedia("(pointer: coarse)").matches || Number(w.navigator.maxTouchPoints || 0) > 0; const controller = () => !excluded() && s.role === "controller"; const permitted = () => controller() && s.settings && s.settings.gamepad_enabled?.value !== false && s.settings.ui_sidebar_show_gamepads?.value !== false; const physical = () => { try { return Array.from(w.navigator.getGamepads?.() || []).some(p => p && p.connected && p.id !== "Universal Touch Gamepad" && p.mapping === "standard"); } catch { return false; } }; function enable() { if (!s.requestedEnable) { s.requestedEnable = true; send("gamepadControl", {enabled:true}); } } function chooseDefault() { if (s.automaticDone || !permitted() || !touches() || s.settings.gamepad_on_start?.value !== true || s.input === null || !w.document.getElementById("touch-gamepad-host")) return; if (s.visible || physical()) { s.automaticDone = true; return; } if (!s.input) { enable(); return; } s.automaticDone = true; send("toggleTouchGamepad"); } w.addEventListener("message", e => { if (e.source !== w || e.origin !== w.location.origin || !e.data || typeof e.data !== "object") return; const d = e.data; if (d.type === "clientRoleUpdate") { s.role = d.role; } else if (d.type === "serverSettings") { s.settings = d.payload && typeof d.payload === "object" ? d.payload : null; } else if (d.type === "sidebarButtonStatusUpdate" || d.type === "pipelineStatusUpdate") { if (typeof d.gamepad === "boolean") { s.input = d.gamepad; if (s.input) s.requestedEnable = false; } } else if (d.type === "TOUCH_GAMEPAD_SETUP" || d.type === "TOUCH_GAMEPAD_VISIBILITY") { if (d.payload?.targetDivId !== "touch-gamepad-host" || typeof d.payload.visible !== "boolean") return; s.visible = d.payload.visible; s.automaticDone = true; if (s.visible && permitted() && s.input === false) enable(); return; } else if (d.type === "gamepadControl") {  if (d.enabled === false && controller()) { s.input = false; s.requestedEnable = false; s.automaticDone = true; } return; } else return; chooseDefault(); }); w.addEventListener("touchstart", () => { s.touched = true; chooseDefault(); }, {once:true,capture:true,passive:true}); })(typeof window === "undefined" ? null : window);</script></head>';
    }
    location / { proxy_pass http://127.0.0.1:18081; }
  }
}
AJN_PROXY_CONF
cat > /opt/ajn/selkies/start-private-session <<'AJN_HOOK_SH'
#!/usr/bin/env bash
# Isolated controls-only boot hook for a fresh Vast VM.
# Prereq: the control plane injects exactly two one-use secret files and creates an
# owner-only Access application + per-lease tunnel; never save them in the template.
set -euo pipefail
umask 077
[[ $(id -u) == 0 ]] || { echo AJN_HOOK_NEEDS_ROOT; exit 1; }
d=/opt/ajn/selkies
bin="$d/selkies-2.3.1-x86_64"
probe="$d/nayla-game-session"
pass="${AJN_SELKIES_PASSWORD_FILE:-/run/ajn-lease/selkies-password}"
token="${AJN_TUNNEL_TOKEN_FILE:-/run/ajn-lease/tunnel-token}"
deadlinefile=/run/ajn-lease/hard-deadline
rtcfile=/run/ajn-lease/rtc-config.json
appidfile=/run/ajn-lease/steam-app-id
for f in "$deadlinefile" "$rtcfile" "$appidfile"; do
 [[ -f "$f" && -s "$f" && $(stat -c %a "$f") == 600 && $(stat -c %u "$f") == 0 ]] || { echo AJN_LEASE_CONTROL_MISSING; exit 1; }
done
deadline=$(cat "$deadlinefile")
[[ $deadline =~ ^[0-9]{10}$ ]] || { echo AJN_INVALID_DEADLINE; exit 1; }
lease=$((deadline-$(date +%s)))
((lease>=60 && lease<=3600)) || { echo AJN_EXPIRED_HARD_DEADLINE; exit 1; }
for f in "$pass" "$token"; do
 [[ -f "$f" && -s "$f" && $(stat -c %a "$f") == 600 && $(stat -c %u "$f") == 0 ]] ||
  { echo AJN_NO_PRIVATE_LEASE_CREDENTIALS; exit 1; }
done
p=$(tr -d '\n' <"$pass")
[[ "$p" =~ ^[A-Za-z0-9_-]{24,96}$ ]] || { echo AJN_INVALID_PRIVATE_PASSWORD_FORMAT; exit 1; }
[[ -x "$bin" && -x "$probe" && -x "$(command -v cloudflared || true)" ]] || { echo AJN_RUNTIME_INCOMPLETE; exit 1; }
/usr/bin/python3 -c 'import pygame' >/dev/null 2>&1 || { echo AJN_SDL_RUNTIME_MISSING; exit 1; }
modprobe uinput || true
[[ -c /dev/uinput ]] || { echo AJN_NO_UINPUT; exit 1; }
# Fresh disposable VM only. Restrict input access to a separate nonprivileged user.
id ajnplay >/dev/null 2>&1 || useradd --create-home --shell /usr/sbin/nologin ajnplay
getent group input >/dev/null || groupadd --system input
usermod -aG input ajnplay
chgrp input /dev/uinput
chmod 0660 /dev/uinput
runuser -u ajnplay -- test -w /dev/uinput || { echo AJN_UINPUT_DENIED; exit 1; }
install -d -m 0700 -o ajnplay -g ajnplay /run/ajn-play
install -m 0600 -o ajnplay -g ajnplay "$pass" /run/ajn-play/password
install -m 0600 -o ajnplay -g ajnplay "$rtcfile" /run/ajn-play/rtc-config.json
install -m 0600 -o ajnplay -g ajnplay "$appidfile" /run/ajn-play/steam-app-id
if [[ $(cat "$appidfile") == 0 ]]; then
 probe="$d/nayla-gamepad-probe.py"
 echo AJN_CONTROLLER_PROBE_MODE
fi
install -d -m 0700 -o ajnplay -g ajnplay /run/ajn-play/nginx /run/ajn-play/nginx/body /run/ajn-play/nginx/proxy
nginx -t -c "$d/nayla-proxy.conf" || { echo AJN_PROXY_CONFIG_INVALID; exit 1; }
printf 'machine 127.0.0.1 login nayla-pilot password %s\n' "$p" >/run/ajn-play-admin.netrc
unset p
chmod 0600 /run/ajn-play-admin.netrc
# Launch the new Selkies isolated desktop rather than modifying the legacy server.
# Keep loopback + authentication; do not expose raw service even if tunnel fails.
streamfile=/run/ajn-lease/stream-default
[[ -f "$streamfile" && $(stat -c %a "$streamfile") == 600 && $(stat -c %u "$streamfile") == 0 ]] || { echo AJN_STREAM_CONTROL_MISSING; exit 1; }
streammode=$(cat "$streamfile"); [[ "$streammode" == webrtc || "$streammode" == websockets ]] || exit 1
viewportfile=/run/ajn-lease/viewport
[[ -f "$viewportfile" && $(stat -c %a "$viewportfile") == 600 && $(stat -c %u "$viewportfile") == 0 ]] || { echo AJN_VIEWPORT_CONTROL_MISSING; exit 1; }
viewport=$(cat "$viewportfile")
case "$viewport" in
  1280x720|1600x720|1920x1080) width=${viewport%x*}; height=${viewport#*x};;
  *) echo AJN_INVALID_VIEWPORT; exit 1;;
esac
printf 'AJN_VIEWPORT_SELECTED=%sx%s STREAM_DEFAULT=%s\n' "$width" "$height" "$streammode"
runuser -u ajnplay -- env HOME=/home/ajnplay PATH=/usr/bin:/bin:/usr/local/bin \
 timeout --kill-after=10 "$lease" "$bin" session --session "$probe" --wayland-session "$probe" \
  --runtime-dir=/run/ajn-play/session --wayland=true --wm=true --desktop=false \
  --session-switch=false --wm-menus=false --wm-keybinds=false \
  --addr=127.0.0.1 --port=18081 --mode="$streammode" --enable-dual-mode=true --encoder=h264enc \
  --rtc-config-json=/run/ajn-play/rtc-config.json --webrtc-udp-mux-port=59000 --congestion-control=true \
  --manual-width="$width" --manual-height="$height" --framerate=30,30-60 --video-bitrate=3000,1000-8000 --audio-enabled=true --audio-on-start=true \
  --gamepad-enabled=true --gamepad-on-start=true --uinput-gamepad=true \
  --ui-show-sidebar=true --ui-sidebar-show-gamepads=true --ui-sidebar-show-keyboard-button=true --ui-sidebar-show-trackpad=true --ui-sidebar-show-fullscreen=true --keyboard-shortcuts=true \
  --ui-sidebar-show-soft-buttons=true --publish-input-devices=true \
  --enable-basic-auth=true --basic-auth-user=nayla-pilot --basic-auth-password-file=/run/ajn-play/password \
  --enable-sharing=false --enable-clipboard=false --command-enabled=false \
  --microphone-enabled=false --webcam-enabled=false --file-transfers=none \
  >/var/log/ajn-selkies-pilot.log 2>&1 &
spid=$!
tpid=
npid=
cleanup(){ [[ -z "$tpid" ]] || kill "$tpid" 2>/dev/null || true; [[ -z "$npid" ]] || kill "$npid" 2>/dev/null || true; kill "$spid" 2>/dev/null || true; rm -f /run/ajn-play-admin.netrc /run/ajn-play/password /run/ajn-play/rtc-config.json /run/ajn-play/steam-app-id; }
trap cleanup EXIT INT TERM
nginx -c "$d/nayla-proxy.conf" -g 'daemon off;' &
npid=$!
ready=false
for i in $(seq 1 60); do
 kill -0 "$spid" 2>/dev/null || { echo AJN_SELKIES_EXITED; exit 1; }
 kill -0 "$npid" 2>/dev/null || { echo AJN_TOUCH_PROXY_EXITED; exit 1; }
 unauth=$(curl -sS --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/ 2>/dev/null || true)
 auth=$(curl -sS --max-time 2 --netrc-file /run/ajn-play-admin.netrc -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/ 2>/dev/null || true)
 if [[ "$unauth" == 401 && "$auth" == 200 ]]; then ready=true; break; fi
 sleep 1
done
[[ "$ready" == true ]] || { echo AJN_SELKIES_HTTP_NOT_READY; exit 1; }
curl -fsS --max-time 5 --netrc-file /run/ajn-play-admin.netrc http://127.0.0.1:18080/ > /run/ajn-lease/html-check
grep -Fq '__AJN_TOUCH_V1__' /run/ajn-lease/html-check || { echo AJN_TOUCH_PATCH_MISSING; exit 1; }
grep -Fq 'main-DY3vM3yW.js' /run/ajn-lease/html-check || { echo AJN_UNEXPECTED_SELKIES_UI; exit 1; }
rm -f /run/ajn-lease/html-check /run/ajn-play-admin.netrc
# Remote-managed tunnel has only the HTTP loopback origin configured in Cloudflare.
# The control plane must verify Access policy and the tunnel before issuing a link.
lease=$((deadline-$(date +%s)))
((lease>=1)) || { echo AJN_EXPIRED_HARD_DEADLINE; exit 1; }
timeout --kill-after=10 "$lease" cloudflared tunnel --no-autoupdate run --token-file "$token" >/var/log/ajn-cloudflared-pilot.log 2>&1 &
tpid=$!
printf 'AJN_SELKIES_HTTP_AUTH_OK_TUNNEL_STARTING; STEAM_LOGIN_AND_GAME_NOT_YET_VERIFIED\n'
# Both processes stay bounded; this does not destroy billing contract, which is
# handled separately by the rental broker/provider cleanup deadline.
wait -n "$spid" "$npid" "$tpid"

AJN_HOOK_SH
cat > /opt/ajn/selkies/install-release <<'AJN_INSTALL_SH'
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

AJN_INSTALL_SH
chmod 0755 /opt/ajn/selkies/nayla-gamepad-probe.py /opt/ajn/selkies/start-private-session /opt/ajn/selkies/install-release
# Signed official Cloudflare package source; never run a downloaded shell script.
export DEBIAN_FRONTEND=noninteractive
if ! command -v cloudflared >/dev/null; then
  install -d -m 0755 /usr/share/keyrings
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/ajn-cloudflare-main.gpg
  printf '%s\n' 'deb [signed-by=/usr/share/keyrings/ajn-cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' > /etc/apt/sources.list.d/ajn-cloudflared.list
fi
dpkg --add-architecture i386
# Valve's official signed repository, not Ubuntu's optional multiverse installer.
install -d -m 0755 /usr/share/keyrings
keytmp=$(mktemp /tmp/ajn-valve-key.XXXXXX)
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 15 --max-time 60 https://repo.steampowered.com/steam/archive/stable/steam.gpg -o "$keytmp"
printf '%s  %s\n' '98e9fc5b108bba854f03021a8ac38a5cbb01c32cb723c37433967c0d5d3db763' "$keytmp" | sha256sum --check --status
install -m 0644 "$keytmp" /usr/share/keyrings/ajn-steam.gpg
rm -f "$keytmp"
printf '%s\n' 'deb [arch=amd64,i386 signed-by=/usr/share/keyrings/ajn-steam.gpg] https://repo.steampowered.com/steam/ stable steam' > /etc/apt/sources.list.d/ajn-valve-steam.list
apt-get -o Acquire::Retries=1 update -qq
# Fresh disposable VM only: never start the distro default Nginx listener.
if ! command -v nginx >/dev/null; then systemctl mask --runtime nginx.service; fi
apt-get -y --no-install-recommends -o Acquire::Retries=1 install python3-pygame cloudflared nginx
nginx -V 2>&1 | grep -Fq -- --with-http_sub_module || { echo AJN_PROXY_SUBFILTER_UNAVAILABLE; exit 1; }
# Probe-only session needs no game download or Steam login.
if [[ $(cat /run/ajn-lease/steam-app-id) == 0 ]]; then
  /opt/ajn/selkies/install-release
  exit
fi
# Pinned launcher and required signed 32/64-bit packages. Simulate dependency
# resolution BEFORE changing packages to catch impossible combinations.
steamver=1:1.0.0.87
steamargs=("steam-launcher=$steamver" "steam-libs-amd64=$steamver" "steam-libs-i386:i386=$steamver" xwayland libvulkan1 libvulkan1:i386 libgl1-mesa-dri:amd64 libgl1-mesa-dri:i386)
apt-cache show "steam-launcher=$steamver" | grep -Fxq 'SHA256: 765aba9a0ed339a50226ceb614fcc9879a991ba184098bc8de920efb12c714a4' || { echo AJN_VALVE_PIN_NOT_AVAILABLE; exit 1; }
apt-get -s install "${steamargs[@]}" >/tmp/ajn-steam-dependency-preflight.log || { echo AJN_VALVE_DEPENDENCY_PREFLIGHT_FAILED; exit 1; }
apt-get -y -o Acquire::Retries=1 install "${steamargs[@]}"
[[ -x /usr/bin/steam ]] || { echo AJN_VALVE_LAUNCHER_MISSING; exit 1; }
# Validate NVIDIA driver and offer matching 32-bit graphics userspace only when
# Ubuntu's signed package repository has precisely the installed amd64 version.
major=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -n1 | cut -d. -f1)
[[ "$major" =~ ^[0-9]{3}$ ]] || { echo AJN_NVIDIA_DRIVER_UNAVAILABLE; exit 1; }
pkg=""
for candidate in "libnvidia-gl-${major}" "libnvidia-gl-${major}-server"; do
  if dpkg-query -W -f='${Status}' "$candidate:amd64" 2>/dev/null | grep -q 'install ok installed'; then pkg="$candidate"; break; fi
done
if ldconfig -p | grep -E 'libGLX_nvidia.so.0.*\(libc6\)' >/dev/null; then
  echo AJN_NVIDIA_32BIT_ALREADY_PRESENT
elif [[ -n "$pkg" ]]; then
  ver=$(dpkg-query -W -f='${Version}' "$pkg:amd64")
  apt-cache madison "$pkg:i386" | awk '{print $3}' | grep -Fxq "$ver" || { echo AJN_NVIDIA_32BIT_MATCH_NOT_AVAILABLE; exit 1; }
  apt-get -y --no-install-recommends -o Acquire::Retries=1 install "$pkg:i386=$ver"
else
  echo AJN_NVIDIA_PACKAGE_VARIANT_NOT_VERIFIED; exit 1
fi
printf 'AJN_STEAM_LAUNCHER_INSTALLED_NOT_GAME_READY\n'

/opt/ajn/selkies/install-release
