import StudioFileInput from './StudioFileInput';
import StudioMediaPlayer from './StudioMediaPlayer';
import StudioSelect from './StudioSelect';
import {useEffect,useId,useState} from 'react';
import {visualApps,isAcceptedFile,planValid,fileLimits,type AssetKind,type VisualApp,type VisualMode} from '../../lib/visualAppProfiles';
const emptyFiles=():Record<AssetKind,File[]>=>({image:[],video:[],audio:[]});
const accepts={image:'image/jpeg,image/png,image/webp',video:'video/mp4,video/webm,video/quicktime',audio:'audio/mpeg,audio/wav'};
function LocalPreview({file,kind}:{file:File;kind:AssetKind}){
 const [url,setUrl]=useState('');
 useEffect(()=>{const u=URL.createObjectURL(file);setUrl(u);return()=>URL.revokeObjectURL(u)},[file]);
 return <div className="generar-result">{url&&(kind==='image'?<img src={url} alt={file.name} style={{maxHeight:200,objectFit:'contain'}}/>:kind==='video'?<StudioMediaPlayer kind="video" src={url}/>:<StudioMediaPlayer src={url}/>)}<small>{file.name}</small></div>;
}
function Draft({app}:{app:VisualApp}){
 const id=useId();const [prompt,setPrompt]=useState(''),[negative,setNegative]=useState(''),[seed,setSeed]=useState('42');
 const [files,setFiles]=useState(emptyFiles),[values,setValues]=useState<Record<string,string>>(()=>Object.fromEntries(app.options.map(o=>[o.id,o.initial])));
 const [error,setError]=useState(''),[prepared,setPrepared]=useState(false);
 const invalidate=()=>{setPrepared(false);setError('')};
 const add=(kind:AssetKind,next:FileList|null,max:number)=>{invalidate();const f=Array.from(next||[]);if(f.length>max||f.some(x=>!isAcceptedFile(kind,x))){setError(`Máximo ${max} archivo(s), formato y tamaño permitidos. No se subió nada.`);return;}setFiles(old=>({...old,[kind]:f}));};
 const valid=planValid(app,prompt,files,values,seed);
 const download=()=>{if(!prepared||!valid)return;const plan={schema:1,app:app.id,status:'DRAFT_ONLY',executeAuthorized:false,prompt:prompt.trim(),options:values,...(app.seed?{seed:Number(seed)}:{}),...(app.negative?{negativePrompt:negative}:{}),assets:Object.fromEntries(Object.entries(files).map(([kind,list])=>[kind,list.map(f=>({name:f.name,type:f.type,bytes:f.size}))]))};const url=URL.createObjectURL(new Blob([JSON.stringify(plan,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`${app.id}-borrador.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <div className="generar-glass-panel" style={{display:'grid',gap:12}}>
 <div className="generar-stage-heading"><h2>{app.label}</h2><p>{app.description}</p></div>
 <p role="status" className="generar-status-card">MODO PREPARACIÓN · No se ejecuta el motor, no se suben medios y no se alquila GPU. {app.fixed}</p>
 <small><a href={app.source} target="_blank" rel="noopener noreferrer">Documentación oficial / técnica</a></small>
 {app.assets.map(a=><section key={a.kind} style={{display:'grid',gap:8}}><label htmlFor={id+a.kind} className="generar-form-label">{a.label}</label><StudioFileInput id={id+a.kind} accept={accepts[a.kind]} multiple={a.max>1} onChange={e=>{add(a.kind,e.target.files,a.max);e.target.value='';}}/><small>Hasta {Math.round(fileLimits[a.kind]/1024/1024)} MB por archivo. Vista previa local.</small><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,130px),1fr))',gap:6}}>{files[a.kind].map((f,i)=><LocalPreview key={f.name+f.lastModified+i} file={f} kind={a.kind}/>)}</div>{files[a.kind].length>0&&<button type="button" className="generar-secondary-action glass-glow-button" onClick={()=>{setFiles(o=>({...o,[a.kind]:[]}));invalidate();}}>RETIRAR ARCHIVOS</button>}</section>)}
 <label className="generar-form-label" htmlFor={id+'prompt'}>DESCRIPCIÓN / INSTRUCCIÓN</label><textarea id={id+'prompt'} className="generar-textarea" value={prompt} maxLength={1500} onChange={e=>{setPrompt(e.target.value);invalidate()}}/><small>{prompt.length}/1500</small>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,180px),1fr))',gap:10}}>{app.options.map(o=><label key={o.id}>{o.label}<StudioSelect value={values[o.id]} onChange={e=>{setValues(v=>({...v,[o.id]:e.target.value}));invalidate()}}>{o.values.map(v=><option key={v}>{v}</option>)}</StudioSelect></label>)}{app.seed&&<label>Semilla<input type="number" min="0" max="2147483647" step="1" value={seed} onChange={e=>{setSeed(e.target.value);invalidate()}}/></label>}</div>
 {app.negative&&<label>Indicación negativa<textarea className="generar-textarea" maxLength={1000} value={negative} onChange={e=>{setNegative(e.target.value);invalidate()}}/></label>}
 {error&&<p role="alert">{error}</p>}
 <div className="generar-action-row"><button type="button" className="generar-primary-action glass-glow-button" disabled={!valid} onClick={()=>setPrepared(true)}>PREPARAR BORRADOR</button><button type="button" className="generar-secondary-action glass-glow-button" disabled={!prepared||!valid} onClick={download}>DESCARGAR BORRADOR JSON</button><button type="button" className="generar-primary-action glass-glow-button" disabled aria-describedby={id+'lock'}>GENERAR</button></div><p id={id+'lock'} role="status">{prepared?'Borrador preparado. 0 ejecuciones, sin cargo.':'Pendiente de preparar.'} Generación bloqueada hasta validar modelo, endpoint y coste.</p><div className="generar-status-card"><strong>RESULTADO</strong><p>No hay resultado generado. Las vistas previas corresponden solo a tus archivos originales.</p></div>
 </div>;
}
export default function VisualAppDraft({mode}:{mode:VisualMode}){
 const apps=visualApps.filter(a=>a.mode===mode);const [selected,setSelected]=useState(apps[0]?.id||'');const app=apps.find(a=>a.id===selected)||apps[0];if(!app)return null;
 return <section aria-label="Aplicaciones visuales de preparación" className="generar-stage-inner" style={{display:'grid',gap:12}}><div className="generar-module-grid">{apps.map(a=><button key={a.id} type="button" aria-pressed={app.id===a.id} className="generar-module-button glass-glow-button" onClick={()=>setSelected(a.id)}><span className="generar-module-copy"><strong>{a.label}</strong><span>{a.description}</span><em>PENDIENTE DE VERIFICAR</em></span></button>)}</div><Draft key={app.id} app={app}/></section>;
}
