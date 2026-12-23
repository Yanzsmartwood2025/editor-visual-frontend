import { useState,useRef,useEffect,useCallback,type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import StudioGroupLogo from './StudioGroupLogo';
import StudioNaylaLogo from './StudioNaylaLogo';
import StudioFlame from './StudioFlame';
import StudioFlameMotion from './StudioFlameMotion';

type LaunchInfo={title:string;subtitle?:string;icon:ReactNode};
const LAUNCH_MS=1280;
export function useStudioLaunch(){
 const [intro,setIntro]=useState<LaunchInfo|null>(null);
 const pending=useRef<number|null>(null);
 const cancel=useCallback(()=>{if(pending.current!==null){window.clearTimeout(pending.current);pending.current=null;}setIntro(null)},[]);
 useEffect(()=>()=>{if(pending.current!==null)window.clearTimeout(pending.current)},[]);
 const open=useCallback((info:LaunchInfo,done:()=>void,skip=false)=>{
  if(pending.current!==null)return;
  if(skip||typeof window==='undefined'||document.hidden||window.matchMedia('(prefers-reduced-motion: reduce)').matches){done();return;}
  setIntro(info);
  pending.current=window.setTimeout(()=>{pending.current=null;setIntro(null);done()},LAUNCH_MS);
 },[]);
 return {intro,open,cancel};
}
export default function StudioLaunch({info,onCancel}:{info:LaunchInfo|null;onCancel?:()=>void}){
 useEffect(()=>{if(!info||!onCancel)return;let active=true;const handler=(e:KeyboardEvent)=>{if(active&&e.key==='Escape'){e.preventDefault();onCancel()}};window.addEventListener('keydown',handler);return()=>{active=false;window.removeEventListener('keydown',handler)}},[info,onCancel]);
 if(!info||typeof document==='undefined')return null;
 return createPortal(<div className="ajn-launch-screen" role="status" aria-live="polite" data-launch-title={info.title}>
  <div className="ajn-launch-logo"><StudioNaylaLogo width={125}/></div><div className="ajn-launch-brand"><StudioFlame/></div>
  <div className="ajn-launch-halo"/><div className="ajn-launch-orbit"/><div className="ajn-launch-orbit secondary"/>
  <div className="ajn-launch-main"><div className="ajn-launch-icon">{info.icon}</div><StudioGroupLogo width={125}/><strong>{info.title}</strong>{info.subtitle&&<small>{info.subtitle}</small>}</div>
  <div className="ajn-launch-signature"><StudioFlameMotion/></div>
  <style jsx global>{`
  .ajn-launch-screen{position:fixed;inset:0;z-index:2147483646;isolation:isolate;display:grid;place-items:center;overflow:hidden;background:#040609;color:#fff;pointer-events:auto;animation:ajn-launch-in .24s ease-out both;font-family:system-ui,sans-serif}
  .ajn-launch-logo{position:absolute;top:max(20px,env(safe-area-inset-top));left:max(18px,env(safe-area-inset-left));z-index:2}.ajn-launch-brand{position:absolute;top:max(16px,env(safe-area-inset-top));right:max(18px,env(safe-area-inset-right));opacity:1}
  .ajn-launch-main{position:relative;display:flex;flex-direction:column;align-items:center;gap:8px;z-index:2;padding:20px;text-align:center;animation:ajn-launch-exit .22s ease-in 1.06s both}
  .ajn-launch-main>span{font-size:10px;letter-spacing:.22em;color:#9fb6c6;font-weight:800}.ajn-launch-main strong{font-size:clamp(26px,5.7vw,54px);letter-spacing:-.035em;font-weight:750}.ajn-launch-main small{color:#abbac6;font-size:13px}
  .ajn-launch-icon{width:clamp(142px,31vw,245px);height:clamp(142px,31vw,245px);border:1px solid #d3eeff45;display:grid;place-items:center;border-radius:31px;background:radial-gradient(ellipse at 50% 30%,#c4eeff32,transparent 65%),linear-gradient(140deg,#ffffff18,#ffffff04);box-shadow:0 18px 72px #0009,inset 0 1px 0 #ffffff33,0 0 48px #87cfff20;animation:ajn-launch-grow .65s cubic-bezier(.17,.75,.25,1.05) both;transform-origin:center;color:#e3f6ff;overflow:hidden}
  .ajn-launch-icon svg{width:73%;height:73%;max-width:160px;max-height:160px;filter:drop-shadow(0 0 9px #87cfff50)}
  .ajn-launch-halo{position:absolute;inset:-40%;background:radial-gradient(ellipse at 50% 48%,#72b8e923,transparent 30%);animation:ajn-launch-glow 1.28s ease-in-out both}
  .ajn-launch-orbit{position:absolute;width:min(74vw,580px);aspect-ratio:1;top:50%;left:50%;border:1px solid #b7e5ff35;border-radius:50%;transform:translate(-50%,-50%);animation:ajn-launch-ring 1.18s ease-out both}.ajn-launch-orbit.secondary{width:min(56vw,410px);animation-delay:.14s}
  .ajn-launch-signature{position:absolute;mix-blend-mode:screen;bottom:max(12px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);animation:ajn-launch-sign .75s ease-out both}
  @keyframes ajn-launch-in{from{opacity:0}to{opacity:1}}@keyframes ajn-launch-grow{from{transform:scale(.3);opacity:.35}to{transform:scale(1);opacity:1}}@keyframes ajn-launch-ring{0%{transform:translate(-50%,-50%) scale(.35);opacity:0}32%{opacity:.85}100%{transform:translate(-50%,-50%) scale(1.45);opacity:0}}@keyframes ajn-launch-glow{0%,100%{opacity:.4}50%{opacity:1}}@keyframes ajn-launch-sign{from{opacity:0;transform:translate(-50%,10px)}to{opacity:1;transform:translate(-50%,0)}}@keyframes ajn-launch-exit{to{opacity:0;transform:scale(1.03)}}
  @media(prefers-reduced-motion:reduce){.ajn-launch-screen *{animation:none!important}}
  `}</style>
 </div>,document.body)
}
