import {useCallback,useEffect,useState} from 'react';
import ConcertCapture from './ConcertCapture';
import ConcertGpuHistory from './ConcertGpuHistory';
import type {FirebaseSession} from '../lib/firebaseClient';

type Quote={offerId:number;gpu:string;location:string;hourlyUsd:number;estimatedUsd:number};
type Lease={id:string;status:'renting'|'active'|'cleanup_pending'|'deleted';desktop:string|null;deletedAt:string|null;expiresAt:string};
type Reply={quote?:Quote;session?:Lease|null;rentalEnabled?:boolean;templateStatus?:string;error?:string};
const api='/api/gpu/concert';
const usd=(n:number)=>new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:3}).format(n);
const statusText={renting:'Arrancando',active:'Instancia alquilada; verificando escritorio',cleanup_pending:'Verificando el borrado',deleted:'Instancia eliminada'};

export default function ConcertGpuPanel({auth}:{auth:FirebaseSession|null}) {
  const [quote,setQuote]=useState<Quote|null>(null);
  const [lease,setLease]=useState<Lease|null>(null);
  const [enabled,setEnabled]=useState(false);
  const [templateBlocked,setTemplateBlocked]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [checkingLost,setCheckingLost]=useState(false);
  const request=useCallback(async (query='',init?:RequestInit)=>{
    if(!auth) throw new Error('Inicia sesión en el editor.');
    const response=await fetch(api+query,{...init,cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.accessToken}});
    const data=await response.json() as Reply;
    if(!response.ok) throw new Error(data.error||'No se pudo confirmar la operación.');
    return data;
  },[auth]);
  const update=useCallback(async (id?:string)=>{
    const data=await request(id?'?id='+encodeURIComponent(id):'?current=1');
    setLease(current=>data.session??(current?.status==='deleted'?current:null));
  },[request]);
  useEffect(()=>{
    if(!auth) return;
    void update().catch(e=>setNotice(e.message));
  },[auth,update]);
  useEffect(()=>{
    const id=lease?.id;
    if(!id||lease.status==='deleted')return;
    let active=true;
    let timer:number;
    const poll=async()=>{
      try {
        const data=await request('?id='+encodeURIComponent(id));
        if(!active)return;
        setCheckingLost(false);
        setLease(current=>current?.id===id && current.status!=='deleted' && data.session?.id===id ? data.session : current);
      } catch {
        if(active)setCheckingLost(true);
      } finally {
        if(active)timer=window.setTimeout(()=>void poll(),8000);
      }
    };
    timer=window.setTimeout(()=>void poll(),8000);
    return ()=>{active=false;window.clearTimeout(timer);};
  },[lease?.id,lease?.status,request]);
  async function act(action:()=>Promise<void>) {
    setBusy(true);setNotice('');
    try{await action();}catch(e){setNotice(e instanceof Error?e.message:'No se pudo verificar la operación.');}
    finally{setBusy(false);}
  }
  const refreshQuote=useCallback(async ()=>{
    const q=await request('?quote=1');
    setQuote(q.quote??null);setEnabled(q.rentalEnabled===true);setTemplateBlocked(q.templateStatus==='wrong_launch_mode');
  },[request]);
  const currentId=lease?.id;
  const currentStatus=lease?.status;
  useEffect(()=>{
    if(!auth|| (currentId && currentStatus!=='deleted'))return;
    let mounted=true;
    void request('?quote=1').then(q=>{if(mounted){setQuote(q.quote??null);setEnabled(q.rentalEnabled===true);setTemplateBlocked(q.templateStatus==='wrong_launch_mode');}})
      .catch(e=>{if(mounted)setNotice(e.message);});
    return ()=>{mounted=false;};
  },[auth,currentId,currentStatus,request]);
  function getQuote(){return act(async()=>{setQuote(null);setEnabled(false);await refreshQuote();});}
  function start(){return act(async()=>{
    if(!quote||!enabled||busy)return;
    const id=window.crypto.randomUUID();
    try{
      const q=await request('',{method:'POST',body:JSON.stringify({id,offerId:quote.offerId,hourlyCeilingUsd:quote.hourlyUsd,confirmRental:true})});
      if(q.session){setCheckingLost(false);setLease(q.session);}
    }catch(e){await update().catch(()=>undefined);throw e;}
  });}
  function end(){return act(async()=>{if(!lease||!window.confirm('¿Apagar y destruir la PC GPU? Confirma que ya guardaste cualquier grabación. Esto no termina el LIVE de TikTok.'))return;
    const q=await request('?id='+encodeURIComponent(lease.id),{method:'DELETE'});
    if(q.session)setLease(q.session);});}

  const endPending=lease?.status==='cleanup_pending';
  const confirmedDesktop=!checkingLost&&lease?.status==='active'&&Date.parse(lease.expiresAt)>Date.now()?lease.desktop:null;
  return <section aria-label="PC para el concierto" data-testid="concert-gpu-pc"
      style={{border:'1px solid #444',borderRadius:18,background:'#111',padding:16,marginBottom:14,color:'#fff',lineHeight:1.45}}>
    <h2 style={{fontSize:'1.05rem',margin:'0 0 5px'}}>PC para el concierto</h2>
    <p style={{color:'#aaa',fontSize:'.78rem',margin:'0 0 12px'}}>La nube renderiza el concierto. Tu Windows captura el video y el audio. La GPU solo se alquila al encender; vence a los 45 minutos.</p>
    {!auth?<p style={{color:'#ccc'}}>Inicia sesión en el editor para cotizar.</p>:<>
      {(!lease||lease.status==='deleted')&&<>
        {quote&&<p id="concert-gpu-quote" style={{fontSize:'.85rem'}}>
          <strong>{quote.gpu}</strong> {quote.location&&('· '+quote.location)} · {usd(quote.hourlyUsd)}/h más tráfico.<br/>
          Estimado con margen: {usd(quote.estimatedUsd)}. No es un tope de cobro.
        </p>}
        <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
          <button type="button" onClick={start} disabled={busy||!quote||!enabled}
              aria-describedby={quote?'concert-gpu-quote':undefined}
              style={{minHeight:44,border:0,borderRadius:999,padding:'0 15px',background:enabled&&quote?'#fff':'#444',color:enabled&&quote?'#111':'#ccc',fontWeight:800}}>
            {busy?'Un momento…':'Encender PC GPU'}
          </button>
          <button type="button" onClick={getQuote} disabled={busy} style={{minHeight:44,padding:'0 12px',border:'1px solid #555',borderRadius:999,color:'#eee',background:'#171717'}}>Actualizar oferta</button>
        </div>
        {!enabled&&<p style={{color:'#aaa',fontSize:'.75rem'}}>{templateBlocked?'Alquiler bloqueado: la plantilla no inicia el escritorio nativo.':'Alquiler deshabilitado en esta vista. No se te cobrará al cotizar.'}</p>}
      </>}
      {lease&&<div role="status" style={{marginTop:12}}>
        <strong>{checkingLost&&lease.status==='active'?'Conexión sin verificar':confirmedDesktop?'Escritorio disponible':statusText[lease.status]}</strong>
        {lease.status!=='deleted'&&<>
          <p style={{margin:'5px 0'}}>Vence a las {new Date(lease.expiresAt).toLocaleTimeString('es-EC')}. Cerrar el panel no apaga la máquina.</p>
          {confirmedDesktop&&<p><a target="_blank" rel="noreferrer" href={confirmedDesktop} style={{color:'#9dd6ff'}}>Abrir escritorio</a></p>}
          <button type="button" onClick={end} disabled={busy||endPending}
              style={{minHeight:44,padding:'0 12px',border:'1px solid #a77',borderRadius:999,background:'#241919',color:'#fff'}}>
            {endPending?'Verificando…':'Apagar y destruir'}
          </button>
        </>}
        {lease.deletedAt&&<p>Eliminación confirmada por Vast.</p>}
      </div>}
    </>}
    <ConcertCapture/>
    {auth&&<ConcertGpuHistory auth={auth}/>}
    {notice&&<p role="alert" style={{color:'#ffb6b6'}}>{notice}</p>}
  </section>;
}
