import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {desktopConfig, privateGatewayReady, processChecks, readyDesktop} from '../src/lib/gpu/concertDesktopReadiness.mjs';

const env = {NAYLA_CONCERT_PRIVATE_DESKTOP_ENABLED:'true',
  NAYLA_CONCERT_PRIVATE_DESKTOP_ORIGIN:'https://rehearsal.organization.com',
  NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_ID:'test-id', NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_SECRET:'test-secret'};
const active={id:'aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee',status:'active',instance_id:123,
  expires_at:'2027-01-01T00:00:00Z',deleted_at:null};
const now=()=>Date.parse('2026-12-20T00:00:00Z');
const desktop=env.NAYLA_CONCERT_PRIVATE_DESKTOP_ORIGIN+'/desktop/'+active.id+'/';
const headers=new Headers({'x-ajn-lease-id':active.id,'x-ajn-instance-id':'123'});
const valid={url:desktop+'healthz',status:204,redirected:false,headers};

test('defaults to disabled; refuses foreign provider consoles and unsafe origins',()=>{
  assert.equal(processChecks({}).privateDesktopConfigured,false);
  for (const value of ['https://cloud.vast.ai','https://x.trycloudflare.com','https://127.0.0.1',
    'http://rehearsal.organization.com','https://x.local','https://[::1]',
    'https://user:secret@organization.com','https://organization.com/path','https://organization.com/?secret=1']) {
    assert.equal(desktopConfig({...env,NAYLA_CONCERT_PRIVATE_DESKTOP_ORIGIN:value}),null,value);
  }
});

test('gateway must answer the protected capability probe itself, not a redirect',async()=>{
  const url=env.NAYLA_CONCERT_PRIVATE_DESKTOP_ORIGIN+'/desktop/healthz';
  const result={url,status:204,redirected:false,headers:new Headers({'x-ajn-desktop-gateway':'ready'})};
  assert.equal(await privateGatewayReady(env,async endpoint=>{assert.equal(endpoint.href,url);return result;}),true);
  assert.equal(await privateGatewayReady(env,async()=>({...result,redirected:true})),false);
  assert.equal(await privateGatewayReady(env,async()=>({...result,url:'https://wrong.com/desktop/healthz'})),false);
  assert.equal(await privateGatewayReady(env,async()=>({...result,status:503})),false);
});

test('only a matching ready response yields managed user URL',async()=>{
  assert.equal(await readyDesktop(active,env,(url,options)=>{
    assert.equal(url.href,valid.url);
    assert.equal(options.redirect,'error');
    assert.equal(options.headers['CF-Access-Client-Secret'],'test-secret');
    return valid;
  },now),desktop);
  for (const response of [{...valid,url:'https://other.com/healthz'}, {...valid,redirected:true},
    {...valid,status:403}, {...valid,status:200}, {...valid,headers:new Headers({'x-ajn-lease-id':active.id,'x-ajn-instance-id':'321'})}]) {
    assert.equal(await readyDesktop(active,env,async()=>response,now),null);
  }
  assert.equal(await readyDesktop(active,env,async()=>{throw new Error('timeout');},now),null);
  for (const row of [{...active,status:'renting'},{...active,expires_at:'2026-01-01T00:00:00Z'}, {...active,deleted_at:active.expires_at}]) {
    let called=false;
    assert.equal(await readyDesktop(row,env,async()=>{called=true;},now),null);
    assert.equal(called,false);
  }
});

test('HTTP route handler gates operator doctor and strips non-ready links from current session',async()=>{
  // Execute actual route with test-only adapters; no network/auth backend required.
  const route=readFileSync(new URL('../src/pages/api/gpu/concert/index.ts',import.meta.url),'utf8').replace(/^import .*\n/gm,'');
  const handler=new Function('requireFirebaseUser','concertDoctor','currentConcertLease','exposeLease','z',
    stripTypeScriptTypes(route.replace('export default async function handler','async function handler'))+'\nreturn handler;');
  const schema=new Proxy(()=>schema,{get:()=>schema});
  let checked=0;
  const h=handler(async req=>{if(!req.uid)throw Error('auth'); return {uid:req.uid};},
    async()=>{checked++;return {ready:false,watchdogReady:false,checks:processChecks({})};},async()=>active,
    async row=>({id:row.id,desktop:await readyDesktop(row,env,async()=>({...valid,url:'https://other.com/'}),now)}),schema);
  const old=process.env.NAYLA_CONCERT_OPERATOR_UID;
  const oldVercel=process.env.VERCEL_ENV;
  process.env.NAYLA_CONCERT_OPERATOR_UID='operator';
  process.env.VERCEL_ENV='preview';
  const res=()=>({code:200,body:null,setHeader(k,v){assert.equal(k,'Cache-Control');assert.equal(v,'no-store');},
    status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
  const invoke=(uid,query)=>h({method:'GET',uid,query},res());
  try {
    assert.equal((await invoke(null,{doctor:'1'})).code,401);
    assert.equal((await invoke('different',{doctor:'1'})).code,403);
    assert.equal(checked,0);
    assert.equal((await invoke('operator',{doctor:'1'})).code,503);
    assert.equal(checked,1);
    assert.equal((await invoke('operator',{current:'1'})).body.session.desktop,null);
    process.env.VERCEL_ENV='production';
    assert.equal((await invoke('different',{doctor:'1'})).code,403);
    assert.equal((await invoke('operator',{quote:'1'})).body.rentalEnabled,false);
  } finally {
    if(old===undefined) delete process.env.NAYLA_CONCERT_OPERATOR_UID;
    else process.env.NAYLA_CONCERT_OPERATOR_UID=old;
    if(oldVercel===undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV=oldVercel;
  }
});
