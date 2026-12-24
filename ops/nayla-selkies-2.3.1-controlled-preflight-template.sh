#!/bin/bash
# AJN direct WebSocket staged preflight profile: service lifespan 24h, independent paid deadline. No secrets in saved template.
# Avoid the extra HTTP proxy, client injection and concurrent transports while diagnosing no-video.
# The separate WebRTC/TURN template remains in staging; this is the stable fallback.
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
keys={'AJN_LEASE_PASSWORD':'selkies-password','AJN_LEASE_TUNNEL_TOKEN':'tunnel-token','AJN_LEASE_SECONDS':'hard-seconds','AJN_RTC_CONFIG_B64':'rtc-config-b64','AJN_GAME_APP_ID':'steam-app-id','AJN_RX_LIMIT_BYTES':'rx-max','AJN_TX_LIMIT_BYTES':'tx-max','AJN_VIEWPORT':'viewport','AJN_STREAM_DEFAULT':'stream-default','AJN_DIAG_HMAC':'diagnostic-hmac','AJN_DIAG_LEASE_ID':'diagnostic-lease-id'}
vals={k:os.environ.get(k,'') for k in keys}
lines=p.read_text().splitlines(keepends=True) if p.exists() else []
keep=[]
for line in lines:
    m=re.match(r'^\s*(?:export\s+)?(AJN_LEASE_PASSWORD|AJN_LEASE_TUNNEL_TOKEN|AJN_LEASE_SECONDS|AJN_RTC_CONFIG_B64|AJN_GAME_APP_ID|AJN_RX_LIMIT_BYTES|AJN_TX_LIMIT_BYTES|AJN_VIEWPORT|AJN_STREAM_DEFAULT|AJN_DIAG_HMAC|AJN_DIAG_LEASE_ID)\s*=\s*(.*?)\s*$',line)
    if not m:
        keep.append(line); continue
    if not vals[m[1]]:
        parts=shlex.split(m[2],comments=False)
        if len(parts)==1: vals[m[1]]=parts[0]
if not re.fullmatch('[A-Za-z0-9_-]{24,96}', vals['AJN_LEASE_PASSWORD']) or not re.fullmatch('[A-Za-z0-9_=+/-]{32,8192}', vals['AJN_LEASE_TUNNEL_TOKEN']):
    print('AJN_PRIVATE_LEASE_SECRETS_MISSING'); raise SystemExit(1)
if not re.fullmatch(r'[0-9]{1,5}',vals['AJN_LEASE_SECONDS']) or not 60<=int(vals['AJN_LEASE_SECONDS'])<=86400:
    raise SystemExit('AJN_INVALID_EXPLICIT_HARD_DURATION')
if not re.fullmatch(r'(?:0|[1-9][0-9]{0,9})',vals['AJN_GAME_APP_ID']) or int(vals['AJN_GAME_APP_ID'])>4294967295:
    raise SystemExit('AJN_GAME_ORDER_REQUIRED')
if vals['AJN_GAME_APP_ID']!='0' and (not re.fullmatch(r'[0-9a-f]{64}',vals['AJN_DIAG_HMAC']) or not re.fullmatch(r'[A-Za-z0-9_-]{8,128}',vals['AJN_DIAG_LEASE_ID'])):
    raise SystemExit('AJN_DIAGNOSTIC_CONTROL_REQUIRED')
for key,minimum,maximum in [('AJN_RX_LIMIT_BYTES',1000000000,150000000000),('AJN_TX_LIMIT_BYTES',1000000000,5000000000)]:
    if not re.fullmatch(r'[1-9][0-9]{9,11}',vals[key]) or not minimum<=int(vals[key])<=maximum:
        raise SystemExit('AJN_EXPLICIT_NETWORK_BUDGET_REQUIRED')
# Only validated display profiles; no arbitrary dimensions or upscaling.
vals['AJN_VIEWPORT']=vals['AJN_VIEWPORT'] or '1280x720'
if vals['AJN_VIEWPORT'] not in {'1280x720','1600x720','1920x1080'}:
    raise SystemExit('AJN_INVALID_VIEWPORT')
