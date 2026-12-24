// Server-side only. Call solely after verifying an authenticated, paid/approved
// lease and reserving its relay budget in the durable control plane.
// Never expose the TURN key to a rented VM, browser, logs, or public route.
const STUN = ['stun:stun.cloudflare.com:3478','stun:stun.cloudflare.com:443'];
const TURN = new Set([
 'turn:turn.cloudflare.com:3478?transport=udp','turn:turn.cloudflare.com:443?transport=udp',
 'turn:turn.cloudflare.com:3478?transport=tcp','turn:turn.cloudflare.com:80?transport=tcp',
 'turns:turn.cloudflare.com:5349?transport=tcp','turns:turn.cloudflare.com:443?transport=tcp',
]);
const text = (x, min, max) => typeof x==='string' && x.length>=min && x.length<=max && !/[\x00-\x20\x7f]/.test(x);
function validate(lease) {
 if (!lease || lease.authorized!==true || lease.active!==true ||
     !/^[a-z0-9-]{6,64}$/.test(lease.id) || !Number.isInteger(lease.remainingSeconds) ||
     lease.remainingSeconds<60 || lease.remainingSeconds>3600 ||
     !Number.isFinite(lease.maxBitrateMbps) || lease.maxBitrateMbps<1 || lease.maxBitrateMbps>8)
   throw new Error('AJN_LEASE_NOT_AUTHORIZED');
}
export function sanitizeIce(response) {
 if (!Array.isArray(response?.iceServers)) throw new Error('AJN_TURN_RESPONSE_INVALID');
 const relay=[];
 for(const s of response.iceServers) {
   const urls=(Array.isArray(s.urls)?s.urls:[s.urls]).filter(u=>TURN.has(u));
   if(urls.length) {
     if(!text(s.username,1,126)||!text(s.credential,16,512)) throw new Error('AJN_TURN_CREDENTIAL_INVALID');
     relay.push({urls:[...new Set(urls)],username:s.username,credential:s.credential});
   }
 }
 if(!relay.length) throw new Error('AJN_TURN_NO_ALLOWED_RELAY');
 return {iceServers:[{urls:STUN},...relay],iceTransportPolicy:'all'};
}
export async function prepareRtc(lease, secretBinding, fetcher=fetch) {
 validate(lease);
 const direct={iceServers:[{urls:STUN}],iceTransportPolicy:'all'};
 // Worst-case traffic at cap plus 10% overhead; no reliance on free tier alone.
 const requiredGb=lease.maxBitrateMbps*lease.remainingSeconds/8000*1.10;
 if (lease.relayAuthorized!==true || !Number.isFinite(lease.relayReservedGb) ||
     lease.relayReservedGb<requiredGb) return {config:direct,relay:false,requiredGb};
 const key=JSON.parse(await secretBinding.get());
 if(!/^[a-f0-9]{32}$/.test(key.keyId)||!text(key.secret,32,1024)) throw new Error('AJN_TURN_SECRET_INVALID');
 const res=await fetcher('https://rtc.live.cloudflare.com/v1/turn/keys/'+key.keyId+'/credentials/generate-ice-servers',{
  method:'POST',headers:{Authorization:'Bearer '+key.secret,'Content-Type':'application/json'},
  body:JSON.stringify({ttl:lease.remainingSeconds+60,customIdentifier:lease.id})
 });
 if(!res.ok) throw new Error('AJN_TURN_ISSUE_FAILED');
 return {config:sanitizeIce(await res.json()),relay:true,requiredGb};
}
// Called on the backend, never returned as JSON to an unauthenticated client.
// Only temporary credentials, not the Cloudflare key, go into the guest.
export function buildWebrtcGuest(order, prepared, hardSeconds) {
 if(!order?.env||typeof order.env!=='object'||!prepared?.config ||
    !Number.isInteger(hardSeconds)||hardSeconds<60||hardSeconds>3600)
   throw new Error('AJN_INVALID_GUEST');
 const appId=order.appId??0;
 if (!Number.isInteger(appId)||appId<0||appId>4294967295) throw new Error('AJN_INVALID_GAME_APP_ID');
 const string=JSON.stringify(prepared.config);
 if(string.length>10000||prepared.config.iceTransportPolicy!=='all') throw new Error('AJN_INVALID_ICE_CONFIG');
 return {...order,env:{...order.env,'-p 59000:59000/udp':'1',
   AJN_LEASE_SECONDS:String(hardSeconds),AJN_GAME_APP_ID:String(appId),AJN_RTC_CONFIG_B64:btoa(string)}};
}

// Only the private broker chooses the pinned template commit and digest.
// This replaces a stale onstart script; no rental is issued by this function.
export function buildTouchGuest(order, prepared, hardSeconds, templateCommit, templateSha) {
 if (!/^[a-f0-9]{40}$/.test(templateCommit)||!/^([a-f0-9]{64})$/.test(templateSha))
   throw new Error("AJN_TEMPLATE_PIN_REQUIRED");
 const next=buildWebrtcGuest(order,prepared,hardSeconds);
 const url="https://raw.githubusercontent.com/Yanzsmartwood2025/editor-visual-frontend/"+templateCommit+"/ops/nayla-selkies-2.3.1-touch-webrtc-template.sh";
 next.onstart=[
   "#!/bin/bash","set -euo pipefail","umask 077",
   "f=$(mktemp /tmp/ajn-selkies-touch.XXXXXX)",
   "trap 'rm -f \"$f\"' EXIT",
   'curl --fail --silent --show-error --location --proto "=https" --proto-redir "=https" --connect-timeout 15 --max-time 90 "'+url+'" -o "$f"',
   "printf '%s  %s\\n' '"+templateSha+"' \"$f\" | sha256sum --check --status",
   'bash "$f"'
 ].join("\n")+"\n";
 return next;
}
