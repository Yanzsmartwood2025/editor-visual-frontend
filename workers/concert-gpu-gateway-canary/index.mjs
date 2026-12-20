import {vpcSocket} from './vpc-socket.mjs';
import {socketCheck} from './socket-check.mjs';
// The canary never forwards traffic or returns private origin data to the browser.
const probeUrl = 'http://desktop-canary.invalid/healthz';
const response = status => new Response(null,{status,headers:{'Cache-Control':'no-store'}});
export default {
  async fetch(request,env,ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/socket-check/vpc') return vpcSocket(request,env,ctx);
    if (url.pathname === '/socket-check' || url.pathname.startsWith('/socket-check/')) return socketCheck(request,env,ctx);
    if (url.pathname !== '/probe' || url.search) return response(404);
    if (request.method !== 'HEAD') return response(405);
    const allowedEmail = env.DESKTOP_CANARY_OPERATOR?.trim().toLowerCase();
    const identity = await ctx.access?.getIdentity().catch(()=>null);
    if (!allowedEmail || identity?.email?.toLowerCase() !== allowedEmail) return response(403);
    // Cloudflare's VPC Service binding pins the actual target. No URL supplied by the caller.
    if (!env.DESKTOP_CANARY) return response(503);
    try {
      const result = await env.DESKTOP_CANARY.fetch(probeUrl,{method:'HEAD',redirect:'manual',
        signal:AbortSignal.timeout(3000)});
      return response(result.status===204 && !result.redirected &&
        result.headers.get('x-ajn-canary')==='vpc-only' ? 204 : 503);
    } catch {
      return response(503);
    }
  }
};