# Stable fallback: do not force WebRTC if the TURN credential could not be issued.
vals['AJN_STREAM_DEFAULT']=vals['AJN_STREAM_DEFAULT'] or 'websockets'
if vals['AJN_STREAM_DEFAULT'] != 'websockets':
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
start=int(time.time())
vals['AJN_LEASE_SECONDS']=str(start+int(vals['AJN_LEASE_SECONDS']))
keys['AJN_SERVICE_HARD_CAP']='service-hard-cap'
vals['AJN_SERVICE_HARD_CAP']=str(start+86400)
for k,n in keys.items():
    fd=os.open('/run/ajn-lease/'+n,os.O_WRONLY|os.O_CREAT|os.O_TRUNC|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,'w') as f: f.write(vals[k]+'\n')
if p.exists() and len(keep)!=len(lines):
    st=p.stat()
    fd,tmp=tempfile.mkstemp(prefix='.ajn-env-',dir='/etc')
    with os.fdopen(fd,'w') as f: f.writelines(keep)
    os.chown(tmp,st.st_uid,st.st_gid); os.chmod(tmp,st.st_mode & 0o777); os.replace(tmp,p)
PY
unset AJN_LEASE_PASSWORD AJN_LEASE_TUNNEL_TOKEN AJN_LEASE_SECONDS AJN_RTC_CONFIG_B64 AJN_GAME_APP_ID AJN_RX_LIMIT_BYTES AJN_TX_LIMIT_BYTES AJN_VIEWPORT AJN_STREAM_DEFAULT AJN_DIAG_HMAC AJN_DIAG_LEASE_ID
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
cat > /opt/ajn/selkies/nayla-preflight-control.py <<'AJN_DIAG_PY'
"""NAYLA private control protocol: exact game approval, no arbitrary execution.
Staging only; bind the HTTP adapter to loopback behind separate service authentication.
The trusted broker must originate the observed diagnostic evidence.
"""
import hashlib,hmac,json,re,time
from pathlib import Path
from tempfile import NamedTemporaryFile
import os

def signature(key,method,path,at,nonce,body):
    msg=f"{method}\n{path}\n{at}\n{nonce}\n{hashlib.sha256(body).hexdigest()}".encode()
    return hmac.new(key,msg,hashlib.sha256).hexdigest()

class Gate:
    def __init__(self,key,lease,appid,gate,deadline,clock=time.time):
        if len(key)<32 or not re.fullmatch(r"[A-Za-z0-9_-]{8,128}",lease) or not 1<=appid<=4294967295:
            raise ValueError("invalid configuration")
        self.key,self.lease,self.appid,self.gate,self.deadline,self.clock=key,lease,appid,Path(gate),deadline,clock
        self.nonces={}
    def verified(self,method,path,at,nonce,body,mac):
        now=self.clock()
        if type(at) is not int or abs(at-now)>30 or not re.fullmatch(r"[A-Za-z0-9_-]{16,128}",nonce or "") or len(body)>8192:
            return False
        if not hmac.compare_digest(signature(self.key,method,path,at,nonce,body),mac or ""):
            return False
        self.nonces={k:t for k,t in self.nonces.items() if t>=now-60}
        if nonce in self.nonces or len(self.nonces)>=1024:
            return False
        self.nonces[nonce]=now
        return True
    def approve(self,body):
        p=json.loads(body)
        if not isinstance(p,dict) or set(p)!={"lease","appId","checkedAt","evidence"}:
            return False
        e=p["evidence"]; now=self.clock()
        if p["lease"]!=self.lease or type(p["appId"]) is not int or p["appId"]!=self.appid or type(p["checkedAt"]) not in (int,float) or not 0<=now-p["checkedAt"]<=120 or now>=self.deadline:
            return False
        if not isinstance(e,dict) or any(e.get(k) is not True for k in ("gpu","nvenc","frames","audio","touch","controller","isolated")):
            return False
        # The production caller runs as root and gate parent is root-owned mode 0755.
        # File is atomically published; no client path or command is accepted.
        if self.gate.exists() or self.gate.is_symlink():
            return False
        with NamedTemporaryFile(mode="w",dir=self.gate.parent,prefix=".approval-",delete=False) as tmp:
            tmp.write(str(self.appid)+"\n"); tmp.flush(); os.fsync(tmp.fileno()); os.fchmod(tmp.fileno(),0o644); source=tmp.name
        try:
            os.link(source,self.gate) # refuses overwrite
        except FileExistsError:
            return False
        finally:
            os.unlink(source)
        return True

