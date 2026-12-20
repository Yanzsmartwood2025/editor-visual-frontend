import { DurableObject } from 'cloudflare:workers';

const MAX=96*1024;
const FRESH=3500;
const onlyId=/^[a-z0-9-]{12,60}$/i;
const isKey=/^[a-f0-9]{64}$/;
const text=(body,status)=>new Response(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Type':'text/plain; charset=utf-8'}});
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

async function authorized(request, secret){
  const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!isKey.test(secret??'')||!token)return false;
  // Verify with the platform HMAC implementation; no direct secret comparison.
  const e=new TextEncoder(),alg={name:'HMAC',hash:'SHA-256'};
  const [candidate,expected]=await Promise.all([token,secret].map(k=>crypto.subtle.importKey('raw',e.encode(k),alg,false,['sign','verify'])));
  const challenge=crypto.getRandomValues(new Uint8Array(32));
  const proof=await crypto.subtle.sign('HMAC',candidate,challenge);
  return crypto.subtle.verify('HMAC',expected,proof,challenge);
}
const before=(env)=>/^[0-9]{13}$/.test(env.DEADLINE??'') && Date.now() < Number(env.DEADLINE);

export function scopedRequest(req,env){
  const url=new URL(req.url);
  if(url.search||!onlyId.test(env.ROOM??''))return null;
  if(url.pathname==='/frame'&&req.method==='PUT')return {role:'publish',key:env.PUBLISH_KEY,path:url.pathname};
  if(url.pathname==='/frame'&&req.method==='GET')return {role:'read',key:env.VIEW_KEY,path:url.pathname};
  if(url.pathname==='/status'&&req.method==='GET')return {role:'read',key:env.VIEW_KEY,path:url.pathname};
  return null;
}

export default {
  async fetch(request,env){
    const route=scopedRequest(request,env);
    if(!route)return text('No disponible',404);
    if(!before(env))return text('Prueba vencida',410);
    if(!await authorized(request,route.key))return text('Acceso privado',403);

    // Forward only operation data to a single test object; no token, URL from
    // the caller, cookies or arbitrary destination leave the public entry.
    const attributes=Object.fromEntries(['Content-Type','Content-Length','X-Frame-Id'].flatMap(name=>{
      const x=request.headers.get(name);return x===null?[]:[[name,x]];
    }));
    if(route.role==='publish'&&(!/^image\/jpeg$/i.test(attributes['Content-Type']??'')||
       !/^[0-9]{1,6}$/.test(attributes['Content-Length']??'')||
       Number(attributes['Content-Length'])>MAX||!onlyId.test(attributes['X-Frame-Id']??'')))return text('Trama no válida',400);
    return env.FRAMES.getByName(env.ROOM).fetch(new Request('https://internal.invalid'+route.path,{
      method:request.method,headers:attributes,...(route.role==='publish'?{body:request.body,duplex:'half'}:{})
    }));
  }
};

export class Frames extends DurableObject {
  async fetch(req){
    if(!before(this.env))return text('Prueba vencida',410);
    const path=new URL(req.url).pathname;
    if(req.method==='PUT'&&path==='/frame'){
      const reader=req.body?.getReader();
      if(!reader)return text('Trama vacía',400);
      const chunks=[];
      let size=0;
      for(;;){
        const r=await reader.read();
        if(r.done)break;
        size+=r.value.byteLength;
        if(size>MAX){await reader.cancel();return text('Trama demasiado grande',413);}
        chunks.push(r.value);
      }
      const image=new Uint8Array(size);
      let offset=0;for(const bytes of chunks){image.set(bytes,offset);offset+=bytes.byteLength;}
      if(size<4||size!==Number(req.headers.get('Content-Length'))||
        image[0]!==255||image[1]!==216||image[size-2]!==255||image[size-1]!==217)return text('JPEG no válido',400);
      const id=req.headers.get('X-Frame-Id');
      if(!onlyId.test(id??''))return text('Identificador no válido',400);
      await this.ctx.storage.put('frame',{at:Date.now(),id,image});
      await this.ctx.storage.setAlarm(Number(this.env.DEADLINE)+1000);
      return json({accepted:true,id});
    }
    if(req.method==='GET'&&(path==='/status'||path==='/frame')){
      const frame=await this.ctx.storage.get('frame');
      const age=frame?Date.now()-frame.at:Infinity;
      if(!frame||age<0||age>FRESH)
         return path==='/status'?json({ready:false,state:'waiting_for_new_frame'},503):text('No hay imagen reciente',503);
      return path==='/status'?json({ready:true,id:frame.id,age_ms:age}):
         new Response(frame.image,{headers:{'Content-Type':'image/jpeg','X-Frame-Id':frame.id,
           'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
    }
    return text('No disponible',404);
  }
  async alarm(){await this.ctx.storage.deleteAll();}
}
