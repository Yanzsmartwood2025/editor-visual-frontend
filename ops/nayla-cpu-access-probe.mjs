// Isolated fixture; no GPU, production data, credentials, or side effects.
// The temporary host must be protected by its own Cloudflare Access Service Auth policy.
const HOST = 'diag-prueba-cpu.ajnliq128.com';
const LEASE = 'ajn-cpu-probe-20261224';
const enc = new TextEncoder();
function reply(status, payload){
  return Response.json(payload,{status,headers:{'Cache-Control':'no-store','X-AJN-Diagnostic-Origin':'cpu-probe-v1'}});
}
function unhex(str){
  if(typeof str !== 'string' || !/^[a-f0-9]{64}$/.test(str))return null;
  return Uint8Array.from(str.match(/../g),s=>Number.parseInt(s,16));
}
function hex(bytes){return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
export default {
  async fetch(req,env){
    const url=new URL(req.url);
    if(url.hostname!==HOST || url.protocol!=='https:' || url.pathname!=='/status' || url.search || req.method!=='GET')return reply(404,{ok:false});
    if(!req.headers.has('Cf-Access-Jwt-Assertion'))return reply(401,{ok:false});
    const at=req.headers.get('X-AJN-Time');
    const nonce=req.headers.get('X-AJN-Nonce');
    const sig=unhex(req.headers.get('X-AJN-Signature'));
    const rawKey=unhex(env.DIAG_HMAC);
    if(!rawKey || !sig || !/^\d{10}$/.test(at||'') || Math.abs(Date.now()/1000-Number(at))>30 || !/^[A-Za-z0-9_-]{16,128}$/.test(nonce||''))return reply(401,{ok:false});
    const key=await crypto.subtle.importKey('raw',rawKey,{name:'HMAC',hash:'SHA-256'},false,['verify']);
    const empty=hex(await crypto.subtle.digest('SHA-256',new Uint8Array()));
    const msg=enc.encode('GET\n/status\n'+at+'\n'+nonce+'\n'+empty);
    if(!await crypto.subtle.verify('HMAC',key,sig,msg))return reply(401,{ok:false});
    return reply(200,{ok:true,lease:LEASE,approved:false,fixture:'synthetic',gpu:false});
  }
};
