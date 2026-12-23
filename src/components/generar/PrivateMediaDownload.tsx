import {useState} from 'react';
import {firebaseHeaders} from '../../lib/apiClient';
import type {GenerarModuleContext,GenerarMediaItem} from './types';
export default function PrivateMediaDownload({session,item}:{session:GenerarModuleContext['session'];item:GenerarMediaItem}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const valid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id);
 const download=async()=>{if(busy||!session?.accessToken||!valid)return;setBusy(true);setError('');
 try {
  const r=await fetch('/api/media/download?id='+encodeURIComponent(item.id),{headers:firebaseHeaders(session),cache:'no-store',redirect:'error'});
  if(!r.ok){const body=await r.json().catch(()=>({}));throw new Error(body.error||'No se pudo preparar la descarga.');}
  const declared=Number(r.headers.get('content-length'));
  if(Number.isFinite(declared)&&declared>80*1024*1024)throw new Error('Archivo mayor que el límite temporal de descarga.');
  const b=await r.blob();if(!b.size||b.size>80*1024*1024)throw new Error('Archivo vacío o excede 80 MB.');
  if(!/^(audio|video|image)\//i.test(b.type)&&b.type!=='application/octet-stream')throw new Error('Tipo de archivo inesperado.');
  const name=(item.nombre||'ajn-resultado').replace(/[^a-zA-Z0-9._ -]/g,'-').slice(0,140)||'ajn-resultado';
  const url=URL.createObjectURL(b);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(e){setError(e instanceof Error?e.message:'No se pudo descargar.');}finally{setBusy(false)}};
 return <><button type="button" className="generar-secondary-action glass-glow-button" disabled={!valid||!session?.accessToken||busy} onClick={()=>void download()}>{busy?'PREPARANDO…':'DESCARGAR RESULTADO'}</button>{error&&<small role="alert">{error}</small>}</>
}
