import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const code=readFileSync(new URL("./nayla-touch-client.js",import.meta.url),"utf8");
const base={gamepad_on_start:{value:true},gamepad_enabled:{value:true},ui_sidebar_show_gamepads:{value:true}};
function fixture({mobile=true,pad=false,hash="",settings=base,role="controller",status=true}={}) {
 const listeners={},sent=[];
 const w={location:{origin:"https://play.invalid",hash},navigator:{maxTouchPoints:mobile?5:0,getGamepads:()=>pad?[{connected:true,id:"Xbox One",mapping:"standard"}]:[]},
 matchMedia:()=>({matches:mobile}),document:{getElementById:()=>({})},
 addEventListener:(k,f)=>(listeners[k]??=[]).push(f),postMessage:(d,origin)=>sent.push({d,origin})};
 vm.runInNewContext(code,{window:w});
 const emit=(data,origin=w.location.origin,source=w)=>listeners.message.forEach(fn=>fn({data,origin,source}));
 const setup=()=>{emit({type:"clientRoleUpdate",role});emit({type:"serverSettings",payload:settings});emit({type:"sidebarButtonStatusUpdate",gamepad:status});};
 const overlay=(visible)=>emit({type:"TOUCH_GAMEPAD_VISIBILITY",payload:{targetDivId:"touch-gamepad-host",visible}});
 return {w,sent,emit,setup,overlay,types:()=>sent.map(x=>x.d.type),clear:()=>sent.splice(0)};
}
let f=fixture();f.setup();assert.deepEqual(f.types(),["toggleTouchGamepad"]);
f.overlay(true);f.overlay(false);f.emit({type:"sidebarButtonStatusUpdate",gamepad:true});assert.equal(f.sent.length,1);
f=fixture({status:false});f.setup();assert.deepEqual(f.types(),["gamepadControl"]);assert.equal(f.sent[0].d.enabled,true);f.emit({type:"sidebarButtonStatusUpdate",gamepad:true});assert.deepEqual(f.types(),["gamepadControl","toggleTouchGamepad"]);
f=fixture({status:false,mobile:false});f.setup();assert.equal(f.sent.length,0);f.overlay(true);assert.deepEqual(f.types(),["gamepadControl"]);
for(const config of [{mobile:false},{pad:true},{role:"viewer"},{hash:"#shared"},{hash:"#player2"},{hash:"#display2"},{settings:{...base,gamepad_enabled:{value:false}}},{settings:{...base,ui_sidebar_show_gamepads:{value:false}}},{settings:{...base,gamepad_on_start:{value:false}}}]) {
 f=fixture(config); f.setup();assert.equal(f.sent.length,0,JSON.stringify(config));
}
f=fixture({role:"viewer",status:false});f.setup();f.overlay(true);assert.equal(f.sent.length,0);
f=fixture({status:false});f.emit({type:"clientRoleUpdate",role:"controller"},"https://evil.invalid");f.emit({type:"serverSettings",payload:base});f.emit({type:"sidebarButtonStatusUpdate",gamepad:false});assert.equal(f.sent.length,0);
f=fixture({status:false,mobile:false});f.setup();f.emit({type:"gamepadControl",enabled:false});f.overlay(false);assert.equal(f.sent.length,0);f.overlay(true);assert.deepEqual(f.types(),["gamepadControl"]);
console.log("PASS: mobile, stale OFF, manual tap, user hide, physical Xbox, viewer/shared/display2 gates, settings, foreign origin; no real GPU input tested");
