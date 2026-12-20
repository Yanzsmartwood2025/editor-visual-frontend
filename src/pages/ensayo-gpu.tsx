import Head from 'next/head';
import { useEffect, useState } from 'react';
import ConcertGpuPanel from '../components/ConcertGpuPanel';
import { observeFirebaseSession, type FirebaseSession } from '../lib/firebaseClient';

export default function ConcertGpu() {
  const [auth,setAuth]=useState<FirebaseSession|null|undefined>(undefined);
  const [error,setError]=useState('');
  useEffect(()=>{
    let stop:(()=>void)|undefined, cancelled=false;
    void observeFirebaseSession(session=>{if(!cancelled)setAuth(session);}).then(unsubscribe=>{
      if(cancelled) unsubscribe(); else stop=unsubscribe;
    }).catch(()=>{if(!cancelled){setAuth(null);setError('No se pudo cargar la sesión del editor.');}});
    return ()=>{cancelled=true;stop?.();};
  },[]);
  return <>
    <Head><title>Ensayo privado con GPU · Nayla</title><meta name="robots" content="noindex,nofollow"/></Head>
    <main style={{maxWidth:570,margin:'0 auto',padding:'32px 20px',fontFamily:'system-ui'}}>
      <h1>Ensayo privado con GPU</h1>
      {auth===undefined ? <p role="status">Revisando sesión…</p>:<ConcertGpuPanel auth={auth}/>}
      {!auth&&<p><a href="/">Volver al editor</a></p>}
      {error&&<p role="alert">{error}</p>}
    </main>
  </>;
}
