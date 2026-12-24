import assert from 'node:assert/strict';
import {prepareRtc, sanitizeIce, buildWebrtcGuest, buildTouchGuest} from './nayla-touch-webrtc-lease.mjs';
const lease={id:'test-lease-001',authorized:true,active:true,remainingSeconds:1800,maxBitrateMbps:6,relayAuthorized:true,relayReservedGb:2};
const secret={get:async()=>JSON.stringify({keyId:'a'.repeat(32),secret:'s'.repeat(64)})};
const fake=async (url,opts)=>{
 assert.match(url,/generate-ice-servers$/);
 assert.equal(JSON.parse(opts.body).ttl,1860);
 assert.equal(JSON.parse(opts.body).customIdentifier,lease.id);
 return {ok:true,json:async()=>({iceServers:[
  {urls:['stun:stun.cloudflare.com:3478']},
  {urls:['turn:turn.cloudflare.com:3478?transport=udp','turns:turn.cloudflare.com:443?transport=tcp','turn:bad.example:3478'],username:'demo-user',credential:'demo-credential-012345'}
 ]})};
};
for(const bad of [{authorized:false},{active:false},{id:'../bad'},{remainingSeconds:0},{remainingSeconds:3601},{maxBitrateMbps:100}]) await assert.rejects(()=>prepareRtc({...lease,...bad},secret,fake),/AJN_LEASE/);
const noRelay=await prepareRtc({...lease,relayReservedGb:0}, {get:()=>assert.fail()},()=>assert.fail());assert.equal(noRelay.relay,false);assert.equal(noRelay.config.iceServers.length,1);
const disabled=await prepareRtc({...lease,relayAuthorized:false}, {get:()=>assert.fail()},()=>assert.fail());assert.equal(disabled.relay,false);
const rtc=await prepareRtc(lease,secret,fake);assert.equal(rtc.relay,true);assert.equal(rtc.config.iceTransportPolicy,'all');assert.equal(rtc.config.iceServers[1].urls.length,2);
const order=buildWebrtcGuest({env:{AJN_LEASE_PASSWORD:'fake'}},rtc,2700);
assert.equal(order.env['-p 59000:59000/udp'],'1');
assert.equal(order.env.AJN_LEASE_SECONDS,'2700');
assert.equal(atob(order.env.AJN_RTC_CONFIG_B64),JSON.stringify(rtc.config));
assert(!JSON.stringify(order).includes('s'.repeat(64)));
assert.throws(()=>sanitizeIce({iceServers:[{urls:'turn:invalid.example:3478'}]}),/NO_ALLOWED/);
assert.throws(()=>sanitizeIce({iceServers:[{urls:'turn:turn.cloudflare.com:3478?transport=udp',username:'',credential:'bad'}]}),/CREDENTIAL_INVALID/);
await assert.rejects(()=>prepareRtc(lease,secret,async()=>({ok:false})),/ISSUE_FAILED/);
assert.throws(()=>buildWebrtcGuest({env:{}},rtc,3601),/INVALID_GUEST/);
console.log('PASS: 15 groups; gated session/relay, allowlisted TURN, direct fallback, UDP mapping, hard duration, no master key in VM');
assert.equal(order.env.AJN_GAME_APP_ID,"0");
for (const appId of [1168280,1815780,730,4294967295]) {
 const got=buildWebrtcGuest({appId,env:{}},rtc,1800);
 assert.equal(got.env.AJN_GAME_APP_ID,String(appId));
}
for (const appId of ["1168280",-1,4294967296,0.5,"steam://install/123;ls"]) {
 assert.throws(()=>buildWebrtcGuest({appId,env:{}},rtc,1800),/INVALID_GAME_APP_ID/);
}
console.log("PASS: current AppID dynamic and probe default, injection rejected");
const pin=buildTouchGuest({appId:1815780,env:{AJN_LEASE_PASSWORD:"local-fake-pass"},onstart:"old"},rtc,2700,"b".repeat(40),"c".repeat(64));
assert.match(pin.onstart,/nayla-selkies-2.3.1-touch-webrtc-template.sh/);
assert.match(pin.onstart,/sha256sum --check --status/);
assert.equal(pin.env.AJN_GAME_APP_ID,"1815780");
assert(!pin.onstart.includes("local-fake-pass"));
assert.throws(()=>buildTouchGuest({env:{}},rtc,2700,"bad","c".repeat(64)),/PIN_REQUIRED/);
assert.throws(()=>buildTouchGuest({env:{}},rtc,2700,"b".repeat(40),"bad"),/PIN_REQUIRED/);
console.log("PASS: pinned onstart, stale boot replaced, no password embedded");
