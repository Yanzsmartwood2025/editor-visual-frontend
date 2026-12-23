import {useEffect,useState} from 'react';
import {applyEditDraft,parseLocalEdit,type EditClip,type EditDraft} from '../lib/naturalEditPlan';
export default function NaturalEditWorkbench<T extends EditClip>({timeline,onApply,onAskNayla}:{timeline:T[];onApply:(next:T[])=>void;onAskNayla:(message:string)=>void}){
 const [text,setText]=useState(''),[draft,setDraft]=useState<EditDraft|null>(null),[notice,setNotice]=useState(''),[undo,setUndo]=useState<T[]|null>(null);
 const [applied,setApplied]=useState<string|null>(null);
 const prepare=()=>{const r=parseLocalEdit(text,timeline);setDraft(r.status==='draft'?r.draft:null);setNotice(r.status==='clarify'?r.question:'Instrucción preparada. Revisa y aplica al proyecto si estás de acuerdo.');};
 const apply=()=>{if(!draft)return;try{const next=applyEditDraft(timeline,draft);setUndo(timeline);onApply(next);setApplied(JSON.stringify(next));setDraft(null);setNotice('Cambio aplicado al timeline. No se exportó ni se alquiló GPU.');}catch(e){setNotice(e instanceof Error?e.message:'No se pudo aplicar.');setDraft(null);}};
 const canUndo=undo!==null&&applied===JSON.stringify(timeline);
 useEffect(()=>{if(undo&&!canUndo){setUndo(null);setApplied(null);}},[undo,canUndo]);
 return <div className="neon-btn" style={{display:'grid',gap:10,textAlign:'left',padding:12}}>
  <strong>EDITAR CON TUS PALABRAS</strong>
  <p style={{fontSize:'0.8rem'}}>Elige funciones simples sin IA ni gasto. Para instrucciones complejas, consulta a Nayla en su chat y revisa la propuesta.</p>
  <label>Tu instrucción<textarea value={text} placeholder="Corta 2 segundos al inicio de V1" maxLength={500} onChange={e=>{setText(e.target.value);setDraft(null);setNotice('');}} style={{width:'100%',minHeight:80,background:'var(--glass-bg)',color:'inherit'}} /></label>
  <div><button className="neon-btn" type="button" disabled={!text.trim()} onClick={prepare}>PREPARAR CAMBIO LOCAL</button> <button className="neon-btn" type="button" disabled={!text.trim()} onClick={()=>onAskNayla(text)}>CONSULTAR A NAYLA</button></div>
  {notice&&<p role="status">{notice}</p>}
  {draft&&<div><p>{draft.description}</p><button className="neon-btn" type="button" onClick={apply}>APLICAR CAMBIO</button> <button className="neon-btn" type="button" onClick={()=>{setDraft(null);setNotice('Cambio descartado.');}}>DESCARTAR</button></div>}
  <button className="neon-btn" type="button" disabled={!canUndo} onClick={()=>{if(!undo||!canUndo)return;onApply(undo);setUndo(null);setApplied(null);setNotice('Edición anterior restaurada.');}}>DESHACER ÚLTIMO CAMBIO</button>
 </div>
}
