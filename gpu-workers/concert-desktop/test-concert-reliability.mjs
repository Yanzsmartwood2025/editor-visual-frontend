import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import gateway from './capture-gateway.mjs';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
test('tunnel boots before apt and recovers independently as a supervised HTTP/2 service',()=>{
  const setup=read('provision-record-concert.sh');
  const tunnel=setup.split('[program:ajn-private-vpc]')[1].split('\nINI')[0];
  const obs=setup.split('[program:ajn-private-obs]')[1].split('\nINI')[0];
  assert.match(tunnel,/--protocol http2 --metrics 127\.0\.0\.1:20241/);
  assert.match(tunnel,/--token-file/);
  for(const config of [tunnel,obs]){
    assert.match(config,/^autorestart=true$/m);
    assert.match(config,/^stopasgroup=true$/m);
  }
  assert.match(obs,/DISPLAY=":20".*\$\{desktop_uid\}\/pulse\/native/);
  assert.ok(setup.indexOf('\nload_concert_service ajn-private-vpc') < setup.indexOf('\ntimeout 100 apt-get'));
});
test('restart preserves the dedicated browser session and completed output',()=>{
  const start=read('start-final-obs.sh');
  assert.match(start,/--user-data-dir="\$session_dir\/chrome"/);
  assert.match(start,/AJN_RECORD_DIR="\$session_dir\/out"/);
  assert.match(start,/rm -rf -- "\$runtime"/);
  assert.doesNotMatch(start,/rm -rf[^\n]*session_dir/);
  assert.match(read('record-local.py'),/if file\.is_file\(\)/);
});

const host='https://concert.example';
const operator='operator@example.com';
const authorized={access:{getIdentity:async()=>({email:operator})}};
const env={OPERATOR_EMAIL:operator,EXPIRES_MS:Date.now()+60_000};
const req=new Request(host+'/ajn-control/desktop-status');
test('private status will not disclose or probe any desktop without operator access',async()=>{
  const noCall={fetch(){assert.fail('desktop called before auth')}};
  assert.equal((await gateway.fetch(req,{...env,DESKTOP:noCall},{})).status,403);
  assert.equal((await gateway.fetch(req,{...env,DESKTOP:noCall,EXPIRES_MS:0},authorized)).status,410);
});
test('control page is not proof of desktop; after link interruption the same origin can recover',async()=>{
  let calls=0;
  const flaky={fetch:async(url,opts)=>{
    assert.equal(url,'http://localhost:16100/');
    assert.equal(opts.redirect,'manual');
    assert.equal(opts.headers,undefined);
    if(++calls===1)throw Error('Connection interrupted');
    return new Response('<html>desktop</html>',{headers:{'Content-Type':'text/html; charset=utf-8'}});
  }};
  const state={...env,DESKTOP:flaky};
  assert.equal((await gateway.fetch(new Request(host+'/ajn-control'),state,authorized)).status,200);
  assert.equal(calls,0);
  assert.equal((await gateway.fetch(req,state,authorized)).status,503);
  assert.equal((await gateway.fetch(req,state,authorized)).status,200);
});
test('a redirected or non-HTML origin is not reported as a working desktop',async()=>{
  for(const response of [Response.redirect('https://otherwise.example',302),
                          new Response('CPU ready',{headers:{'Content-Type':'text/plain'}})]){
    assert.equal((await gateway.fetch(req,{...env,DESKTOP:{fetch:async()=>response}},authorized)).status,503);
  }
});
