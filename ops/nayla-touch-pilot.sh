#!/usr/bin/env bash
# AJNLIQ128 / Nayla Play – isolated mobile controller pilot. No provider, Steam, or Cloudflare credentials in source.
set -euo pipefail
umask 077
HOST="${1:-gpu-steam-desktop.ajnliq128.com}"
TTL="${2:-3600}"
[[ "$HOST" =~ ^[a-z0-9.-]+$ && "$TTL" =~ ^[0-9]+$ && "$TTL" -ge 60 && "$TTL" -le 7200 ]]
export DISPLAY="${DISPLAY:-:0}"
ROOT="$(mktemp -d /tmp/nayla-touch.XXXXXX)"
mkdir "$ROOT/www"
ln -s /usr/share/novnc/core "$ROOT/www/core"
ln -s /usr/share/novnc/vendor "$ROOT/www/vendor"
PIN="$(python3 -c 'import secrets;print(secrets.token_hex(4))')"
TOKEN="$(python3 -c 'import secrets;print(secrets.token_urlsafe(32))')"
EXPIRES="$(( $(date +%s) + TTL ))"
x11vnc -storepasswd "$PIN" "$ROOT/passwd" >/dev/null
python3 - "$ROOT/www/session.js" "$PIN" "$TOKEN" "$EXPIRES" <<'PY'
import json,sys
with open(sys.argv[1],'w') as f:
    f.write('export default '+json.dumps(dict(pin=sys.argv[2],token=sys.argv[3],expires=int(sys.argv[4])))+';')
PY
cat > "$ROOT/control.py" <<'PY'
import json,sys,time,hmac,subprocess,threading
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
HOST,TOKEN,EXP=sys.argv[1],sys.argv[2],int(sys.argv[3])
ORIGIN='https://'+HOST
KEYS={'w':'w','a':'a','s':'s','d':'d','run':'Shift_L','interact':'space','reload':'r','inventory':'Tab','pause':'Escape','map':'m','back':'BackSpace'}
BUTTONS={'aim':'3','fire':'1'}
lock=threading.RLock()
keys=set();buttons=set();client=None;seq=-1;seen=0
def xd(*args):
    subprocess.run(['xdotool',*args],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=2,check=False)
def release():
    global keys,buttons
    for k in keys: xd('keyup',KEYS[k])
    for b in buttons: xd('mouseup',BUTTONS[b])
    keys=set();buttons=set()
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*_): pass
    def response(self,status,kind):
        data=json.dumps({'status':kind,'expires':EXP}).encode()
        self.send_response(status); self.send_header('Content-Type','application/json');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
    def do_GET(self):
        self.response(200,'ready' if time.time()<EXP else 'expired')
    def do_POST(self):
        global keys,buttons,client,seq,seen
        try:
            if self.path!='/control' or self.headers.get('Origin')!=ORIGIN:return self.response(403,'origin')
            if time.time()>=EXP:return self.response(410,'expired')
            size=int(self.headers.get('Content-Length',0))
            if not 0<size<=2048:return self.response(400,'payload')
            p=json.loads(self.rfile.read(size))
            if not isinstance(p,dict) or not hmac.compare_digest(str(p.get('token','')),TOKEN):return self.response(403,'unauthorized')
            ident=str(p.get('client',''))[:80]; number=int(p.get('seq',-1))
            if not ident or number<0:return self.response(400,'identity')
            with lock:
                now=time.monotonic()
                if client!=ident:
                    if client and now-seen<2.5:return self.response(409,'occupied')
                    release();client=ident;seq=-1
                if number<=seq:return self.response(200,'ready')
                seq=number;seen=now
                if p.get('release'):
                    release();client=None;seq=-1;return self.response(200,'ready')
                wanted=set(k for k in p.get('keys',[]) if k in KEYS)
                clicked=set(b for b in p.get('buttons',[]) if b in BUTTONS)
                for k in keys-wanted:xd('keyup',KEYS[k])
                for b in buttons-clicked:xd('mouseup',BUTTONS[b])
                for k in wanted-keys:xd('keydown',KEYS[k])
                for b in clicked-buttons:xd('mousedown',BUTTONS[b])
                keys=wanted;buttons=clicked
                dx=max(-40,min(40,int(p.get('dx',0))));dy=max(-40,min(40,int(p.get('dy',0))))
                if dx or dy:xd('mousemove_relative','--',str(dx),str(dy))
            return self.response(200,'ready')
        except (ValueError,TypeError,subprocess.TimeoutExpired,AttributeError):
            return self.response(400,'invalid')
