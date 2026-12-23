import React from 'react';
import { firebaseHeaders } from '../../../lib/apiClient';
import type { GenerarModuleContext } from '../types';
import { factoryCatalog, factoryStateLabel } from '../../../lib/gpu/factoryCatalog';
const familyLabels: Record<string,string> = {'video-cpu':'Video · CPU','audio-cpu':'Audio · CPU','image-cpu':'Imagen · CPU','image-gpu':'Imagen · GPU','video-gpu':'Video · GPU','audio-gpu':'Audio · GPU','metahuman':'MetaHuman · Windows'};
const remoteLabels: Record<string,string> = {PENDING_VERIFY:'Pendiente de verificar',BLOCKED_MODEL_NOT_CACHED:'Caché de modelos pendiente',BLOCKED_LICENSE_AND_MODEL:'Licencia y modelos pendientes',BLOCKED_EXTERNAL_INSTALL:'Instalación externa pendiente',SOURCE_CACHED:'Código en caché; ejecución pendiente',MODEL_CACHED:'Modelos en caché; no certifica inferencia',RUNTIME_VERIFIED:'Prueba de runtime registrada; no certifica todos los modelos'};
import { parseEditorCatalog, type RemoteFamily } from '../../../lib/gpu/factoryCatalogContract';
export default function GpuFactoryCatalog({session}: {session: GenerarModuleContext['session']}) {
 const [connection,setConnection]=React.useState('checking');
 const [families,setFamilies]=React.useState<RemoteFamily[]>([]);
 React.useEffect(()=>{
  let cancelled=false;
  setFamilies([]);
  setConnection('checking');
  if(!session?.accessToken){setConnection('no_access');return;}
  const controller=new AbortController();
  fetch('/api/gpu/factory-catalog',{headers:firebaseHeaders(session),cache:'no-store',signal:controller.signal})
   .then(async r=>r.ok?await r.json():{status:'no_access'})
   .then(r=>{if(cancelled)return;const valid=parseEditorCatalog(r);setConnection(valid?'connected':r?.status==='not_configured'?'not_configured':r?.status==='no_access'?'no_access':'unavailable');setFamilies(valid??[]);})
   .catch(()=>{if(!cancelled)setConnection('unavailable');});
  return ()=>{cancelled=true;controller.abort();};
 },[session?.accessToken]);
 const connected=connection==='connected';

 return <section aria-label="Inventario de motores creativos" style={{gridColumn:'1 / -1',display:'grid',gap:12,padding:16,border:'1px solid rgba(255,255,255,.2)',borderRadius:18,background:'#111316',color:'#f5f6f7'}} data-testid="factory-catalog">
 <header><strong>FÁBRICA CREATIVA</strong><p role="status" style={{fontSize:12}}>{connected?'Catálogo de Oracle conectado (no acredita ejecución)':connection==='checking'?'Comprobando catálogo…':connection==='not_configured'?'Conexión pendiente de configuración':'Catálogo remoto no disponible'}</p><p style={{fontSize:13,margin:'6px 0',color:'#c3c5cb'}}>Inventario de preparación: los motores no se consideran instalados hasta comprobarlos. Esta vista no inicia ni alquila GPU.</p></header>
 {connected && <section aria-label="Estado remoto por familia" style={{display:'grid',gap:8}}><strong>ESTADO INFORMADO POR EL SERVIDOR</strong><small style={{color:'#c3c5cb'}}>Por familia; no equivale a comprobar cada motor. No hay autorización de alquiler en esta consulta.</small><ul style={{display:'grid',gap:5,listStyle:'none',margin:0,padding:0}}>{families.map(f=><li key={f.id} style={{display:'flex',flexWrap:'wrap',gap:8,justifyContent:'space-between',padding:'8px 10px',border:'1px solid #35383d',borderRadius:8}}><span>{familyLabels[f.id]}</span><strong>{remoteLabels[f.status]}</strong></li>)}</ul>{!families.length&&<small>No se recibieron estados verificables.</small>}</section>}
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,220px),1fr))',gap:8}}>{factoryCatalog.map(m=><article key={m.id} style={{display:'grid',gap:4,padding:10,border:'1px solid #35383d',borderRadius:12}}><small>{m.compute} · {factoryStateLabel[m.state]}</small><strong>{m.name}</strong><span>{m.task}</span><small style={{color:'#c3c5cb'}}>{m.detail}</small></article>)}</div>
 </section>;
}
