import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {templateLookupPath,checkConcertTemplate} from '../src/lib/gpu/concertTemplatePreflight.mjs';

const h='a'.repeat(32);
const pin='b'.repeat(40);
const good={hash_id:h,private:true,runtype:'args',tag:'cuda-12.9-ubuntu24.04-2026-10-23',image:'vastai/linux-desktop',
  use_ssh:false,ssh_direct:false,jup_direct:false,args_str:'',onstart:null,
  env:'-e ENABLE_AUTH=true -e PROVISIONING_SCRIPT=https://raw.githubusercontent.com/Yanzsmartwood2025/editor-visual-frontend/'+pin+
    '/gpu-workers/concert-desktop/provision-record-concert.sh -e AJN_PILOT_TICKET='+'c'.repeat(64)};
const list=(row)=>({success:true,templates:[row]});
test('GET filters the exact version hash, not template name or a regex',()=>{
  const u=new URL(templateLookupPath(h),'https://example.org');
  assert.equal(u.pathname,'/template');
  assert.deepEqual(JSON.parse(u.searchParams.get('select_filters')),{hash_id:{eq:h}});
  assert.ok(JSON.parse(u.searchParams.get('select_cols')).includes('runtype'));
  assert.equal(templateLookupPath('unexpected/?x=1'),null);
});
test('negative cases close the paid gate, without returning secrets',()=>{
  for(const [row,status] of [
    [{runtype:'ssh'},'wrong_launch_mode'], [{runtype:'jupyter'},'wrong_launch_mode'], [{runtype:undefined},'wrong_launch_mode'],
    [{use_ssh:true},'wrong_launch_mode'], [{jup_direct:true},'wrong_launch_mode'], [{args_str:'bash'},'wrong_launch_mode'],
    [{onstart:'echo run'},'wrong_launch_mode'], [{private:false},'unverified'], [{hash_id:'f'.repeat(32)},'unverified'],
    [{tag:'latest'},'wrong_image'], [{env:good.env+' -p 16100:16100'},'unsafe_options'],
    [{env:good.env+' -e AUTH_EXCLUDE=16100'},'unsafe_options'], [{env:good.env+' -e ENABLE_AUTH=false'},'unsafe_options'],
    [{env:good.env.replace(pin,'main')},'unsafe_options'], [{env:'-e ENABLE_AUTH=false'},'unsafe_options']
  ]) assert.equal(checkConcertTemplate(list({...good,...row}),h),status);
  assert.equal(checkConcertTemplate({success:true,templates:[good,good]},h),'unverified');
  assert.equal(checkConcertTemplate(list(good),h),'ready');
});
test('actual rental adapter does not call paid PUT when GET fails or indicates SSH',async()=>{
  const file=readFileSync(new URL('../src/lib/gpu/vastApi.ts',import.meta.url),'utf8');
  const adapter=file.slice(file.indexOf('export async function verifyVastConcertTemplate'),file.indexOf('export async function findVastConcertDesktopIds'))
     .replace(/^export /gm,'');
  function run(mock){
    return new Function('vastRequest','templateLookupPath','checkConcertTemplate',
         stripTypeScriptTypes(adapter)+'\nreturn createVastConcertDesktop;')(mock,templateLookupPath,checkConcertTemplate);
  }
  const input={offerId:77,templateHash:h,label:'test-only',diskGb:32};
  for(const bad of [()=>{throw Error('network');},()=>list({...good,runtype:'ssh'})]){
    const seen=[];
    const rent=run(async(path,options)=>{seen.push(options.method);return bad();});
    await assert.rejects(rent(input),{message:/no confirmó la plantilla/});
    assert.deepEqual(seen,['GET']);
  }
  const seen=[];
  const rent=run(async(path,options)=>{
    seen.push(options.method);
    if(options.method==='GET')return list(good);
    const payload=JSON.parse(options.body);
    assert.equal(path,'/asks/77/');assert.equal(payload.template_hash_id,h);
    assert.equal(payload.runtype,undefined);
    return {success:true,new_contract:1234};
  });
  assert.equal(await rent(input),1234);
  assert.deepEqual(seen,['GET','PUT']);
});
