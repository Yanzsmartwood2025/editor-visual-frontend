import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './index.mjs';

const request = new Request('https://canary.example/probe',{method:'HEAD'});
const operator = 'operator@example.com';
const session = email => ({access:{getIdentity:async()=>({email})}});
const env={DESKTOP_CANARY_OPERATOR:operator,DESKTOP_CANARY:{fetch:async (url,init)=>{
  assert.equal(url,'http://desktop-canary.invalid/healthz');
  assert.equal(init.method,'HEAD');
  assert.equal(init.redirect,'manual');
  assert.equal(init.headers,undefined);
  return new Response(null,{status:204,headers:{'x-ajn-canary':'vpc-only'}});
}}};

test('unauthenticated requests and other accounts never reach the origin',async()=>{
  const guarded={...env,DESKTOP_CANARY:{fetch:async()=>assert.fail('must not reach origin')}};
  for(const ctx of [{},session('other@example.com'),{access:{getIdentity:async()=>{throw Error('expired');}}}])
    assert.equal((await worker.fetch(request,guarded,ctx)).status,403);
  const withForgedHeaders=new Request(request,{headers:{'CF-Access-Authenticated-User-Email':operator}});
  assert.equal((await worker.fetch(withForgedHeaders,guarded,{})).status,403);
});

test('requires the fixed URL, method, and exact private health signal',async()=>{
  const ctx=session(operator);
  assert.equal((await worker.fetch(request,env,ctx)).status,204);
  assert.equal((await worker.fetch(new Request(request.url),env,ctx)).status,405);
  assert.equal((await worker.fetch(new Request(request.url+'?url=https://other.example',{method:'HEAD'}),env,ctx)).status,404);
  for(const fetch of [async()=>Response.redirect('https://other.example'),async()=>new Response(null,{status:204}),async()=>{throw Error('offline');}])
    assert.equal((await worker.fetch(request,{...env,DESKTOP_CANARY:{fetch}},ctx)).status,503);
  assert.equal((await worker.fetch(request,{DESKTOP_CANARY_OPERATOR:operator},ctx)).status,503);
});
