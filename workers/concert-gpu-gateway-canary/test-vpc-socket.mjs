import {test} from 'node:test';
import assert from 'node:assert/strict';
import {vpcSocket} from './vpc-socket.mjs';
const url='https://canary.example/socket-check/vpc';
const identity={access:{getIdentity:async()=>({email:'operator@example.com'})}};
const req=(o='https://canary.example')=>new Request(url,{headers:{Origin:o,Upgrade:'websocket',
  Cookie:'ignored=1',Authorization:'Bearer unused',Host:'untrusted.example'}});
const env={DESKTOP_CANARY_OPERATOR:'operator@example.com'};
test('VPC test fails closed and protects operator and origin', async()=>{
  assert.equal((await vpcSocket(req(),env,{})).status,403);
  assert.equal((await vpcSocket(req('https://elsewhere.example'),env,identity)).status,403);
  assert.equal((await vpcSocket(req(),env,identity)).status,503);
});
test('VPC test forwards only the WebSocket handshake to the fixed loopback', async()=>{
  const response={status:101,webSocket:{}};
  const binding={fetch:async (target,opts)=>{
    assert.equal(target,'http://localhost:18761/');
    assert.deepEqual(opts.headers,{Upgrade:'websocket'});
    assert.equal(opts.redirect,'manual');
    return response;
  }};
  assert.deepEqual(await vpcSocket(req(),{...env,DESKTOP_SOCKET_VPC:binding},identity),response);
  binding.fetch=async()=>new Response(null,{status:200});
  assert.equal((await vpcSocket(req(),{...env,DESKTOP_SOCKET_VPC:binding},identity)).status,502);
  binding.fetch=async()=>new Response(null,{status:302,headers:{Location:'https://other.example'}});
  assert.equal((await vpcSocket(req(),{...env,DESKTOP_SOCKET_VPC:binding},identity)).status,502);
});
