import GenerarIcon from '../GenerarIcon';
import VisualAppDraft from '../VisualAppDraft';
import AudioAppWorkbench from '../audio-apps/AudioAppWorkbench';
import type {GenerarModule,GenerarModuleContext} from '../types';
export default function CpuWorkspace({activeModule,onModule,context}:{activeModule:GenerarModule|null;onModule:(m:GenerarModule|null)=>void;context:GenerarModuleContext}){
 const items=[{id:'imagen',label:'IMAGEN',desc:'Preparación local'},{id:'video',label:'VIDEO',desc:'Render y edición'},{id:'audio',label:'AUDIO',desc:'Mastering y limpieza'}] as const;
 if(!activeModule)return <div className="generar-module-grid">{items.map(m=><button key={m.id} type="button" className="generar-module-button glass-glow-button" onClick={()=>onModule(m.id)}><span className="generar-choice-icon"><GenerarIcon name={m.id}/></span><span className="generar-module-copy"><strong>{m.label}</strong><span>{m.desc}</span><em>PREPARACIÓN</em></span></button>)}</div>;
 return <div className="generar-module-shell"><div className="generar-module-toolbar"><button type="button" className="generar-back-button glass-glow-button" onClick={()=>onModule(null)} aria-label="Volver a CPU">← CPU</button></div>{activeModule==='imagen'?<VisualAppDraft mode="cpu-image"/>:activeModule==='video'?<VisualAppDraft mode="cpu-video"/>:activeModule==='audio'?<AudioAppWorkbench context={context} kind="cpu"/>:<p role="status">No hay un módulo CPU para esta acción.</p>}</div>;
}
