import React,{useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Player,type PlayerRef} from '@remotion/player';
import {getCompositionDurationInFrames} from '../lib/timelineMetrics';
import {getCanvasDimensionsFromRatio} from '../lib/mediaMetadata';
// The Remotion composition is bundled separately by the app's renderer.
// Keep the editor's compile-time contract limited to the shared timeline metrics:
// importing Skia's TS source into Next's noUnusedLocals check breaks the original build.
// This literal require still points to the exact same runtime composition.
type Metrics=Parameters<typeof getCompositionDurationInFrames>;
export type CompositionPreviewProps=Record<string,unknown>&{timeline:Metrics[0];canvasRatio:string;subtitles?:Metrics[2];logos?:Metrics[3];titles?:Metrics[4];threeScenes?:Metrics[5];vectorAnimations?:Metrics[6];skiaGraphics?:Metrics[7];settings?:{decorations?:Metrics[8]}&Record<string,unknown>};
const PreviewComposition:React.FC<Record<string,unknown>>=(props)=>{
 const RuntimeComposition=require('./MainComposition').MainComposition as React.FC<Record<string,unknown>>;
 return <RuntimeComposition {...props}/>;
};
class PreviewBoundary extends React.Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?<p role="alert">La vista compuesta falló. Cierra y vuelve al visor de material sin perder el proyecto.</p>:this.props.children;}
}
export default function EditorCompositionPreview({input,quality,onClose}:{input:CompositionPreviewProps;quality:string;onClose:()=>void}){
 const ref=useRef<PlayerRef>(null),closeButton=useRef<HTMLButtonElement>(null);const [revision,setRevision]=useState(0);
 const fps=30;const dimensions=getCanvasDimensionsFromRatio(input.canvasRatio,quality);
 const frames=getCompositionDurationInFrames(input.timeline,fps,input.subtitles||[],input.logos||[],input.titles||[],input.threeScenes||[],input.vectorAnimations||[],input.skiaGraphics||[],input.settings?.decorations||[]);
 const invalid=input.timeline.some(x=>(x.tipo==='audio'||x.tipo==='video')&&(!Number.isFinite(x.durationInSeconds)||Number(x.durationInSeconds)<=0));
 const empty=!input.timeline.length&&!input.threeScenes?.length&&!input.vectorAnimations?.length&&!input.skiaGraphics?.length&&!input.settings?.decorations?.length;
 useEffect(()=>{closeButton.current?.focus();const player=ref.current;const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.fullscreenElement){ref.current?.pause();onClose();}};window.addEventListener('keydown',escape);return()=>{window.removeEventListener('keydown',escape);player?.pause();}},[onClose]);
 if(typeof document==='undefined')return null;
 return createPortal(<div role="dialog" aria-modal="true" aria-label="Vista previa compuesta" style={{position:'fixed',inset:0,zIndex:300100,background:'#080808',display:'flex',alignItems:'center',justifyContent:'center',padding:12}}>
 <section className="generar-glass-panel" style={{width:'min(100%,760px)',maxHeight:'96dvh',overflowY:'auto',display:'grid',gap:10,color:'#fff',background:'#111'}}><div className="generar-action-row"><strong>VISTA PREVIA COMPUESTA</strong><button ref={closeButton} type="button" className="neon-btn" onClick={()=>{ref.current?.pause();onClose();}}>CERRAR</button></div><small>{(frames/fps).toFixed(2)} s · {frames} cuadros · {fps} fps · {dimensions.width} × {dimensions.height}. No exporta ni realiza cobros.</small><p style={{fontSize:12,color:'#bbb'}}>Usa composición/timing del render. Los efectos optimizados en 480p/720p y el master FFmpeg aplicado al archivo final pueden diferir; no es certificación del MP4.</p>
 {empty||invalid||frames<=0?<p role="alert">Añade medios con duración conocida o una escena para previsualizar.</p>:<PreviewBoundary key={revision}><div style={{display:'flex',justifyContent:'center'}}><Player ref={ref} component={PreviewComposition} inputProps={{...input}} durationInFrames={frames} fps={fps} compositionWidth={dimensions.width} compositionHeight={dimensions.height} controls autoPlay={false} style={{width:`min(100%, ${Math.min(720,Math.round(490*dimensions.width/dimensions.height))}px)`,background:'#000'}} errorFallback={()=> <p role="alert">No pudo reproducirse la composición. Conservamos el visor original.</p>}/></div></PreviewBoundary>}
 <button type="button" className="neon-btn" onClick={()=>{ref.current?.pause();setRevision(r=>r+1)}}>REINTENTAR VISTA PREVIA</button></section></div>,document.body);
}
