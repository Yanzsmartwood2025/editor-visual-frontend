import StudioFileInput from '../StudioFileInput';
import StudioMediaPlayer from '../StudioMediaPlayer';
import StudioSelect from '../StudioSelect';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {GenerarModuleProps} from '../types';
import {APPS,LABEL,initial,needsText,needsInput,needsPrompt,prepare,validate,type Form,type Mode} from '../../../lib/audioAppContracts';
export default function AudioAppWorkbench({context,kind}:{context:GenerarModuleProps['context'];kind:'api'|'gpu'|'music'|'cpu'}){
 const apps=APPS.filter(a=>kind==='api'?a.engine==='api':kind==='music'?a.id==='ace':kind==='cpu'?a.engine==='cpu':a.engine==='gpu'&&a.id!=='ace');
 const [id,setId]=useState(apps[0].id),app=apps.find(a=>a.id===id)||apps[0];
 const [mode,setMode]=useState<Mode>(app.modes[0]);
 const [f,setF]=useState<Form>({...initial});
 const [draft,setDraft]=useState<ReturnType<typeof prepare>|null>(null);
 const [files,setFiles]=useState<Partial<Record<'source'|'reference'|'result',{name:string;url:string}>>>({});
 const [error,setError]=useState('');
 const urls=useRef<string[]>([]);
 const clear=()=>{urls.current.forEach(u=>URL.revokeObjectURL(u));urls.current=[];};
 useEffect(()=>()=>clear(),[]);
 const reset=()=>{clear();setF({...initial});setDraft(null);setFiles({});setError('');};
 const update=<K extends keyof Form>(k:K,v:Form[K])=>{setF(p=>({...p,[k]:v}));setDraft(null);};
 function pick(file:File|undefined,key:'source'|'reference'|'result'){
  if(!file)return;
  if(!(file.type.startsWith('audio/')||/\.(wav|mp3|flac|m4a|aac|opus|ogg|aiff)$/i.test(file.name))||file.size<=0||file.size>80*1024*1024){setError('Selecciona audio de hasta 80 MB.');return;}
  const url=URL.createObjectURL(file);urls.current.push(url);setFiles(p=>({...p,[key]:{url,name:file.name}}));setError('');
  if(key!=='result')update(key,'local:'+file.name);
 }
 const b=(label:string,el:ReactNode)=><label className="generar-field"><span className="generar-form-label">{label}</span>{el}</label>;
 const picker=(key:'source'|'reference')=><div className="generar-audio-source-list">{b(key==='source'?'ENTRADA LOCAL':'REFERENCIA LOCAL',<StudioFileInput accept="audio/*,.wav,.flac" onChange={e=>pick(e.target.files?.[0],key)}/>)}{files[key]&&<StudioMediaPlayer src={files[key]!.url}/>}
 {b('O ARCHIVO DE BÓVEDA PRIVADA',<StudioSelect value={f[key].startsWith('media:')?f[key]:''} onChange={e=>{setFiles(p=>({...p,[key]:undefined}));update(key,e.target.value);}}><option value="">Selecciona</option>{(context.mediaLibrary||[]).filter(m=>m.tipo==='audio'&&m.privacy==='private').map(m=><option key={m.id} value={'media:'+m.id}>{m.nombre}</option>)}</StudioSelect>)}</div>;
 const errors=validate(app,mode,f);
 function download(){const u=URL.createObjectURL(new Blob([JSON.stringify(draft,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='ajn-'+id+'-'+mode+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 return <section data-generar-module={kind==='music'?'musica':'audio'} className="generar-module-stage"><div className="generar-stage-inner">
 <div className="generar-stage-heading"><span className="generar-eyebrow">{kind==='api'?'API':kind==='cpu'?'CPU':'GPU'} · AUDIO</span><h2>Estudio de audio</h2><p>Prepara una solicitud por aplicación, sin gastar ni alquilar GPU.</p></div>
 <div className="generar-glass-panel"><div className="generar-segmented">{apps.map(a=><button key={a.id} type="button" className={'generar-segment-button glass-glow-button '+(a.id===id?'active':'')} onClick={()=>{reset();setId(a.id);setMode(a.modes[0]);}}>{a.name}</button>)}</div></div>
 <div className="generar-glass-panel generar-audio-workbench"><div className="generar-audio-page-intro"><span className="generar-eyebrow">{app.engine.toUpperCase()} · {app.model}</span><h2>{app.name}</h2><a href={app.docs} target="_blank" rel="noreferrer">Documentación oficial</a></div>
 <div className="generar-status-card"><strong>EJECUCIÓN BLOQUEADA · PREPARACIÓN LOCAL</strong><p>{app.note}</p></div>
 <div className="generar-segmented">{app.modes.map(m=><button key={m} className={'generar-segment-button glass-glow-button '+(m===mode?'active':'')} onClick={()=>{reset();setMode(m);}}>{LABEL[m]}</button>)}</div>
 {needsInput(mode)&&picker('source')}{mode==='master'&&picker('reference')}
 {needsText(mode)&&b('TEXTO',<textarea className="generar-textarea" value={f.text} onChange={e=>update('text',e.target.value)}/>)}
 {needsPrompt(mode)&&b('DESCRIPCIÓN',<textarea className="generar-textarea" value={f.prompt} onChange={e=>update('prompt',e.target.value)}/>)}
 {['tts','stt','dialogue','clone'].includes(mode)&&b('IDIOMA',<StudioSelect value={f.language} onChange={e=>update('language',e.target.value)}><option value="es">Español</option><option value="en">English</option></StudioSelect>)}
 {['tts','change','clone','dialogue'].includes(mode)&&b('IDENTIFICADOR / VOZ DE BIBLIOTECA',<input type="text" value={f.voice} onChange={e=>update('voice',e.target.value)}/>)}
 {['clone','change'].includes(mode)&&<label className="generar-rights-confirm"><input type="checkbox" checked={f.consent} onChange={e=>update('consent',e.target.checked)}/> Tengo los derechos y consentimiento de la voz.</label>}
 {(app.id==='ace'&&mode==='music'||mode==='effects')&&b('DURACIÓN (S)',<input type="number" min={mode==='effects'?.5:10} max={mode==='effects'?30:180} step={.5} value={f.duration} onChange={e=>update('duration',Number(e.target.value))}/>)}
 {app.id==='ace'&&mode==='music'&&<><label><input type="checkbox" checked={f.instrumental} onChange={e=>update('instrumental',e.target.checked)}/> Instrumental</label>{!f.instrumental&&b('LETRA PROPIA / AUTORIZADA',<textarea className="generar-textarea" value={f.lyrics} onChange={e=>update('lyrics',e.target.value)}/>)}</>}
 {mode==='repaint'&&<div className="generar-audio-two-col">{b('INICIO (S)',<input type="number" min={0} value={f.start} onChange={e=>update('start',Number(e.target.value))}/>)}{b('FIN (S)',<input type="number" min={0} value={f.end} onChange={e=>update('end',Number(e.target.value))}/>)}</div>}
 {mode==='effects'&&<>{b('INFLUENCIA',<input type="range" min={0} max={1} step={.1} value={f.influence} onChange={e=>update('influence',Number(e.target.value))}/>)}<label><input type="checkbox" checked={f.loop} onChange={e=>update('loop',e.target.checked)}/> Repetir</label></>}
 {mode==='stems'&&<p>6 pistas previstas: voz, batería, bajo, guitarra, piano, otros.</p>}
 {app.id==='whisper'&&<p>Salida prevista: texto con marcas por palabra.</p>}
 {error&&<div className="generar-status-card error" role="alert">{error}</div>}
 {errors.length>0&&<div className="generar-status-card">{errors.join(' ')}</div>}
 <div className="generar-action-row"><button className="generar-primary-action glass-glow-button" disabled={!!errors.length} onClick={()=>setDraft(prepare(app,mode,f))}>PREPARAR SOLICITUD</button><button className="generar-secondary-action glass-glow-button" disabled title={app.note}>GENERAR · BLOQUEADO</button></div>
 {draft&&<div className="generar-status-card"><strong>SOLICITUD LOCAL PREPARADA</strong><p>No se envió un archivo ni se inició un trabajo.</p><button className="generar-secondary-action glass-glow-button" onClick={download}>DESCARGAR SOLICITUD JSON</button></div>}
 <div className="generar-result generar-audio-result"><span className="generar-form-label">RESULTADO REAL IMPORTADO</span><p>Importa manualmente un resultado obtenido por otra vía; no representa una generación de esta solicitud.</p><StudioFileInput accept="audio/*,.wav,.flac" onChange={e=>pick(e.target.files?.[0],'result')}/>{files.result&&<><StudioMediaPlayer src={files.result.url}/><a className="generar-secondary-action glass-glow-button" href={files.result.url} download={files.result.name}>DESCARGAR ARCHIVO</a></>}</div>
 </div></div></section>;
}
