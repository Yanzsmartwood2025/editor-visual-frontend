import assert from 'node:assert/strict';
import {prepareRtc, sanitizeIce, buildWebrtcGuest} from './nayla-webrtc-lease.mjs';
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
