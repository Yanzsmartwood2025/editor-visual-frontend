import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const source=fs.readFileSync(new URL('./nayla-touch-pilot-v34.sh',import.meta.url),'utf8');
let code=source.split('<script type="module">')[1].split('</script>')[0].replace("import RFB from './core/rfb.js';import cfg from './session.js';",'');
const makeRun=async(mode,backend='selkies')=>{
 let rfbs=0,posts=[],beacons=[],timers=[],frames=[],replacement='';
 const fake=(tag='div')=>({tag,style:{},dataset:{},hidden:false,textContent:'',listeners:{},appendChild(x){frames.push(x)},addEventListener(k,f){this.listeners[k]=f},querySelector(){return fake()},querySelectorAll(){return []},classList:{add(){},remove(){}},remove(){this.removed=true}});
 const elements=new Map;const get=id=>{if(!elements.has(id))elements.set(id,fake());return elements.get(id)};
 const doc={body:fake('body'),getElementById:get,createElement:fake,querySelectorAll:()=>[],addEventListener(){},hidden:false,documentElement:fake('root')};
 const cfg={mode,pin:'mock-pin',token:'mock-token',expires:Math.floor(Date.now()/1000)+300,selkies_url:'https://gpu-steam-test.ajnliq128.com/?token=test-only'};
 const loc={protocol:'https:',host:'gpu-steam-desktop.ajnliq128.com',href:`https://gpu-steam-desktop.ajnliq128.com/?backend=${backend}`,search:`?backend=${backend}`,replace(s){replacement=s}};
 class RFB{constructor(){rfbs++}addEventListener(){}disconnect(){}sendKey(){}}
 const ctx=vm.createContext({RFB,cfg,document:doc,location:loc,URL,URLSearchParams,performance,Date,Math,Set,Array,crypto:{randomUUID:()=> 'client'},navigator:{getGamepads:()=>[],sendBeacon:(path,p)=>{beacons.push({path,p:JSON.parse(p)})}},window:{addEventListener(){}},screen:{},fetch:async(path,opt)=>{posts.push({path,p:JSON.parse(opt.body)});return{ok:true,json:async()=>({status:'ready'})}},AbortSignal,setInterval:f=>{timers.push(f);return timers.length},console});
 vm.runInContext(code+'\n;globalThis._test={pump,release,refresh,timer,pulse,active:()=>selkiesMode};',ctx);
 return{cfg,doc,get,posts,beacons,timers,frames,rfbs:()=>rfbs,replacement:()=>replacement,t:ctx._test};
};
let g=await makeRun('game');assert(g.t.active());assert.equal(g.rfbs(),0);assert.equal(g.frames[0].tag,'iframe');assert.equal(g.frames[0].referrerPolicy,'no-referrer');assert.equal(g.get('media').hidden,true);assert.equal(g.doc.body.dataset.view,'game');
await g.t.pump(true);assert.equal(g.posts[0].path,'/control');assert.equal(g.posts[0].p.token,'mock-token');assert(g.get('status').textContent.includes('comprueba imagen'));g.t.release();assert(g.beacons[0].p.release);g.get('backend').onclick();assert(g.replacement().endsWith('backend=vnc'));
g.cfg.expires=Math.floor(Date.now()/1000)-1;g.t.timer();assert(g.frames[0].removed);assert.equal(g.get('expired').style.display,'grid');
let c=await makeRun('concert');assert.equal(c.doc.body.dataset.view,'concert');await c.t.pump(true);c.t.release();assert.equal(c.posts.length,0);assert.equal(c.beacons.length,0);assert(source.includes('body[data-view="concert"] .controls'));
let v=await makeRun('game','vnc');assert.equal(v.rfbs(),1);assert(!v.t.active());assert.equal(v.get('backend').textContent,'SELKIES');v.get('backend').onclick();assert(v.replacement().endsWith('backend=selkies'));
console.log('PASS: Selkies frame, no duplicate RFB, input token and release, fallback, expiry, concert no input, mode toggle. Media transport is not exercised.');
