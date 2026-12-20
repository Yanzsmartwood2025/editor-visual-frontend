// Only enabled when an isolated private VPC Service is explicitly bound to the pilot.
const target='http://localhost:18761/';
const deny=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
export async function vpcSocket(request,env,ctx) {
  const url=new URL(request.url);
  if(url.pathname!=='/socket-check/vpc'||url.search)return deny(404);
  if(request.method!=='GET')return deny(405);
  const person=await ctx.access?.getIdentity().catch(()=>null);
  if(!env.DESKTOP_CANARY_OPERATOR||
     person?.email?.toLowerCase()!==env.DESKTOP_CANARY_OPERATOR.trim().toLowerCase()||
     request.headers.get('Origin')!==url.origin||url.protocol!=='https:')return deny(403);
  if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return deny(426);
  if(!env.DESKTOP_SOCKET_VPC)return deny(503);
  try{
    // No cookies, tokens, browser-supplied target, or redirect is passed on.
    const upstream=await env.DESKTOP_SOCKET_VPC.fetch(target,{method:'GET',
      headers:{Upgrade:'websocket'},redirect:'manual',signal:AbortSignal.timeout(3000)});
    return upstream.status===101&&!upstream.redirected&&upstream.webSocket?upstream:deny(502);
  }catch{return deny(503);}
}
