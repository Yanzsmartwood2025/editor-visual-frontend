import test from 'node:test';
import assert from 'node:assert/strict';
import {removeConcertRental, validateConcertOffer, watchdogIsFresh} from '../src/lib/gpu/concertLeaseCore.mjs';
import {tick,WATCHDOG_URL} from '../workers/concert-gpu-watchdog/index.mjs';
const offer={id:31,gpu_name:'RTX 2070',dph_total:.076,inet_up_cost:.002,inet_down_cost:.001,
  cpu_arch:'amd64',cuda_max_good:13.2,direct_port_count:14,gpu_display_active:false,
  verified:true,rentable:true,rented:false,num_gpus:1,disk_space:32,cpu_ram:13000,gpu_ram:8192,reliability:.996};
const row={instance_id:7,label:'nayla-concert-test'};
const live={id:7,label:row.label};
test('quotes with a conservative allowance for traffic',()=> {
  const q=validateConcertOffer(offer,.08);
  assert.equal(q.offerId,31); assert.ok(q.estimatedUsd >= .151 && q.estimatedUsd <= .152);
  assert.equal(q.uploadUsdPerTb,2);
  assert.equal(validateConcertOffer({...offer,verified:undefined,verification:'verified'},.08).offerId,31);
});
test('blocks repricing, unknown or expensive bandwidth, unqualified hosts and GPUs',()=> {
  for(const o of [{...offer,dph_total:.09},{...offer,inet_up_cost:null},{...offer,inet_down_cost:.011},
    {...offer,verified:false},{...offer,rented:true},{...offer,gpu_name:'RTX 4090'},{...offer,num_gpus:2},
    {...offer,disk_space:16},{...offer,reliability:undefined},{...offer,direct_port_count:4},{...offer,cuda_max_good:12.6}]) assert.equal(validateConcertOffer(o,.08),null);
});
test('requires a recent non-future watchdog heartbeat',()=> {
  const now=100_000_000;
  for(const bad of [null,'invalid',new Date(now-100001).toISOString(),new Date(now+1).toISOString()])
    assert.equal(watchdogIsFresh(bad,now),false);
  assert.equal(watchdogIsFresh(new Date(now-55000).toISOString(),now),true);
});
test('will not delete an unrelated instance',async()=> {
  const r=await removeConcertRental({row,show:async()=>({...live,label:'other'}),lookup:async()=>[],destroy:async()=>assert.fail()});
  assert.equal(r.kind,'retry');
});
test('ambiguous create stays pending if the exact label is absent or duplicated',async()=> {
  for(const ids of [[],[7,8]]) assert.equal((await removeConcertRental({row:{...row,instance_id:null},lookup:async()=>ids,
    show:async()=>assert.fail(),destroy:async()=>assert.fail()})).kind,'retry');
});
test('recovers lost response and proves disappearance',async()=> {
  let present=true;
  const r=await removeConcertRental({row:{...row,instance_id:null},lookup:async()=>[7],show:async()=>present?live:null,
    destroy:async id=>{assert.equal(id,7);present=false;}});
  assert.deepEqual(r,{kind:'deleted',instanceId:7});
});
test('instance still visible after deletion remains pending',async()=> {
  const r=await removeConcertRental({row,lookup:async()=>[],show:async()=>live,destroy:async()=>{}});
  assert.deepEqual(r,{kind:'retry',instanceId:7});
});
test('failed deletion never becomes success',async()=> {
  await assert.rejects(removeConcertRental({row,lookup:async()=>[],show:async()=>live,
    destroy:async()=>{throw new Error('provider unavailable');}}),/provider unavailable/);
});
test('existing confirmed ID now missing needs no further delete',async()=> {
  const r=await removeConcertRental({row,lookup:async()=>[],show:async()=>null,destroy:async()=>assert.fail()});
  assert.equal(r.kind,'deleted');
});
test('watchdog targets only the editor endpoint, no redirects; 503 propagates',async()=> {
  await assert.rejects(tick('',async()=>assert.fail()),/secreto/);
  const secret='s'.repeat(32);
  await assert.rejects(tick(secret,async (uri, options)=>{
    assert.equal(uri,WATCHDOG_URL); assert.equal(options.redirect,'error');
    assert.equal(options.method,'POST'); assert.equal(options.headers.Authorization,'Bearer '+secret);
    return new Response(null,{status:503});
  }),/503/);
  assert.deepEqual(await tick(secret,async()=>Response.json({deleted:1,pending:0})),{deleted:1,pending:0});
});

test('a success HTTP status is not sufficient if cleanup was not confirmed',async()=> {
  for (const payload of [{},{deleted:0,pending:1},{deleted:-1,pending:0},{deleted:'0',pending:0}])
    await assert.rejects(tick('s'.repeat(32),async()=>Response.json(payload)),/no confirmó/);
});

test('normal quotes never silently use the emergency budget',()=> {
  assert.equal(validateConcertOffer({...offer,dph_total:.16}),null);
  assert.equal(validateConcertOffer({...offer,dph_total:.20},.20)?.hourlyUsd,.20);
  assert.equal(validateConcertOffer({...offer,dph_total:.21},.25),null);
});
