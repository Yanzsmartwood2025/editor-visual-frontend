import test from 'node:test';
import assert from 'node:assert/strict';
import {gatewayReady,desktopForLease} from '../src/lib/gpu/concertDesktopRelay.mjs';
const env={NAYLA_CONCERT_PRIVATE_DESKTOP_ENABLED:'true',NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_ID:'mock-id',NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_SECRET:'mock-secret'};
const lease={id:'aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee',status:'active',instance_id:123,expires_at:'2028-01-01'};
const now=()=>Date.parse('2027-01-01');
const headers=new Headers({'x-ajn-desktop-gateway':'ready','x-ajn-lease-id':lease.id,'x-ajn-instance-id':'123'});
const ok=async(url,opts)=>({url,status:opts.redirect==='error'?204:500,headers});
const wrong=async()=>({url:'https://incorrect.example/',status:204,headers});
test('only authenticated exact origin may attest a healthy gateway',async()=>{
  assert.equal(await gatewayReady(env,ok),true);
  assert.equal(await gatewayReady(env,wrong),false);
});
test('only live lease-bound response publishes the fixed desktop link',async()=>{
  assert.equal(await desktopForLease(lease,env,ok,now),'https://escritorio.ajnliq128.com/desktop/'+lease.id+'/');
  for(const row of [{...lease,deleted_at:'2027-01-01'},{...lease,instance_id:321},{...lease,expires_at:'2026-01-01'}])
    assert.equal(await desktopForLease(row,env,ok,now),null);
  assert.equal(await desktopForLease(lease,{},ok,now),null);
  assert.equal(await desktopForLease(lease,env,wrong,now),null);
});
