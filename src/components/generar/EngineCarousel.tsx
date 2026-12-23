import { useState,useRef,type PointerEvent,type KeyboardEvent } from 'react';
import StudioNaylaLogo from './StudioNaylaLogo';
import type {FirebaseSession} from '../../lib/firebaseClient';
import FactoryConnectionBadge from './FactoryConnectionBadge';
import StudioLaunch,{useStudioLaunch} from './StudioLaunch';
import { StudioBackdrop } from './StudioBackdrop';
import {useStudioPreferences,tr} from './StudioPreferences';
import { ENGINES,CATEGORIES,wrap,slideFromKey,swipeDirection,type Engine,type Category } from './engineCarouselModel';

const MODULE_NOTES:Record<Category,string>={imagen:'Crear y editar imágenes',video:'Generar y transformar clips',audio:'Voces, limpieza y transcripción',musica:'Composición y mezcla', '3d':'Modelos y recursos'};
const ENGINE_NOTES:Record<Engine,string>={api:'Servicios externos',gpu:'Motores acelerados',cpu:'Procesos sin GPU'};

type Props={onSelect:(engine:Engine,module?:Category)=>void;catalogMode?:"preview"|"integrated";session?:FirebaseSession|null};
// All artwork is drawn here, from geometric paths, no external assets or logos.
export function EngineArt({name}:{name:Engine}){
 return <svg viewBox="0 0 128 128" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
  <circle cx="64" cy="60" r="49" strokeOpacity=".14"/>
  <circle cx="64" cy="60" r="43" strokeOpacity=".2" strokeDasharray="2 7"/>
  {name==='api'?<>
   <path d="M39 75H34a13 13 0 0 1-1-26 19 19 0 0 1 36-8 16 16 0 0 1 24 13 11 11 0 0 1-2 21h-9" fill="currentColor" fillOpacity=".075"/>
   <path d="m54 53-10 9 10 9m20-18 10 9-10 9m-5-24-10 30" strokeOpacity=".95"/>
   <path className="ajn-api-line" d="M45 78v12h-12m31-12v18m19-18v12h12" strokeOpacity=".55"/>
   <g className="ajn-api-nodes"><circle cx="30" cy="90" r="3"/><circle cx="64" cy="98" r="3"/><circle cx="98" cy="90" r="3"/></g>
  </>:name==='gpu'?<>
   <rect x="24" y="37" width="80" height="50" rx="7" fill="currentColor" fillOpacity=".075"/>
   <path d="M29 37v-8h10m50 8v-8h10M36 87v7h52v-7M24 49h-5v27h5" strokeOpacity=".65"/>
   {[46,82].map(x=><g key={x}><circle cx={x} cy="62" r="16"/><g className="ajn-gpu-rotor" data-fan={x} style={{transformOrigin:`${x}px 62px`}}>{[0,90,180,270].map(a=><path key={a} d={`M ${x} 47 Q ${x+10} 50 ${x+4} 58 Q ${x-4} 56 ${x} 47Z`} transform={`rotate(${a} ${x} 62)`} fill="currentColor" fillOpacity=".27" strokeOpacity=".65"/>)}</g><circle cx={x} cy="62" r="4"/></g>)}
   <path d="M40 96h6m5 0h6m5 0h6m5 0h6m5 0h6" strokeOpacity=".6"/>
  </>:<>
   <rect x="34" y="32" width="60" height="60" rx="9" fill="currentColor" fillOpacity=".075"/>
   <rect x="47" y="45" width="34" height="34" rx="4" strokeOpacity=".9"/>
   <g className="ajn-cpu-core"><rect x="54" y="52" width="8" height="8" rx="1" fill="currentColor" fillOpacity=".2"/><rect x="66" y="52" width="8" height="8" rx="1" fill="currentColor" fillOpacity=".2"/>
   <rect x="54" y="64" width="8" height="8" rx="1" fill="currentColor" fillOpacity=".2"/><rect x="66" y="64" width="8" height="8" rx="1" fill="currentColor" fillOpacity=".2"/></g>
   {[44,54,64,74,84].map(x=><path className="ajn-cpu-pin" key={x} d={`M${x} 32v-7m0 67v7M34 ${x-2}h-7m67 0h7`} strokeOpacity=".7"/>)}
  </>}
  <path d="M47 109h34" strokeOpacity=".3"/><circle cx="64" cy="116" r="1.5" fill="currentColor" stroke="none"/>
 </svg>;
}
export function CategoryArt({name}:{name:Category}){
 return <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
 {name==='imagen'?<><rect x="7" y="8" width="34" height="32" rx="5"/><circle cx="17" cy="18" r="3"/><path d="m10 36 10-12 7 7 5-5 7 10"/></>:name==='video'?<><rect x="7" y="12" width="27" height="25" rx="4"/><path d="m34 20 8-5v19l-8-5M17 19l9 6-9 6z"/></>:name==='audio'?<><rect x="19" y="7" width="10" height="24" rx="5"/><path d="M13 23v3a11 11 0 0 0 22 0v-3M24 37v5m-7 0h14M8 17v13m32-13v13"/></>:name==='musica'?<><path d="M17 33V13l20-5v20M17 19l20-5"/><ellipse cx="11" cy="34" rx="6" ry="5"/><ellipse cx="31" cy="29" rx="6" ry="5"/></>:<><path d="m24 5 16 9v19l-16 10L8 33V14zm0 0v19m16-10-16 10L8 14m16 10v19"/><path d="M16 10v9m16-9v9M12 35l12-7 12 7" strokeOpacity=".35"/></>}
 </svg>;
}
export default function EngineCarousel({onSelect,catalogMode,session}:Props){
 const [active,setActive]=useState(0);
 const {prefs,animate}=useStudioPreferences();
 const l=prefs.language,T=(es:string,en:string)=>tr(l,es,en);
 const catName=(c:Category)=>T(CATEGORIES[c],({imagen:'Image',video:'Video',audio:'Audio',musica:'Music','3d':'3D'})[c]);
 const engineNote=(e:Engine)=>T(ENGINE_NOTES[e],({api:'External services',gpu:'Accelerated engines',cpu:'Processes without GPU'})[e]);
 const moduleNote=(c:Category)=>T(MODULE_NOTES[c],({imagen:'Create and edit images',video:'Generate and transform clips',audio:'Voices, cleanup and transcription',musica:'Compose and mix','3d':'Models and assets'})[c]);
 const origin=useRef<{x:number;y:number;id:number}|null>(null);
 const swipeAt=useRef(0);
 const current=ENGINES[active];
 const launch=useStudioLaunch();
 const enter=(e:Engine,c?:Category)=>{const item=ENGINES.find(m=>m.id===e)!;launch.open({title:c?catName(c):item.name,subtitle:c?item.label:item.desc,icon:c?<CategoryArt name={c}/>:<EngineArt name={e}/>},()=>onSelect(e,c));};
 const move=(delta:number)=>setActive(i=>wrap(i+delta));
 function key(e:KeyboardEvent<HTMLElement>){
  if((e.target as HTMLElement).tagName==='SELECT')return;
  if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
  const next=slideFromKey(active,e.key);
  if(next!==null){e.preventDefault();setActive(next);}
 }
 function down(e:PointerEvent<HTMLDivElement>){
  if(e.button!==0||!e.isPrimary)return;
  origin.current={x:e.clientX,y:e.clientY,id:e.pointerId};
 }
 function up(e:PointerEvent<HTMLDivElement>){
  const a=origin.current;origin.current=null;
  if(!a||a.id!==e.pointerId)return;
  const d=swipeDirection(e.clientX-a.x,e.clientY-a.y);if(d!==0){swipeAt.current=Date.now();move(d);}
 }
 return <main className={"ajn-engine-carousel "+(!animate?"ajn-motion-paused":"")} aria-label={T("Seleccionar motor","Select engine")} aria-roledescription="carrusel" onKeyDown={key}>
  <div className="ajn-home-background" aria-hidden="true"><StudioBackdrop mode={prefs.backdrop} animate={animate}/></div>
  <div className="ajn-carousel-heading" aria-label={T("Motores Nayla","Nayla engines")} style={{display:"grid",placeItems:"center",padding:"9px 0 14px"}}><StudioNaylaLogo width={170}/></div>
  <div className="ajn-carousel-stage" onPointerDown={down} onPointerUp={up} onPointerCancel={()=>{origin.current=null;}} onPointerLeave={()=>{origin.current=null;}}>
   <div className="ajn-carousel-cards">
    {[-1,0,1].map(offset=>{
      const index=wrap(active+offset),e=ENGINES[index];
      return <button key={e.id} type="button" aria-label={T(`Abrir ${e.label}, ${e.name}`,`Open ${e.label}, ${e.name}`)} aria-pressed={offset===0}
       className={`ajn-engine-tile glass-glow-button ${offset===0?'is-active':offset<0?'is-prev':'is-next'}`}
       onClick={()=>{if(Date.now()-swipeAt.current<350)return;enter(e.id);}}>
       <span className="ajn-engine-art"><EngineArt name={e.id}/></span>
       <span className="ajn-engine-kicker">{engineNote(e.id)}</span><strong>{e.label}</strong><span className="ajn-tile-name">{e.name}</span>
      </button>;
    })}
   </div>
  </div>
  {catalogMode&&current.id!=="api"&&<FactoryConnectionBadge key={current.id} engine={current.id} session={session}/>}<div className="ajn-category-heading"><div><span className="generar-eyebrow">{T('EXPLORAR APLICACIONES','EXPLORE APPLICATIONS')}</span><h3>{T('¿Qué quieres crear?','What do you want to create?')}</h3></div><span className="ajn-category-count">{current.categories.length} {T("módulos","modules")} · {current.label}</span></div>
  <div className="ajn-carousel-categories">{current.categories.map(c=><button key={c} type="button" className="ajn-category-tile glass-glow-button" onClick={()=>enter(current.id,c)} aria-label={T(`Abrir ${CATEGORIES[c]} en ${current.label}`,`Open ${catName(c)} in ${current.label}`)}><CategoryArt name={c}/><div className="ajn-module-text"><strong>{catName(c)}</strong><span>{moduleNote(c)}</span></div></button>)}</div>
  <StudioLaunch info={launch.intro} onCancel={launch.cancel}/>
  <style jsx global>{`
   .ajn-engine-carousel{position:relative;isolation:isolate;flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:22px 14px 26px;display:flex;flex-direction:column;align-items:center;gap:11px;box-sizing:border-box;color:#f7f7f8}
   .ajn-home-background{position:absolute;inset:0;z-index:-1;pointer-events:none;overflow:hidden}.ajn-motion-control{font-size:10px;min-height:32px;padding:6px 10px}.ajn-motion-paused .ajn-engine-tile.is-active .ajn-engine-art{animation:none}
   .ajn-carousel-heading{text-align:center}.ajn-carousel-heading h2{margin:5px 0;font-size:24px;letter-spacing:.04em}.ajn-carousel-heading p{margin:0;color:#8e8e93;font-size:12px}
   .ajn-carousel-stage{width:min(100%,640px);touch-action:pan-y;user-select:none}
   .ajn-carousel-cards{height:clamp(164px,34vw,255px);display:grid;grid-template-columns:1fr 1.35fr 1fr;align-items:center;gap:clamp(5px,1.4vw,14px);padding:6px 1px;box-sizing:border-box}
   .ajn-engine-tile{padding:10px 4px 13px;min-width:0;min-height:0;border-radius:18px;cursor:pointer;color:#f7f7f8;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;background:linear-gradient(145deg,rgba(255,255,255,.075),rgba(255,255,255,.025));border:1px solid rgba(var(--glow-color-rgb),calc(var(--glow-intensity)*.42));box-shadow:inset 0 1px 0 rgba(255,255,255,.13),0 14px 36px rgba(0,0,0,.34);transition:transform .25s ease,opacity .25s ease,background .25s ease}
   .ajn-engine-tile.is-prev,.ajn-engine-tile.is-next{transform:scale(.94);opacity:.72}.ajn-engine-tile.is-active{transform:scale(1.02);background:linear-gradient(145deg,rgba(255,255,255,.115),rgba(255,255,255,.04));box-shadow:inset 0 1px 0 rgba(255,255,255,.13),0 14px 36px rgba(0,0,0,.34),0 0 calc(var(--glow-spread)*.5) rgba(var(--glow-color-rgb),calc(var(--glow-intensity)*.14))}
   .ajn-engine-art{width:min(100%,138px);display:block;color:#f4f4f5}.ajn-engine-art svg{width:100%;height:auto;display:block}.ajn-engine-tile.is-active .ajn-engine-art{animation:ajn-engine-float 3.4s ease-in-out 3}
   @keyframes ajn-engine-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
   .ajn-engine-tile strong{font-size:clamp(16px,3.5vw,22px);letter-spacing:.04em}.ajn-tile-name{font-size:clamp(9px,2.3vw,12px);color:#8e8e93;text-align:center}
   .ajn-carousel-controls{display:flex;align-items:center;gap:10px}.ajn-carousel-dots{display:flex;gap:3px}.ajn-carousel-dots button{width:32px;height:36px;border:0;background:none;display:grid;place-items:center;cursor:pointer}.ajn-carousel-dots button span{display:block;width:7px;height:7px;background:#8e8e93;border-radius:100%}.ajn-carousel-dots button.is-current span{width:18px;background:#f4f4f5;border-radius:7px}
   .ajn-engine-info{text-align:center;display:grid;gap:3px;min-height:40px}.ajn-engine-info strong{font-size:16px}.ajn-engine-info span{font-size:12px;color:#8e8e93}.ajn-enter-engine{min-width:min(100%,220px);margin:0 auto 4px}
   .ajn-category-heading{margin-top:5px;width:min(100%,640px);text-align:center}
   .ajn-carousel-categories{display:flex;justify-content:center;flex-wrap:wrap;gap:8px;width:min(100%,640px)}
   .ajn-category-tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;width:clamp(56px,17vw,99px);min-height:71px;border-radius:13px;padding:6px;color:#f4f4f5;cursor:pointer;background:rgba(255,255,255,.055);border:1px solid rgba(var(--glow-color-rgb),.16)}
   .ajn-category-tile svg{width:32px;height:32px}.ajn-category-tile span{font-size:11px;color:#8e8e93;line-height:1.35}
   .ajn-engine-carousel button:focus-visible{outline:2px solid #f4f4f5;outline-offset:3px}
   @media (max-width:360px){.ajn-engine-carousel{padding:16px 10px 22px;gap:8px}.ajn-carousel-cards{height:150px;gap:4px}.ajn-category-tile{min-height:64px;width:56px}.ajn-category-tile svg{width:26px;height:26px}}
   .ajn-engine-carousel{gap:14px;padding:32px 24px 28px;background:radial-gradient(ellipse at 50% 28%,rgba(135,207,255,.07),transparent 58%);}
   .ajn-carousel-heading{text-align:center;width:min(100%,920px)}.ajn-carousel-heading h2{font-size:clamp(27px,4.7vw,45px);letter-spacing:-.055em;font-weight:750;line-height:1.08;margin:10px 0}.ajn-carousel-heading h2 span{color:#87cfff}.ajn-carousel-heading p{font-size:13px;line-height:1.5;color:#adb0b9}
   .ajn-carousel-stage{width:min(100%,920px)}.ajn-carousel-cards{height:clamp(190px,30vw,282px);gap:18px}.ajn-engine-tile{position:relative;height:86%;overflow:hidden;padding:14px 10px 20px;border-radius:24px;gap:4px}.ajn-engine-tile.is-active{height:100%;background:radial-gradient(ellipse at 50% 35%,rgba(135,207,255,.16),transparent 74%),linear-gradient(150deg,rgba(255,255,255,.115),rgba(255,255,255,.025));border-color:rgba(208,237,255,.5);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 14px 42px #0008,0 0 25px rgba(135,207,255,.10)}.ajn-engine-tile:after{content:'';position:absolute;inset:0;border-radius:inherit;background:linear-gradient(135deg,rgba(255,255,255,.09),transparent 40%);pointer-events:none}.ajn-engine-art{width:min(100%,155px);filter:drop-shadow(0 0 14px rgba(135,207,255,.19))}.ajn-engine-tile.is-active .ajn-engine-art{color:#e7f7ff}.ajn-engine-kicker{font-size:9px;color:#aab1bd;letter-spacing:.065em;text-align:center}.ajn-engine-tile strong{font-size:clamp(20px,4vw,30px);letter-spacing:.06em}.ajn-tile-name{font-size:12px;color:#b6bac3}
   .ajn-engine-info strong{font-size:19px}.ajn-engine-info span{color:#a2a7b0}.ajn-enter-engine{min-width:min(100%,280px);border-color:#ffffff50;letter-spacing:.1em}.ajn-motion-control{opacity:.65}
   .ajn-category-heading{width:min(100%,920px);display:flex;justify-content:space-between;align-items:end;text-align:left;margin-top:10px;border-top:1px solid #ffffff14;padding-top:17px}.ajn-category-heading h3{font-size:21px;letter-spacing:-.03em;margin:5px 0 0}.ajn-category-count{font-size:11px;color:#a2a7b0;white-space:nowrap}
   .ajn-carousel-categories{width:min(100%,920px);display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}.ajn-category-tile{width:100%;min-height:124px;position:relative;align-items:flex-start;justify-content:center;text-align:left;padding:14px 12px;gap:8px;background:linear-gradient(145deg,#ffffff0d,#ffffff05);border-radius:17px;border-color:#ffffff1c;transition:background .2s,border .2s,transform .2s}.ajn-category-tile:hover{background:#ffffff13;border-color:#b4dcff55;transform:translateY(-3px)}.ajn-category-tile svg{width:30px;height:30px;color:#e7f7ff}.ajn-module-text{display:grid;gap:3px}.ajn-module-text strong{font-size:14px;color:#fff}.ajn-module-text span{font-size:10px;line-height:1.35;color:#a2a7b0}.ajn-category-tile .ajn-module-arrow{position:absolute;top:11px;right:12px;color:#8a919b;font-size:15px}
   @media(max-width:620px){.ajn-engine-carousel{padding:22px 14px 24px;gap:10px}.ajn-carousel-heading h2{font-size:31px;margin:7px 0}.ajn-carousel-heading p{font-size:12px}.ajn-carousel-cards{height:184px;gap:7px}.ajn-engine-tile{border-radius:17px;padding:7px 4px 12px}.ajn-engine-tile strong{font-size:21px}.ajn-engine-kicker{font-size:8px}.ajn-tile-name{font-size:10px}.ajn-engine-art{max-width:106px}.ajn-carousel-categories{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.ajn-category-tile{min-height:72px;flex-direction:row;align-items:center;justify-content:flex-start;padding:10px 8px;gap:8px}.ajn-category-tile svg{width:27px;height:27px;flex:0 0 27px}.ajn-module-text strong{font-size:13px}.ajn-category-tile .ajn-module-arrow{right:7px;top:7px;font-size:12px}.ajn-module-text span{font-size:10px}.ajn-category-heading h3{font-size:18px}.ajn-category-heading{margin-top:4px;padding-top:12px}.ajn-category-count{font-size:10px}}
   .ajn-carousel-controls .generar-icon-button{background:rgba(255,255,255,.07);border:1px solid #ffffff33;color:#fff;box-shadow:inset 0 1px 0 #ffffff20}.ajn-carousel-controls .generar-icon-button:hover{background:#ffffff20}.ajn-category-tile .ajn-module-arrow svg{width:13px;height:13px;display:block;color:#a2a7b0}.ajn-carousel-cards{height:clamp(188px,25vw,245px)}.ajn-engine-carousel{gap:10px;padding-top:24px}.ajn-category-heading{margin-top:5px}.ajn-category-tile{min-height:105px}.ajn-motion-control{min-height:27px;font-size:9px}
   @media(max-width:620px){.ajn-engine-carousel{padding-top:16px;gap:8px}.ajn-carousel-cards{height:167px}.ajn-engine-art{max-width:89px}.ajn-category-tile{min-height:66px}.ajn-category-heading{padding-top:10px}.ajn-category-tile .ajn-module-arrow svg{width:10px;height:10px}.ajn-engine-info{min-height:35px}.ajn-carousel-controls .generar-icon-button{height:34px;width:34px;flex-basis:34px}.ajn-carousel-heading h2{font-size:29px}}
   .ajn-engine-tile.is-prev .ajn-engine-art,.ajn-engine-tile.is-next .ajn-engine-art{max-width:110px}.ajn-engine-tile.is-prev,.ajn-engine-tile.is-next{padding:10px 5px 15px}.ajn-engine-tile.is-prev .ajn-tile-name,.ajn-engine-tile.is-next .ajn-tile-name{font-size:11px}
   @media(max-width:620px){.ajn-engine-tile.is-prev .ajn-engine-art,.ajn-engine-tile.is-next .ajn-engine-art{max-width:69px}.ajn-engine-tile.is-prev,.ajn-engine-tile.is-next{padding:5px 3px 9px;gap:2px}.ajn-engine-tile.is-prev .ajn-tile-name,.ajn-engine-tile.is-next .ajn-tile-name{font-size:9px}}
   .ajn-gpu-rotor{transform-box:view-box;animation:ajn-fan-spin 1.2s linear infinite}.ajn-engine-tile:not(.is-active) .ajn-gpu-rotor{animation-duration:2.2s}.ajn-gpu-rotor[data-fan="82"]{animation-direction:reverse}
   .ajn-api-line{stroke-dasharray:6 5;animation:ajn-data-flow 1.25s linear infinite}.ajn-api-nodes{animation:ajn-api-pulse 2.4s ease-in-out infinite;transform-box:fill-box;transform-origin:center}.ajn-cpu-core{animation:ajn-core-pulse 2s ease-in-out infinite}.ajn-cpu-pin{stroke-dasharray:8 4;animation:ajn-data-flow 1.7s linear infinite}.ajn-category-tile:hover svg{animation:ajn-module-pulse 1s ease-in-out infinite alternate}
   @keyframes ajn-fan-spin{to{transform:rotate(360deg)}}@keyframes ajn-data-flow{to{stroke-dashoffset:-22}}@keyframes ajn-api-pulse{0%,100%{opacity:.85}50%{opacity:.25;filter:drop-shadow(0 0 4px #c6e9ff)}}@keyframes ajn-core-pulse{0%,100%{opacity:.45}50%{opacity:1;filter:drop-shadow(0 0 5px #b7e7ff)}}@keyframes ajn-module-pulse{to{filter:drop-shadow(0 0 6px #96d2ff);transform:translateY(-2px)}}
   .ajn-motion-paused .ajn-gpu-rotor,.ajn-motion-paused .ajn-api-line,.ajn-motion-paused .ajn-api-nodes,.ajn-motion-paused .ajn-cpu-core,.ajn-motion-paused .ajn-cpu-pin,.ajn-motion-paused .ajn-category-tile svg{animation-play-state:paused}
   .ajn-effect-controls{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:7px}.ajn-background-picker{display:flex;align-items:center;gap:7px;border:1px solid #ffffff20;border-radius:10px;background:#11161bcc;padding:4px 8px}.ajn-background-picker span{color:#aab1bd;font-size:9px;letter-spacing:.08em;font-weight:700}.ajn-background-picker select{max-width:155px;background:#15191d;color:#e7edf3;border:0;font:inherit;font-size:12px;outline-offset:2px;cursor:pointer}.ajn-background-picker option{background:#15191d;color:#fff}
   @media(max-width:620px){.ajn-background-picker{padding:3px 6px}.ajn-background-picker select{font-size:11px;max-width:128px}.ajn-effect-controls{gap:5px}.ajn-motion-control{font-size:8px}}
   @media(prefers-reduced-motion:reduce){.ajn-gpu-rotor,.ajn-api-line,.ajn-api-nodes,.ajn-cpu-core,.ajn-cpu-pin,.ajn-category-tile svg{animation:none!important}}
   @media(prefers-reduced-motion:reduce){.ajn-engine-tile{transition:none}.ajn-engine-tile.is-active .ajn-engine-art{animation:none}}
  `}</style>
 </main>;
}
