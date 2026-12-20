import {useCallback,useEffect,useState} from 'react';
import type {FirebaseSession} from '../lib/firebaseClient';

type Row={id:string;instanceId:number|null;gpu:string|null;status:'renting'|'active'|'cleanup_pending'|'deleted';
  hourlyUsd:number;createdAt:string;destructionConfirmedAt:string|null;
  localEstimate:{usd:number;from:'active'|'request'}|null;reportedUsd:number|null;observedUnderUsd:number|null};
type HistoryReply={rows:Row[];billingAvailable:boolean;nextPage:number|null;checkedAt:string};
const money=(n:number)=>n>0&&n<.01?'menos de $0,01':new Intl.NumberFormat('es-EC',
  {style:'currency',currency:'USD',maximumFractionDigits:3}).format(n);
const exactMoney=(n:number)=>new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD',maximumFractionDigits:4}).format(n);
const date=(s:string)=>new Intl.DateTimeFormat('es-EC',{dateStyle:'short',timeStyle:'short',timeZone:'America/Guayaquil'}).format(new Date(s));
const labels={renting:'Arrancando',active:'En uso',cleanup_pending:'Borrado por confirmar',deleted:'Destruida'};

export default function ConcertGpuHistory({auth}:{auth:FirebaseSession}) {
  const [page,setPage]=useState(0);
  const [history,setHistory]=useState<HistoryReply|null>(null);
  const [notice,setNotice]=useState('');
  const read=useCallback(async(signal?:AbortSignal)=>{
    try{
      const response=await fetch('/api/gpu/concert/history?page='+page,{cache:'no-store',signal,
        headers:{Authorization:'Bearer '+auth.accessToken}});
      if(!response.ok)throw new Error(response.status===403?'Solo el operador puede ver los cobros.':'El historial no está disponible ahora.');
      const value=await response.json() as HistoryReply;
      if(signal?.aborted)return;
      setHistory(value);
      setNotice('');
    }catch(e){if(!signal?.aborted){setHistory(null);setNotice(e instanceof Error?e.message:'El historial no está disponible ahora.');}}
  },[auth.accessToken,page]);
  useEffect(()=>{
    const controller=new AbortController();
    void read(controller.signal);
    const timer=window.setInterval(()=>void read(controller.signal),30000);
    return ()=>{controller.abort();window.clearInterval(timer);};
  },[read]);
  function move(target:number){setHistory(null);setPage(target);}
  return <section aria-label="Consumo e historial de GPU" style={{borderTop:'1px solid #444',paddingTop:14,marginTop:18}}>
    <h3 style={{margin:'0 0 8px'}}>Consumo e historial</h3>
    <p style={{margin:'0 0 10px',fontSize:'.8rem',color:'#bbb'}}>
      El consumo en curso es una estimación sin tráfico. Los cobros que registra Vast pueden aparecer después del cierre.
    </p>
    {notice?<p role="status">{notice}</p>:!history?<p role="status">Cargando historial…</p>:<>
      {!history.rows.length&&<p>No hay alquileres registrados en esta página.</p>}
      {!history.billingAvailable&&<p style={{fontSize:'.8rem'}}>Cobro exacto: no disponible por ahora.</p>}
      <ul style={{listStyle:'none',padding:0,margin:0}}>
      {history.rows.map(row=><li key={row.id} style={{padding:'10px 0',borderTop:'1px solid #292929',fontSize:'.86rem'}}>
        <strong>{row.gpu||'PC GPU'}{row.instanceId?' · #'+row.instanceId:''} · {labels[row.status]}</strong><br/>
        <span>Solicitud: {date(row.createdAt)} (Quito) · {money(row.hourlyUsd)}/h</span><br/>
        {row.localEstimate&&<><span>Consumo estimado desde {row.localEstimate.from==='active'?'el arranque':'la solicitud'}: {money(row.localEstimate.usd)}</span><br/></>}
        {row.reportedUsd!==null?<span>Cobro registrado por Vast: {money(row.reportedUsd)}</span>:
          row.observedUnderUsd!==null?<span>Cobro verificado en el panel: menos de {exactMoney(row.observedUnderUsd)}</span>:
          <span>Cobro de Vast: pendiente</span>}
        {row.destructionConfirmedAt&&<><br/><span>Destrucción confirmada: {date(row.destructionConfirmedAt)} (Quito)</span></>}
      </li>)}
      </ul>
      <div style={{display:'flex',gap:10,marginTop:8}}>
        {page>0&&<button type="button" onClick={()=>move(page-1)}>Anterior</button>}
        {history.nextPage!==null&&<button type="button" onClick={()=>move(history.nextPage!)}>Ver más</button>}
        <button type="button" onClick={()=>void read()}>Actualizar historial</button>
      </div>
      <p style={{fontSize:'.8rem'}}><a href="https://cloud.vast.ai/billing/" rel="noreferrer" target="_blank">Ver facturación en Vast</a></p>
    </>}
  </section>;
}
