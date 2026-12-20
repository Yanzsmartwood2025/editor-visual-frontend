import test from 'node:test';
import assert from 'node:assert/strict';
import {elapsedEstimate,matchedCharges} from '../src/lib/gpu/concertBillingCore.mjs';

test('estimate is available only on a running and identified rental',()=>{
  const start=Date.parse('2026-12-20T15:00:00Z');
  const row={status:'active',instance_id:541,created_at:new Date(start).toISOString(),hourly_usd:'0.07'};
  assert.deepEqual(elapsedEstimate(row,start+1800000),{usd:.035,from:'request'});
  assert.equal(elapsedEstimate({...row,status:'deleted'},start+1800000),null);
  assert.equal(elapsedEstimate({...row,instance_id:null},start+1800000),null);
  assert.equal(elapsedEstimate(row,start-1),null);
});
test('only owner-scoped exact Vast contract totals are included',()=>{
  assert.deepEqual(matchedCharges([
    {type:'instance',source:'instance-541',amount:.0062,items:[{type:'gpu',amount:.0062}]},
    {type:'instance',source:'instance-542',amount:50},
    {type:'invoice',source:'instance-543',amount:20},
    {type:'instance',source:'instance-544',amount:0},
  ],[541,543,544]),{541:.0062,544:0});
});
test('absent, malformed or duplicated charges do not turn into zero',()=>{
  const line={type:'instance',source:'instance-541',amount:.0062};
  assert.deepEqual(matchedCharges([line,line,{...line,source:'instance-542',amount:null}], [541,542]),{});
});
