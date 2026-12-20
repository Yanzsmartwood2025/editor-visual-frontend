import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./https-frame-probe.mjs',import.meta.url),'utf8')
 .replace(/^import .*\n/m,'').replace('export default {','const worker={').replace(/^export /gm,'');
class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env;}}
const {worker,Frames}=new Function('DurableObject',source+'\nreturn {worker,Frames};')(DurableObject);
const testImage=Uint8Array.of(255,216,30,60,255,217);
function setup(){
 const m=new Map(),alarms=[];
 const storage={async get(k){return m.get(k);},async put(k,v){m.set(k,v);},
     async setAlarm(t){alarms.push(t);},async deleteAll(){m.clear();}};
 const env={ROOM:'test-concert-preview',DEADLINE:String(Date.now()+20_000),PUBLISH_KEY:'a'.repeat(64),VIEW_KEY:'b'.repeat(64)};
 let obj=new Frames({storage},env);
 env.FRAMES={getByName(id){assert.equal(id,env.ROOM);return {fetch:r=>obj.fetch(r)};}};
 function req(path,role,body,frame='frame-test-001'){
   return worker.fetch(new Request('https://test.example'+path,
      {method:body?'PUT':'GET',headers:{...(role?{Authorization:'Bearer '+env[role+'_KEY']}:{}),
       ...(body?{'Content-Type':'image/jpeg','Content-Length':String(body.length),'X-Frame-Id':frame}:{})},body}),env);
 }
 return {m,alarms,env,req,storage,restart:()=>{obj=new Frames({storage},env);},alarm:()=>obj.alarm()};
}
test('no public read, write, forward, or crossing roles',async()=>{
 const s=setup();
 assert.equal((await s.req('/status')).status,403);
 assert.equal((await s.req('/status','PUBLISH')).status,403);
 assert.equal((await s.req('/frame','VIEW',testImage)).status,403);
 assert.equal((await s.req('/frame?port=4455','PUBLISH',testImage)).status,404);
 assert.equal((await s.req('/local/OBS','PUBLISH',testImage)).status,404);
 assert.equal(s.m.size,0);
});
test('only an exact new frame restores readiness, and expiry clears the test data',async()=>{
 const s=setup();
 assert.equal((await s.req('/status','VIEW')).status,503);
 assert.equal((await s.req('/frame','PUBLISH',testImage)).status,200);
 const a=await s.req('/frame','VIEW');assert.equal(a.status,200);
 assert.deepEqual(new Uint8Array(await a.arrayBuffer()),testImage);
 s.m.get('frame').at-=4000;s.restart();
 assert.equal((await s.req('/frame','VIEW')).status,503);
 const b=Uint8Array.of(255,216,62,75,255,217);
 assert.equal((await s.req('/frame','PUBLISH',b,'frame-test-002')).status,200);
 const status=await (await s.req('/status','VIEW')).json();
 assert.equal(status.id,'frame-test-002');assert.ok(status.ready);
 const j=await s.req('/frame','VIEW');
 assert.equal(j.headers.get('Cache-Control'),'no-store');
 assert.deepEqual(new Uint8Array(await j.arrayBuffer()),b);
 assert.equal(s.alarms.length,2);
 s.env.DEADLINE=String(Date.now()-5000);
 assert.equal((await s.req('/frame','VIEW')).status,410);
 await s.alarm();assert.equal(s.m.size,0);
});
test('rejects oversize or bad JPEG and does not overwrite a valid image',async()=>{
 const s=setup();assert.equal((await s.req('/frame','PUBLISH',testImage)).status,200);
 assert.equal((await s.req('/frame','PUBLISH',new Uint8Array(100_000))).status,400);
 assert.equal((await s.req('/frame','PUBLISH',Uint8Array.of(1,2,3,4))).status,400);
 assert.equal((await s.req('/frame','VIEW')).headers.get('X-Frame-Id'),'frame-test-001');
});
