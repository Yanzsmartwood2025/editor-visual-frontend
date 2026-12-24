import Head from 'next/head';
import { useEffect, useRef, useState } from 'react';
import ConcertGpuPanel from '../components/ConcertGpuPanel';
import { observeFirebaseSession, signInToConcertWithGoogle, signOutFirebase, type FirebaseSession } from '../lib/firebaseClient';

function authMessage(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
  switch (code) {
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este editor y vuelve a pulsar el botón.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'No se completó el inicio de sesión. Puedes volver a intentarlo.';
    case 'auth/unauthorized-domain':
    case 'auth/operation-not-allowed':
      return 'Este dominio del editor aún no está autorizado para iniciar sesión con Google.';
    default:
      return 'No pudimos iniciar sesión en el editor. Inténtalo de nuevo.';
  }
}

export default function ConcertGpu() {
  const [auth,setAuth]=useState<FirebaseSession|null|undefined>(undefined);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  useEffect(()=>{
    let stop:(()=>void)|undefined, cancelled=false;
    void observeFirebaseSession(session=>{if(!cancelled)setAuth(session);}).then(unsubscribe=>{
      if(cancelled) unsubscribe(); else stop=unsubscribe;
    }).catch(()=>{if(!cancelled){setAuth(null);setError('No se pudo cargar la sesión del editor.');}});
    return ()=>{cancelled=true;stop?.();};
  },[]);
  async function changeSession() {
    if (busyRef.current) return;
    busyRef.current=true;
    setBusy(true);
    setError('');
    try {
      if (auth) {
        await signOutFirebase();
        setAuth(null);
      } else {
        setAuth(await signInToConcertWithGoogle());
      }
    } catch (error) {
      setError(auth ? 'No se pudo cerrar la sesión del editor.' : authMessage(error));
    } finally {
      busyRef.current=false;
      setBusy(false);
    }
  }
  return <>
    <Head><title>Ensayo privado con GPU · Nayla</title><meta name="robots" content="noindex,nofollow"/></Head>
    <main style={{maxWidth:570,margin:'0 auto',padding:'32px 20px',fontFamily:'system-ui'}}>
      <h1>Ensayo privado con GPU</h1>
      {auth!==undefined&&<div style={{marginBottom:16}}>
        {auth?.user.email&&<p>Sesión del editor: {auth.user.email}</p>}
        <button type="button" onClick={changeSession} disabled={busy}
          style={{minHeight:44,padding:'0 14px'}}>
          {busy?'Un momento…':auth?'Cerrar sesión en el editor':'Iniciar sesión con Google en el editor'}
        </button>
      </div>}
      {auth===undefined ? <p role="status">Revisando sesión…</p>:<ConcertGpuPanel auth={auth}/>}
      {auth&&<p><a href="https://bodega.ajnliq128.com/" target="_blank" rel="noreferrer">Abrir bodega privada</a> · Solo acceso; no sube grabaciones.</p>}
      {error&&<p role="alert">{error}</p>}
    </main>
  </>;
}