def build_server(gate,port=18081):
    from http.server import BaseHTTPRequestHandler,HTTPServer
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup(); self.connection.settimeout(5)
        def log_message(self,*args):
            pass  # do not log signatures or payloads
        def reply(self,code,payload):
            data=json.dumps(payload,separators=(',',':')).encode()
            self.send_response(code); self.send_header('Content-Type','application/json'); self.send_header('X-AJN-Diagnostic-Origin','gate-v1')
            self.send_header('Cache-Control','no-store'); self.send_header('Content-Length',str(len(data)))
            self.end_headers(); self.wfile.write(data)
        def dispatch(self):
            try:
                if (self.command,self.path) not in (('GET','/status'),('POST','/approve')):
                    return self.reply(404,{'ok':False})
                length=int(self.headers.get('Content-Length','0'))
                if not 0<=length<=8192 or (self.command=='GET' and length): return self.reply(400,{'ok':False})
                body=self.rfile.read(length)
                at=int(self.headers.get('X-AJN-Time','0'))
                nonce=self.headers.get('X-AJN-Nonce','')
                mac=self.headers.get('X-AJN-Signature','')
                if not gate.verified(self.command,self.path,at,nonce,body,mac):
                    return self.reply(401,{'ok':False})
                if self.command=='GET':
                    return self.reply(200,{'ok':True,'lease':gate.lease,'appId':gate.appid,'approved':gate.gate.exists(),'deadline':gate.deadline})
                if not gate.approve(body): return self.reply(409,{'ok':False})
                self.reply(200,{'ok':True,'appId':gate.appid})
            except (ValueError,TypeError,KeyError,OSError):
                self.reply(400,{'ok':False})
        do_GET=do_POST=dispatch
    return HTTPServer(('127.0.0.1',port),Handler)

if __name__=='__main__':
    # The template/broker must provision these per-lease files and set a separate
    # authenticated Cloudflare service route. No defaults or public listener.
    import stat
    def root_file(path):
        p=Path(path); st=p.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_uid!=0 or stat.S_IMODE(st.st_mode)!=0o600:
            raise RuntimeError('unsafe control configuration')
        return p.read_text().strip()
    if os.geteuid()!=0: raise SystemExit('root required')
    root=Path('/run/ajn-lease')
    key=bytes.fromhex(root_file(root/'diagnostic-hmac'))
    lease=root_file(root/'diagnostic-lease-id')
    appid=int(root_file(root/'steam-app-id'))
    end=int(root_file(root/'hard-deadline'))
    parent=Path('/run/ajn-preflight')
    st=parent.lstat()
    if not stat.S_ISDIR(st.st_mode) or st.st_uid!=0 or stat.S_IMODE(st.st_mode)!=0o755:
        raise SystemExit('unsafe gate parent')
    build_server(Gate(key,lease,appid,parent/'approved-app-id',end)).serve_forever()
