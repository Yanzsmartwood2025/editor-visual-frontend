import test from 'node:test';
import assert from 'node:assert/strict';
import {socketCheck} from './socket-check.mjs';
const base='https://nayla.example';
const env={DESKTOP_CANARY_OPERATOR:'operator@example.com'};
const account={access:{getIdentity:async()=>({email:'operator@example.com'})}};
const req=(path,headers={},method='GET')=>new Request(base+path,{headers,method});

test('only the configured authenticated operator can load the page and script',async()=>{
  for(const path of ['/socket-check','/socket-check/client.js','/socket-check/ping']){
    assert.equal((await socketCheck(req(path),env,{})).status,403);
    assert.equal((await socketCheck(req(path),env,{access:{getIdentity:async()=>({email:'other@example.com'})}})).status,403);
  }
  const page=await socketCheck(req('/socket-check'),env,account);
  assert.equal(page.status,200);
  assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.match(await page.text(),/Probar conexión/);
});
test('socket requires the exact browser origin and upgrade, with no query accepted',async()=>{
  const no=()=>assert.fail('must not upgrade');
  for (const [path,headers,want] of [
    ['/socket-check/ping',{},403],['/socket-check/ping',{Origin:base},426],
    ['/socket-check/ping',{Origin:'https://different.example',Upgrade:'websocket'},403],
    ['/socket-check/ping?a=b',{Origin:base,Upgrade:'websocket'},404]
  ])assert.equal((await socketCheck(req(path,headers),env,account,no)).status,want);
  const upgrade=()=>({status:101});
  assert.equal((await socketCheck(req('/socket-check/ping',{Origin:base,Upgrade:'websocket'}),env,account,upgrade)).status,101);
});
