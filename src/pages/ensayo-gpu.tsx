import Head from 'next/head';
import { useCallback, useEffect, useState } from 'react';
import { observeFirebaseSession, type FirebaseSession } from '../lib/firebaseClient';

type Quote={offerId:number;gpu:string;location:string;hourlyUsd:number;estimatedUsd:number};
type Lease={id:string;status:'renting'|'active'|'cleanup_pending'|'deleted';desktop:string|null;deletedAt:string|null;expiresAt:string};
type Reply={quote?:Quote;session?:Lease|null;rentalEnabled?:boolean;error?:string};
const api='/api/gpu/concert';
const usd=(n:number)=>new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:3}).format(n);
const statusText={renting:'Arrancando',active:'Escritorio alquilado',cleanup_pending:'Verificando el borrado',deleted:'Instancia eliminada'};

export default function ConcertGpu() {
  const [auth,setAuth]=useState<FirebaseSession|null|undefined>(undefined);
  const [quote,setQuote]=useState<Quote|null>(null);
  const [lease,setLease]=useState<Lease|null>(null);
  const [enabled,setEnabled]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    let stop:(()=>void)|undefined, cancelled=false;
    void observeFirebaseSession(session=>{if(!cancelled)setAuth(session);}).then(unsubscribe=>{
      if(cancelled) unsubscribe(); else stop=unsubscribe;
    }).catch(()=>{if(!cancelled){setAuth(null);setNotice('No se pudo cargar la sesión del editor.');}});
    return ()=>{cancelled=true;stop?.();};
  },[]);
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
    const timer=window.setInterval(()=>void update(id).catch(()=>setNotice('Verificación pendiente. No inicies otro alquiler.')),8000);
    return ()=>window.clearInterval(timer);
  },[lease?.id,lease?.status,update]);
  async function act(action:()=>Promise<void>) {
    setBusy(true);setNotice('');
    try{await action();}catch(e){setNotice(e instanceof Error?e.message:'No se pudo verificar la operación.');}
    finally{setBusy(false);}
  }
  function getQuote(){return act(async()=>{setConfirmed(false);setQuote(null);setEnabled(false);
    const q=await request('?quote=1');setQuote(q.quote??null);setEnabled(q.rentalEnabled===true);});}
  function start(){return act(async()=>{
    if(!quote||!confirmed||!enabled)return;
    setConfirmed(false);
    const id=window.crypto.randomUUID();
    try{
      const q=await request('',{method:'POST',body:JSON.stringify({id,offerId:quote.offerId,hourlyCeilingUsd:quote.hourlyUsd,confirmRental:true})});
      if(q.session)setLease(q.session);
    }catch(e){await update().catch(()=>undefined);throw e;}
  });}
  function end(){return act(async()=>{if(!lease)return;
    const q=await request('?id='+encodeURIComponent(lease.id),{method:'DELETE'});
    if(q.session)setLease(q.session);});}

  return <>
    <Head><title>Ensayo privado con GPU · Nayla</title><meta name="robots" content="noindex,nofollow"/></Head>
    <main style={{maxWidth:570,margin:'0 auto',padding:'32px 20px',fontFamily:'system-ui',lineHeight:1.55}}>
      <h1>Ensayo privado con GPU</h1>
      <p>El escenario y OBS corren en la nube. No inicia ningún vivo. El escritorio se elimina al cerrar o al cumplirse 45 minutos.</p>
      {auth===undefined?<p role="status">Revisando sesión…</p>:!auth?<p><a href="/">Entra al editor</a> con tu cuenta y regresa aquí.</p>:<>
        {(!lease||lease.status==='deleted')&&<section>
          <button type="button" disabled={busy} onClick={getQuote}>Buscar GPU disponible</button>
          {quote&&<div>
            <h2>{quote.gpu}</h2>
            <p>{quote.location||'Ubicación no reportada'} · {usd(quote.hourlyUsd)}/h más tráfico.<br/>Estimado con margen: {usd(quote.estimatedUsd)}. No es un tope de facturación.</p>
            {enabled ? <>
              <label><input type="checkbox" checked={confirmed} onChange={ev=>setConfirmed(ev.target.checked)}/> Confirmo el alquiler temporal de esta oferta.</label><br/>
              <button type="button" disabled={busy||!confirmed} onClick={start}>Iniciar ensayo privado</button>
            </>:<p>Vista de prueba: el alquiler no está habilitado.</p>}
          </div>}
        </section>}
        {lease&&<section>
          <h2>{statusText[lease.status]}</h2>
          {lease.status!=='deleted'&&<p>Vence: {new Date(lease.expiresAt).toLocaleTimeString('es-EC')}</p>}
          {lease.desktop&&<p><a target="_blank" rel="noreferrer" href={lease.desktop}>Abrir el escritorio en Vast</a></p>}
          {lease.status!=='deleted'&&<button type="button" disabled={busy} onClick={end}>Terminar y destruir instancia</button>}
          {lease.deletedAt&&<p>Eliminación confirmada en Vast.</p>}
        </section>}
      </>}
      {notice&&<p role="alert">{notice}</p>}
    </main>
  </>;
}
