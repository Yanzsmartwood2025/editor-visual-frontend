const rootDesk='http://localhost:16100';
const rootRec='http://localhost:18763';
const plain=(body,status)=>new Response(body,{status,headers:{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'}});
const page='<!doctype html><html lang="es"><meta charset="utf-8"><title>Grabación privada AJN</title><h1>Grabación privada de un minuto</h1><p>Verifica que cargue el escritorio antes de abrirlo. Si se corta la red, puedes volver a entrar a la misma GPU.</p><p>Deja la música del concierto sonando antes de grabar. No se transmite.</p><form action="/ajn-control/start" method="post"><button>Grabar 60 segundos</button></form><p><a href="/ajn-control/desktop-status">Comprobar escritorio</a> · <a href="/ajn-control/status">Estado de la grabación</a> · <a href="/ajn-control/recording.mp4">Descargar el video</a> · <a href="/">Volver al escritorio</a></p>';
export default {
 async fetch(req,env,ctx){
   const url=new URL(req.url);
   const expected=env.OPERATOR_EMAIL?.trim().toLowerCase();
   const identity=await ctx.access?.getIdentity().catch(()=>null);
   if(!expected||identity?.email?.toLowerCase()!==expected)return plain('Acceso privado.',403);
   if(!Number.isFinite(Number(env.EXPIRES_MS))||Date.now()>=Number(env.EXPIRES_MS))return plain('Prueba vencida.',410);
   if(url.pathname==='/ajn-control'&&req.method==='GET')
     return new Response(page,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
   if(url.pathname==='/ajn-control/desktop-status'&&req.method==='GET'&&!url.search){
     try {
       // The control HTML is static; only the protected upstream can confirm
       // that the desktop HTTP service really answered for this operator.
       const desktop=await env.DESKTOP.fetch(rootDesk+'/',{method:'GET',redirect:'manual',signal:AbortSignal.timeout(3000)});
       const reachable=desktop.status===200 && /^text\/html\b/i.test(desktop.headers.get('Content-Type')??'');
       if(desktop.body)await desktop.body.cancel();
       if(reachable)return plain('El escritorio respondió. Abre el escritorio para verificar el video.',200);
     }catch{}
     return plain('El escritorio aún no responde. Si acaba de arrancar o se cortó, espera a que se reconecte.',503);
   }
   const recPaths=new Map([['/ajn-control/start','POST'],['/ajn-control/status','GET'],['/ajn-control/recording.mp4','GET']]);
   const capture=url.pathname.startsWith('/ajn-control/');
   const socket=req.headers.get('Upgrade')?.toLowerCase()==='websocket';
   if(capture){
     if(recPaths.get(url.pathname)!==req.method||url.search)return plain('Ruta no disponible.',404);
   }else if(!['GET','HEAD'].includes(req.method))return plain('Método no permitido.',405);
   if((socket||req.method==='POST')&&req.headers.get('Origin')!==url.origin)return plain('Origen no autorizado.',403);
   if(socket&&capture)return plain('Ruta no disponible.',404);
   const upstream=capture?env.RECORDING:env.DESKTOP;
   if(!upstream)return plain('Escritorio no disponible.',503);
   const h=new Headers();
   for(const name of (socket?['Upgrade','Sec-WebSocket-Protocol']:['Accept','Range'])) {
     const value=req.headers.get(name);
     if(value)h.set(name,value);
   }
   try {
     // Never pass the operator's cookie, access token or arbitrary host to a rental.
     const response=await upstream.fetch((capture?rootRec:rootDesk)+url.pathname+url.search,
       {method:req.method,headers:h,redirect:'manual'});
     if(response.status===101&&socket&&response.webSocket)return response;
     if(socket)return plain('No se pudo abrir el escritorio en tiempo real.',502);
     if(response.status>=300&&response.status<400)return plain('Redirección inesperada.',502);
     const headers=new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
     for (const key of ['Content-Type','Content-Length','Content-Range','Accept-Ranges','Content-Disposition']){
       const v=response.headers.get(key);if(v)headers.set(key,v);
     }
     if(capture)headers.set('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
     return new Response(response.body,{status:response.status,headers});
   }catch{return plain('El escritorio aún no responde.',503);}
 }
};