AJN_DIAG_PY
chmod 0700 /opt/ajn/selkies/nayla-preflight-control.py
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
# A separate trusted broker must approve this exact order after viewing
# diagnostic media. The desktop user cannot create/replace the root-owned gate.
gate=/run/ajn-preflight/approved-app-id
/opt/ajn/selkies/nayla-gamepad-probe.py &
testpid=$!
trap 'kill "$testpid" 2>/dev/null || true' EXIT INT TERM
while :; do
  kill -0 "$testpid" 2>/dev/null || { echo AJN_DIAGNOSTIC_DESKTOP_EXITED; exit 1; }
  if [[ -f "$gate" && ! -L "$gate" && $(stat -c %u "$gate") == 0 && $(stat -c %a "$gate") == 644 ]] &&
     [[ $(cat "$gate") == "$appid" ]]; then
    break
  fi
  sleep 2
done
kill "$testpid" 2>/dev/null || true
wait "$testpid" 2>/dev/null || true
trap - EXIT INT TERM
# Start Steam normally. User supplies local account credentials, no forced reinstall.
exec /usr/bin/steam -bigpicture "steam://install/$appid"
AJN_STEAM_SH
chmod 0755 /opt/ajn/selkies/nayla-game-session
cat > /opt/ajn/selkies/nayla-gamepad-probe.py <<'AJN_PROBE_PY'
#!/usr/bin/python3
"""AJN kernel gamepad probe — SDL events received inside the streaming VM."""
import sys, subprocess, pathlib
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
sound=next((str(p) for p in [pathlib.Path('/usr/share/sounds/freedesktop/stereo/message.oga'),pathlib.Path('/usr/share/sounds/freedesktop/stereo/bell.oga')] if p.is_file()),None)
def test_audio():
    if sound:
        subprocess.Popen(['/usr/bin/paplay',sound],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
while running:
    for e in pygame.event.get():
        if e.type==pygame.QUIT: running=False
        elif e.type==pygame.JOYDEVICEADDED: connect(e.device_index)
        elif e.type==pygame.JOYDEVICEREMOVED: pads.pop(e.instance_id,None)
        elif e.type==pygame.JOYBUTTONDOWN:
            seen.setdefault(e.instance_id,set()).add(e.button)
            test_audio()
        elif e.type==pygame.MOUSEBUTTONDOWN:
            test_audio()
    screen.fill((12,16,26))
    # A continuously changing non-game visual tests actual frame delivery before download.
    pygame.draw.rect(screen,(40,180,240),((pygame.time.get_ticks()//7)%1100+32,675,100,14))
    mx,my=pygame.mouse.get_pos()
    pygame.draw.circle(screen,(255,160,80),(mx,my),9,2)
    label("AJN NAYLA — MANDO EN LA GPU",32,28)
    label("Pulsa A o toca la pantalla para probar el sonido y mueve ambas palancas.",32,82,f=small)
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
servicecapfile=/run/ajn-lease/service-hard-cap
rtcfile=/run/ajn-lease/rtc-config.json
appidfile=/run/ajn-lease/steam-app-id
for f in "$deadlinefile" "$servicecapfile" "$rtcfile" "$appidfile"; do
 [[ -f "$f" && ! -L "$f" && -s "$f" && $(stat -c %a "$f") == 600 && $(stat -c %u "$f") == 0 ]] || { echo AJN_LEASE_CONTROL_MISSING; exit 1; }
done
deadline=$(cat "$deadlinefile")
[[ $deadline =~ ^[0-9]{10}$ ]] || { echo AJN_INVALID_DEADLINE; exit 1; }
servicecap=$(cat "$servicecapfile")
[[ $servicecap =~ ^[0-9]{10}$ ]] || exit 1
now=$(date +%s)
lease=$((deadline-now)); service_seconds=$((servicecap-now))
((lease>=60 && deadline<=servicecap && service_seconds<=86400)) || { echo AJN_EXPIRED_HARD_DEADLINE; exit 1; }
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
printf 'machine 127.0.0.1 login nayla-pilot password %s\n' "$p" >/run/ajn-play-admin.netrc
unset p
chmod 0600 /run/ajn-play-admin.netrc
# Launch the new Selkies isolated desktop rather than modifying the legacy server.
# Keep loopback + authentication; do not expose raw service even if tunnel fails.
streamfile=/run/ajn-lease/stream-default
[[ -f "$streamfile" && $(stat -c %a "$streamfile") == 600 && $(stat -c %u "$streamfile") == 0 ]] || { echo AJN_STREAM_CONTROL_MISSING; exit 1; }
streammode=$(cat "$streamfile"); [[ "$streammode" == websockets ]] || exit 1
viewportfile=/run/ajn-lease/viewport
[[ -f "$viewportfile" && $(stat -c %a "$viewportfile") == 600 && $(stat -c %u "$viewportfile") == 0 ]] || { echo AJN_VIEWPORT_CONTROL_MISSING; exit 1; }
viewport=$(cat "$viewportfile")
case "$viewport" in
  1280x720|1600x720|1920x1080) width=${viewport%x*}; height=${viewport#*x};;
  *) echo AJN_INVALID_VIEWPORT; exit 1;;
esac
printf 'AJN_VIEWPORT_SELECTED=%sx%s STREAM_DEFAULT=%s\n' "$width" "$height" "$streammode"
runuser -u ajnplay -- env HOME=/home/ajnplay PATH=/usr/bin:/bin:/usr/local/bin \
 timeout --kill-after=10 "$service_seconds" "$bin" session --session "$probe" --wayland-session "$probe" \
  --runtime-dir=/run/ajn-play/session --wayland=true --wm=true --desktop=false \
  --session-switch=false --wm-menus=false --wm-keybinds=false \
  --addr=127.0.0.1 --port=18080 --mode=websockets --enable-dual-mode=false --encoder=h264enc \
  --manual-width="$width" --manual-height="$height" --framerate=30,30-60 --video-bitrate=3000,1000-8000 --audio-enabled=true --audio-on-start=true \
  --gamepad-enabled=true --gamepad-on-start=true --uinput-gamepad=true \
  --ui-sidebar-show-gamepads=true --ui-sidebar-show-keyboard-button=true \
  --ui-sidebar-show-soft-buttons=true --publish-input-devices=true \
  --enable-basic-auth=true --basic-auth-user=nayla-pilot --basic-auth-password-file=/run/ajn-play/password \
  --enable-sharing=false --enable-clipboard=false --command-enabled=false \
  --microphone-enabled=false --webcam-enabled=false --file-transfers=none \
  >/var/log/ajn-selkies-pilot.log 2>&1 &
spid=$!
diagpid=
if [[ $(cat "$appidfile") != 0 ]]; then
  /usr/bin/python3 "$d/nayla-preflight-control.py" >/var/log/ajn-preflight-control.log 2>&1 &
  diagpid=$!
fi
tpid=
guardpid=
cleanup(){ [[ -z "$diagpid" ]] || kill "$diagpid" 2>/dev/null || true; [[ -z "$guardpid" ]] || kill "$guardpid" 2>/dev/null || true; [[ -z "$tpid" ]] || kill "$tpid" 2>/dev/null || true; kill "$spid" 2>/dev/null || true; rm -f /run/ajn-play-admin.netrc /run/ajn-play/password /run/ajn-play/rtc-config.json /run/ajn-play/steam-app-id; }
trap cleanup EXIT INT TERM
# Root-only deadline file is updated atomically by an authenticated lease controller
# only after payment/authorization. Do not use a fixed process timeout as the paid timer.
# Fail closed if unreadable, symlinked, not root-owned or beyond service cap.
(
  while true; do
    if [[ ! -f "$deadlinefile" || -L "$deadlinefile" || $(stat -c %a "$deadlinefile") != 600 || $(stat -c %u "$deadlinefile") != 0 ]]; then
      echo AJN_PAID_DEADLINE_INVALID
      systemctl poweroff --no-wall || true
      exit 1
    fi
    current=$(cat "$deadlinefile")
    now=$(date +%s)
    if [[ ! $current =~ ^[0-9]{10}$ ]] || ((current<=now || current>servicecap)); then
      echo AJN_PAID_DEADLINE_REACHED
      systemctl poweroff --no-wall || true
      exit 0
    fi
    sleep 1
  done
) &
guardpid=$!
ready=false
for i in $(seq 1 60); do
 kill -0 "$spid" 2>/dev/null || { echo AJN_SELKIES_EXITED; exit 1; }
 unauth=$(curl -sS --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/ 2>/dev/null || true)
 auth=$(curl -sS --max-time 2 --netrc-file /run/ajn-play-admin.netrc -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/ 2>/dev/null || true)
 if [[ "$unauth" == 401 && "$auth" == 200 ]]; then ready=true; break; fi
 sleep 1
done
[[ "$ready" == true ]] || { echo AJN_SELKIES_HTTP_NOT_READY; exit 1; }
curl -fsS --max-time 5 --netrc-file /run/ajn-play-admin.netrc http://127.0.0.1:18080/ > /run/ajn-lease/html-check
grep -Fq 'main-DY3vM3yW.js' /run/ajn-lease/html-check || { echo AJN_UNEXPECTED_SELKIES_UI; exit 1; }
rm -f /run/ajn-lease/html-check /run/ajn-play-admin.netrc
# Remote-managed tunnel has only the HTTP loopback origin configured in Cloudflare.
# The control plane must verify Access policy and the tunnel before issuing a link.
service_seconds=$((servicecap-$(date +%s)))
((service_seconds>=1)) && kill -0 "$guardpid" 2>/dev/null || { echo AJN_EXPIRED_HARD_DEADLINE; exit 1; }
timeout --kill-after=10 "$service_seconds" cloudflared tunnel --no-autoupdate run --token-file "$token" >/var/log/ajn-cloudflared-pilot.log 2>&1 &
tpid=$!
printf 'AJN_DIRECT_WS_HTTP_AUTH_OK_TUNNEL_STARTING; SERVICE_CAP_24H; PAID_DEADLINE_SEPARATE; FRAMES_AUDIO_STEAM_NOT_YET_VERIFIED\n'
# Both processes stay bounded; this does not destroy billing contract, which is
# handled separately by the rental broker/provider cleanup deadline.
wait -n "$spid" "$tpid" "$guardpid"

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
apt-get -y --no-install-recommends -o Acquire::Retries=1 install python3-pygame cloudflared vulkan-tools ffmpeg pulseaudio-utils sound-theme-freedesktop
# Host baseline, not an end-to-end result; stop before any large download.
# Dynamic model selection: NVIDIA NVENC capable hosts across GPU tiers.
install -d -m 0755 -o root -g root /run/ajn-preflight
rm -f /run/ajn-preflight/approved-app-id
[[ $(nproc) -ge 8 ]] || { echo AJN_CPU_THREADS_BELOW_PILOT_MIN; exit 1; }
mem_kib=$(awk '/MemTotal:/ {print $2}' /proc/meminfo)
[[ "$mem_kib" =~ ^[0-9]+$ ]] && (( mem_kib >= 15000000 )) || { echo AJN_RAM_BELOW_PILOT_MIN; exit 1; }
nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader
if ! timeout 20 vulkaninfo --summary > /var/log/ajn-vulkan-preflight.log 2>&1; then
  echo AJN_VULKAN_ENUM_FAILED; exit 1
fi
grep -Eq 'deviceName[[:space:]]*=[[:space:]]*NVIDIA' /var/log/ajn-vulkan-preflight.log || { echo AJN_NVIDIA_VULKAN_NOT_ENUMERATED; exit 1; }
# Headless encoding validates the hardware path exists, not Selkies/client performance.
timeout 20 ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc2=size=1280x720:rate=30 -frames:v 60 -an -c:v h264_nvenc -f null - > /var/log/ajn-nvenc-preflight.log 2>&1 || { echo AJN_NVENC_TEST_FAILED; exit 1; }
echo AJN_HOST_GPU_ENUM_AND_NVENC_TEST_PASSED_NOT_STREAM_READY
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
