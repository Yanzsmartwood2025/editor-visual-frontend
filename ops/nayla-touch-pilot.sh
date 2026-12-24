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
import asyncio,json,os,sys,time,hmac,subprocess
import websockets
HOST,TOKEN,EXP=sys.argv[1],sys.argv[2],int(sys.argv[3])
KEYS={'w':'w','a':'a','s':'s','d':'d','run':'Shift_L','interact':'space','reload':'r','inventory':'Tab','pause':'Escape','map':'m','back':'BackSpace'}
BUTTONS={'aim':'3','fire':'1'}
active=None
def xd(*args):
    subprocess.run(['xdotool',*args],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=2,check=False)
async def handler(ws,path):
    global active
    keys=set(); buttons=set()
    try:
        if path!='/control' or time.time()>=EXP or active is not None:
            await ws.close(1008,'Unavailable'); return
        data=json.loads(await asyncio.wait_for(ws.recv(),5))
        if not isinstance(data,dict) or not hmac.compare_digest(str(data.get('token','')),TOKEN):
            await ws.close(1008,'Unauthorized'); return
        if active is not None:
            await ws.close(1008,'Busy'); return
        active=ws
        await ws.send(json.dumps({'type':'ready','expires':EXP}))
        while time.time()<EXP:
            try: raw=await asyncio.wait_for(ws.recv(),min(6,max(.1,EXP-time.time())))
            except asyncio.TimeoutError:
                for k in keys: xd('keyup',KEYS[k])
                for b in buttons: xd('mouseup',BUTTONS[b])
                keys.clear();buttons.clear();continue
            p=json.loads(raw)
            if not isinstance(p,dict): continue
            kind=p.get('type')
            if kind=='keys':
                wanted=set(x for x in p.get('keys',[]) if x in KEYS)
                for k in keys-wanted: xd('keyup',KEYS[k])
                for k in wanted-keys: xd('keydown',KEYS[k])
                keys=wanted
            elif kind=='buttons':
                wanted=set(x for x in p.get('buttons',[]) if x in BUTTONS)
                for b in buttons-wanted: xd('mouseup',BUTTONS[b])
                for b in wanted-buttons: xd('mousedown',BUTTONS[b])
                buttons=wanted
            elif kind=='look':
                dx=max(-40,min(40,int(p.get('dx',0))))
                dy=max(-40,min(40,int(p.get('dy',0))))
                if dx or dy: xd('mousemove_relative','--',str(dx),str(dy))
            elif kind=='release':
                for k in keys: xd('keyup',KEYS[k])
                for b in buttons: xd('mouseup',BUTTONS[b])
                keys.clear();buttons.clear()
        await ws.close(1000,'Session expired')
    except (asyncio.TimeoutError,websockets.ConnectionClosed,ValueError,TypeError,subprocess.TimeoutExpired): pass
    finally:
        for k in keys: xd('keyup',KEYS[k])
        for b in buttons: xd('mouseup',BUTTONS[b])
        if active is ws: active=None
async def main():
    async with websockets.serve(handler,'127.0.0.1',6081,origins=['https://'+HOST],max_size=2048,max_queue=8,ping_interval=15,ping_timeout=10):
        await asyncio.sleep(max(0,EXP-time.time()))
asyncio.run(main())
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
const ws=new WebSocket(wsScheme+'//'+location.host+'/control');
function send(v){if(ws.readyState===1&&inputReady&&!stopped)ws.send(JSON.stringify(v))}
function refresh(){status.textContent=videoReady&&inputReady?'CONECTADO · GPU':videoReady?'Vídeo conectado · mando pendiente':inputReady?'Mando conectado · vídeo pendiente':'Conectando…'}
ws.onopen=()=>ws.send(JSON.stringify({token:cfg.token}));
ws.onmessage=e=>{try{if(JSON.parse(e.data).type==='ready'){inputReady=true;refresh()}}catch{}};
ws.onclose=()=>{inputReady=false;release();refresh();if(!stopped)status.textContent='Mando desconectado'};
ws.onerror=()=>{status.textContent='Error de conexión del mando'};
function updateKeys(){send({type:'keys',keys:[...new Set([...moveKeys,...heldKeys])]})}
function updateButtons(){send({type:'buttons',buttons:[...buttons]})}
function release(){moveKeys.clear();heldKeys.clear();buttons.clear();look={x:0,y:0};send({type:'release'});document.querySelectorAll('.held').forEach(e=>e.classList.remove('held'));document.querySelectorAll('.knob').forEach(e=>e.style.transform='')}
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
setInterval(()=>{if(look.x||look.y)send({type:'look',dx:Math.round(look.x*17),dy:Math.round(look.y*17)})},70);
setInterval(()=>{if(inputReady){updateKeys();updateButtons()}},1500)
function timer(){let n=Math.max(0,cfg.expires-Math.floor(Date.now()/1000));$('remaining').textContent=Math.floor(n/60)+':'+String(n%60).padStart(2,'0');if(!n&&!stopped){release();stopped=true;rfb.disconnect();ws.close();$('expired').style.display='grid'}}
timer();setInterval(timer,1000);window.addEventListener('blur',release);document.addEventListener('visibilitychange',()=>{if(document.hidden)release()});window.addEventListener('pagehide',release);
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();if(screen.orientation?.lock)try{await screen.orientation.lock('landscape')}catch{}}catch{}}
</script></body></html>
HTML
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