def watchdog():
    global client,seq
    while time.time()<EXP:
        with lock:
            if client and time.monotonic()-seen>2.5:
                release();client=None;seq=-1
        time.sleep(.2)
    with lock:release()
    server.shutdown()
server=ThreadingHTTPServer(('127.0.0.1',6081),Handler)
threading.Thread(target=watchdog,daemon=True).start()
print('CONTROL_HTTP_READY',flush=True)
server.serve_forever()
PY
cat > "$ROOT/www/index.html" <<'HTML'
<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no"><meta name="referrer" content="no-referrer"><title>NAYLA PLAY · sesión privada</title>
<style>
:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#050607;color:#fff}*{box-sizing:border-box}body{margin:0;overflow:hidden;touch-action:none;user-select:none}#game{position:absolute;inset:0;background:#000;display:flex;align-items:center;justify-content:center}#game>div{width:100%;height:100%}#hud{position:absolute;inset:0;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;padding:max(10px,env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left))}.top{display:flex;align-items:center;justify-content:space-between;background:#06080ca3;border-radius:16px;padding:8px 12px;gap:9px;pointer-events:none;backdrop-filter:blur(8px)}.logo{font-weight:900;letter-spacing:.18em;font-size:12px}.logo span{color:#d2d8e3;letter-spacing:.06em}.status{font-size:11px;color:#bac7d7}.controls{display:flex;justify-content:space-between;align-items:end;gap:10px}.side{display:grid;grid-template-columns:repeat(2,auto);gap:8px;align-items:center}.stick{width:clamp(90px,18vw,150px);height:clamp(90px,18vw,150px);position:relative;border-radius:100%;background:radial-gradient(circle,#1117,#080a1066);border:1px solid #dee4ed89;touch-action:none;pointer-events:auto;box-shadow:inset 0 0 20px #fff1}.knob{position:absolute;width:42%;height:42%;top:29%;left:29%;border-radius:50%;border:1px solid #fff8;background:#c5ccdc55;pointer-events:none}.stick label{position:absolute;bottom:-15px;left:0;right:0;text-align:center;font-size:10px;color:#dce3ef;letter-spacing:.12em;pointer-events:none}button{touch-action:none;pointer-events:auto;border:1px solid #aeb9cc8c;background:#0c1420ad;border-radius:50%;color:#fff;min-width:44px;min-height:44px;display:grid;place-items:center;font-weight:800;font-size:10px;box-shadow:0 3px 12px #0009;backdrop-filter:blur(6px)}button:active,.held{background:#dbe6ff85;color:#08111e}.top button{border-radius:12px;padding:6px 10px;min-height:32px}.btns{display:grid;gap:7px;grid-template-columns:repeat(2,clamp(44px,8vw,68px));align-items:center}.btns button{width:100%;aspect-ratio:1}.btns .fire{border-color:#ff929a;color:#ffd6da}.middle{position:absolute;left:50%;bottom:max(12px,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:8px}.middle button{border-radius:12px;min-width:48px;padding:6px}.portrait{display:none;position:absolute;z-index:2;left:50%;top:18%;transform:translateX(-50%);background:#06080cbb;border-radius:12px;padding:10px;font-size:12px;white-space:nowrap;pointer-events:none}@media(orientation:portrait){.portrait{display:block}.controls{margin-bottom:17vh}.stick{width:27vw;height:27vw}.btns{grid-template-columns:repeat(2,12vw)}.middle{bottom:8vh}}#expired{display:none;position:absolute;inset:0;background:#03060af0;place-items:center;text-align:center;padding:30px;z-index:5}
</style></head><body><div id="game"></div><div id="hud"><div class="top"><div class="logo">♨ NAYLA <span>PLAY</span></div><div class="status" id="status">Conectando…</div><div class="status" id="remaining">--:--</div><button id="full" aria-label="Pantalla completa">AMPLIAR</button></div><div class="portrait">Gira tu teléfono para jugar en horizontal</div><div class="controls"><div class="side"><div class="stick" id="move" aria-label="Mover"><div class="knob"></div><label>MOVER</label></div><div class="btns"><button data-key="run">CORRER</button><button data-key="interact">ACCIÓN</button><button data-key="reload">RECARGAR</button><button data-key="inventory">INV.</button></div></div><div class="side"><div class="btns"><button data-button="aim">APUNTAR</button><button data-button="fire" class="fire">ATACAR</button><button data-key="map">MAPA</button><button data-key="back">VOLVER</button></div><div class="stick" id="look" aria-label="Mirar"><div class="knob"></div><label>MIRAR</label></div></div></div><div class="middle"><button data-key="pause">PAUSA</button></div></div><div id="expired">Sesión finalizada. No se puede jugar sin una nueva autorización.</div>
<script type="module">
import RFB from './core/rfb.js';import cfg from './session.js';
const $=x=>document.getElementById(x),game=$('game'),status=$('status');
const wsScheme=location.protocol==='https:'?'wss:':'ws:';
let videoReady=false,inputReady=false,stopped=false,look={x:0,y:0};
const keys=new Set(),buttons=new Set(),moveKeys=new Set(),heldKeys=new Set();
const rfb=new RFB(game,wsScheme+'//'+location.host+'/websockify',{credentials:{password:cfg.pin}});
rfb.scaleViewport=true;rfb.resizeSession=false;rfb.qualityLevel=7;rfb.compressionLevel=2;
rfb.addEventListener('connect',()=>{videoReady=true;refresh()});
rfb.addEventListener('disconnect',()=>{videoReady=false;refresh();release()});
rfb.addEventListener('securityfailure',()=>{status.textContent='Error de autenticación de vídeo'});
const client=crypto.randomUUID();let serial=0,inputBusy=false,lastSend=0;
const heldDirect=new Set(), XKEY={w:[119,'KeyW'],a:[97,'KeyA'],s:[115,'KeyS'],d:[100,'KeyD'],run:[0xffe1,'ShiftLeft'],interact:[32,'Space'],reload:[114,'KeyR'],inventory:[0xff09,'Tab'],pause:[0xff1b,'Escape'],map:[109,'KeyM'],back:[0xff08,'Backspace']};
function direct(wanted){if(!videoReady)return;for(const k of [...heldDirect])if(!wanted.has(k)){rfb.sendKey(...XKEY[k],false);heldDirect.delete(k)}for(const k of wanted)if(!heldDirect.has(k)){rfb.sendKey(...XKEY[k],true);heldDirect.add(k)}}
function refresh(){status.textContent=videoReady&&inputReady?'CONECTADO · GPU':videoReady?'Vídeo conectado · mando alternativo':inputReady?'Mando conectado · vídeo pendiente':'Conectando…'}
function payload(release=false){return {token:cfg.token,client,seq:++serial,release,keys:[...new Set([...moveKeys,...heldKeys])],buttons:[...buttons],dx:release?0:Math.round(look.x*17),dy:release?0:Math.round(look.y*17)}}
let revision=0,acked=-1;
async function pump(force=false){if(stopped||inputBusy)return;const now=performance.now();if(!force&&revision===acked&&!(look.x||look.y)&&now-lastSend<450)return;inputBusy=true;const rev=revision;lastSend=now;try{
const res=await fetch('/control',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'same-origin',body:JSON.stringify(payload()),signal:AbortSignal.timeout(2200)});
const obj=await res.json();if(!res.ok||obj.status!=='ready')throw Error(obj.status);if(!inputReady){direct(new Set());inputReady=true;refresh()}acked=rev;
}catch(e){inputReady=false;direct(new Set([...moveKeys,...heldKeys]));refresh()}finally{inputBusy=false}}
function updateKeys(){revision++;if(!inputReady)direct(new Set([...moveKeys,...heldKeys]));void pump(true)}
function updateButtons(){revision++;void pump(true)}
function release(){moveKeys.clear();heldKeys.clear();buttons.clear();look={x:0,y:0};direct(new Set());revision++;try{navigator.sendBeacon('/control',JSON.stringify(payload(true)))}catch{}document.querySelectorAll('.held').forEach(e=>e.classList.remove('held'));document.querySelectorAll('.knob').forEach(e=>e.style.transform='')}
function stick(id,apply,reset){const el=$(id),knob=el.querySelector('.knob');let pointer=null;function update(e){const b=el.getBoundingClientRect();let x=(e.clientX-b.left-b.width/2)/(b.width*.43),y=(e.clientY-b.top-b.height/2)/(b.height*.43);const n=Math.max(1,Math.hypot(x,y));x/=n;y/=n;knob.style.transform='translate('+x*b.width*.25+'px,'+y*b.height*.25+'px)';apply(x,y)}
el.addEventListener('pointerdown',e=>{if(pointer!==null)return;pointer=e.pointerId;el.setPointerCapture(pointer);e.preventDefault();update(e)});
el.addEventListener('pointermove',e=>{if(e.pointerId===pointer)update(e)});
function stop(e){if(e.pointerId!==pointer)return;pointer=null;knob.style.transform='';reset()}
for(const event of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(event,stop)}
stick('move',(x,y)=>{moveKeys.clear();if(y<-.28)moveKeys.add('w');if(y>.28)moveKeys.add('s');if(x<-.28)moveKeys.add('a');if(x>.28)moveKeys.add('d');updateKeys()},()=>{moveKeys.clear();updateKeys()});
stick('look',(x,y)=>{look={x:Math.abs(x)>.15?x:0,y:Math.abs(y)>.15?y:0}},()=>{look={x:0,y:0}});
for(const btn of document.querySelectorAll('[data-key],[data-button]')){let p=null;const isKey=!!btn.dataset.key,key=btn.dataset.key||btn.dataset.button,set=isKey?heldKeys:buttons,update=isKey?updateKeys:updateButtons;
btn.addEventListener('pointerdown',e=>{if(p!==null)return;p=e.pointerId;btn.setPointerCapture(p);set.add(key);btn.classList.add('held');update();e.preventDefault()});
function stop(e){if(e.pointerId!==p)return;p=null;set.delete(key);btn.classList.remove('held');update()}
for(const event of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(event,stop)}
setInterval(()=>void pump(),70);
function timer(){let n=Math.max(0,cfg.expires-Math.floor(Date.now()/1000));$('remaining').textContent=Math.floor(n/60)+':'+String(n%60).padStart(2,'0');if(!n&&!stopped){release();stopped=true;rfb.disconnect();$('expired').style.display='grid'}}
timer();setInterval(timer,1000);window.addEventListener('blur',release);document.addEventListener('visibilitychange',()=>{if(document.hidden)release()});window.addEventListener('pagehide',release);
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();if(screen.orientation?.lock)try{await screen.orientation.lock('landscape')}catch{}}catch{}}
</script></body></html>
HTML
python3 - "$ROOT/www/index.html" "$ROOT/www/session.js" <<'PY'
import sys
from pathlib import Path
html,js=map(Path,sys.argv[1:]); config=js.read_text().removeprefix('export default ')
html.write_text(html.read_text().replace("import cfg from './session.js';",'const cfg='+config))
js.unlink()
PY
# Localhost only: the external Cloudflare Access rule is required for both paths.
# Server processes time out independently and never expose the provider token.
timeout "$TTL" x11vnc -display "$DISPLAY" -auth guess -rfbport 5901 -localhost -forever -shared -rfbauth "$ROOT/passwd" -noxdamage -quiet >"$ROOT/vnc.log" 2>&1 &
VNC_PID=$!
timeout "$TTL" websockify --web "$ROOT/www" 127.0.0.1:6080 127.0.0.1:5901 >"$ROOT/web.log" 2>&1 &
WEB_PID=$!
timeout "$TTL" python3 "$ROOT/control.py" "$HOST" "$TOKEN" "$EXPIRES" >"$ROOT/control.log" 2>&1 &
CTL_PID=$!
sleep 3
for p in "$VNC_PID" "$WEB_PID" "$CTL_PID"; do kill -0 "$p" || { echo "NAYLA_PILOT_START_FAILED $ROOT"; exit 1; }; done
echo "NAYLA_PILOT_READY $ROOT EXPIRES=$EXPIRES"
wait
