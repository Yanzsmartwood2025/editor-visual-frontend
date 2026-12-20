const page='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nayla · conexión en tiempo real</title><main><h1>Comprobación del enlace privado</h1><p>Prueba del canal en vivo sin alquilar GPU ni abrir el escritorio.</p><button id="try">Probar conexión</button><p id="status" role="status">Esperando prueba.</p></main><script src="/socket-check/client.js"></script></html>';
const client=`document.getElementById('try').addEventListener('click',()=>{
  const button=document.getElementById('try'),status=document.getElementById('status');
  button.disabled=true;status.textContent='Conectando...';
  let done=false,ws,timer;
  function finish(message){if(done)return;done=true;clearTimeout(timer);button.disabled=false;status.textContent=message;if(ws&&ws.readyState===1)ws.close(1000);}
  try {
    ws=new WebSocket('wss://'+location.host+'/socket-check/ping');
    timer=setTimeout(()=>{if(ws&&ws.readyState<2)ws.close();finish('No se confirmó la conexión a tiempo.');},8000);
    ws.addEventListener('open',()=>ws.send('nayla-ping-v1'));
    ws.addEventListener('message',e=>finish(e.data==='nayla-pong-v1'?'Conexión en tiempo real verificada.':'Respuesta inesperada.'));
    ws.addEventListener('error',()=>finish('No se pudo abrir la conexión.'));
    ws.addEventListener('close',()=>finish('La conexión se cerró antes de responder.'));
  } catch {finish('El navegador no pudo iniciar la prueba.');}
});`;

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const empty=status=>new Response(null,{status,headers});
function upgradeResponse(server,client,ctx) {
  server.accept();
  let complete=false;
  const finish=(code,note)=>{if(complete)return;complete=true;try{server.close(code,note);}catch{}};
  const lifetime=new Promise(resolve=>{
    const timer=setTimeout(()=>{finish(1008,'Timeout');resolve();},8000);
    for(const type of ['close','error']) server.addEventListener(type,()=>{complete=true;clearTimeout(timer);resolve();},{once:true});
    server.addEventListener('message',event=>{
      if(complete)return;
      if(event.data==='nayla-ping-v1'){server.send('nayla-pong-v1');finish(1000,'Complete');}
      else finish(1008,'Not allowed');
      clearTimeout(timer);resolve();
    },{once:true});
  });
  ctx.waitUntil(lifetime);
  return new Response(null,{status:101,webSocket:client});
}

export async function socketCheck(request,env,ctx,upgrade=(ctx)=>{
  const {0:client,1:server}=new WebSocketPair();
  return upgradeResponse(server,client,ctx);
}) {
  const url=new URL(request.url);
  if(!['/socket-check','/socket-check/client.js','/socket-check/ping'].includes(url.pathname)||url.search)
    return empty(404);
  if(request.method!=='GET')return empty(405);
  const expected=env.DESKTOP_CANARY_OPERATOR?.trim().toLowerCase();
  const identity=await ctx.access?.getIdentity().catch(()=>null);
  if(!expected||identity?.email?.toLowerCase()!==expected) return empty(403);
  if(url.pathname==='/socket-check/ping'){
    if(request.headers.get('Origin')!==url.origin || url.protocol!=='https:')return empty(403);
    if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return empty(426);
    return upgrade(ctx);
  }
  if(url.pathname.endsWith('.js'))return new Response(client,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
  return new Response(page,{headers:{...headers,'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self' wss://"+url.host+"; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}
