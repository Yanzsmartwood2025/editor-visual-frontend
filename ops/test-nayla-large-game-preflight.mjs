import assert from 'node:assert/strict';
import {RE4_PLANNING_PROFILE as p,quoteGameMachine,buildQuotedGameGuest} from './nayla-large-game-preflight.mjs';
const offer={id:123,x86_64:true,uinput:true,udp:true,vramGb:8,ramGb:32,diskGb:180,downloadMbps:1000,
computeAndDiskUsdPerHour:.12,rxUsdPerGb:.00005,txUsdPerGb:.001,relayUsdPerGb:0};
const q=quoteGameMachine(p,offer,.20);
assert(q.totalUsd<=.20);assert(q.rxLimitBytes>17e9);assert.equal(q.appId,2050650);
for(const bad of [{diskGb:100},{vramGb:6},{ramGb:8},{downloadMbps:200},{udp:false},{uinput:false},{x86_64:false},{rxUsdPerGb:0.10},{relayUsdPerGb:.05},{rxUsdPerGb:undefined}])
 assert.throws(()=>quoteGameMachine(p,{...offer,...bad},.20));
for(const bad of [{maxRxBytes:17e9},{maxRxBytes:151e9},{maxTxBytes:6e9},{seconds:3601},{targetDiskGb:130}])
 assert.throws(()=>quoteGameMachine({...p,...bad},offer,.20));
const prep={relay:true,requiredGb:3.9,config:{iceServers:[{urls:['stun:stun.cloudflare.com:3478']}],iceTransportPolicy:'all'}};
const a={authorized:true,reserved:true,leaseId:'valid-test-lease',remainingSeconds:3600,quote:q};
const order={appId:2050650,offerId:123,env:{AJN_RX_LIMIT_BYTES:'999999999999999'}};
const build=(o=order,app=a,p=prep)=>buildQuotedGameGuest(o,p,app,'a'.repeat(40),'b'.repeat(64));
const g=build();
assert.equal(g.env.AJN_RX_LIMIT_BYTES,'135000000000');
assert.equal(g.env.AJN_TX_LIMIT_BYTES,'5000000000');
assert.equal(g.env.AJN_GAME_APP_ID,'2050650');
assert.equal(g.env.AJN_VIEWPORT,'1600x720');
assert.equal(g.env.AJN_STREAM_DEFAULT,'webrtc');
assert.equal(build(order,a,{...prep,relay:false}).env.AJN_STREAM_DEFAULT,'websockets');
assert.equal(build(order,{...a,quote:{...q,viewport:'1280x720'}}).env.AJN_VIEWPORT,'1280x720');
assert.throws(()=>build(order,{...a,quote:{...q,viewport:'4096x4096'}}),/INVALID_VIEWPORT/);
for(const bad of [{authorized:false},{reserved:false},{quote:{...q,totalUsd:.30}},{quote:{...q,rxReserveGb:1}},{quote:{...q,relayReserveGb:0}},{remainingSeconds:1800}])
 assert.throws(()=>build(order,{...a,...bad}),/QUOTE_REQUIRED/);
assert.throws(()=>build({...order,appId:1168280}),/QUOTE_REQUIRED/);
assert.throws(()=>build({...order,offerId:456}),/QUOTE_REQUIRED/);
console.log('PASS: profile, 10 incompatible/overbudget quotes, 5 invalid profiles, bound order/offer/duration/spend/transfer/relay, guest env overrides.');
console.log('Synthetic example only $'+q.totalUsd.toFixed(4)+'; estimated download '+q.estimatedDownloadMinutes.toFixed(1)+'min');
