import type { GetServerSideProps } from 'next';
import { useEffect, useState } from 'react';
import NaylaPlay from '../components/NaylaPlay';
import { checkGoogleRedirectResult, getFirebaseSession, signInWithGoogle, type FirebaseSession } from '../lib/firebaseClient';

export const getServerSideProps: GetServerSideProps = async () => {
  if (process.env.VERCEL_ENV !== 'preview' ||
      process.env.VERCEL_GIT_COMMIT_REF !== 'codex/nayla-play-private-trial') return { notFound: true };
  const authConfigured = Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      process.env.NEXT_PUBLIC_FIREBASE_API_KEY && process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN);
  return { props: { authConfigured } };
};

export default function GamesPreview({ authConfigured }: { authConfigured: boolean }) {
  const [session, setSession] = useState<FirebaseSession | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    if (authConfigured) {
      void (async () => {
        try {
          const found = (await checkGoogleRedirectResult()) || (await getFirebaseSession());
          if (active && found) { setSession(found); setOpen(true); }
        } catch {
          if (active) setNotice('No se pudo recuperar la sesión de Google.');
        }
      })();
    }
    return () => { active = false; };
  }, [authConfigured]);

  async function signIn() {
    setBusy(true);
    setNotice('');
    try {
      const found = await signInWithGoogle();
      if (found) { setSession(found); setOpen(true); }
    } catch { setNotice('Google no pudo abrir una sesión para esta vista previa.'); }
    finally { setBusy(false); }
  }
  if (open) return <NaylaPlay session={session} onClose={() => setOpen(false)} />;
  return <main style={{ margin: '10vh auto', maxWidth: 560, padding: 24, color: '#fff' }}>
    <h1>Nayla Play · Prueba privada</h1>
    <p>Esta vista no inicia ni alquila ninguna máquina automáticamente.</p>
    {!authConfigured && <p role="status">El inicio de sesión de esta vista todavía no está configurado.</p>}
    <button type="button" style={{ padding: 12 }} onClick={() => session ? setOpen(true) : void signIn()}
      disabled={!authConfigured || busy}>{busy ? 'Conectando…' : session ? 'Abrir Juegos' : 'Entrar con Google'}</button>
    <p role="status" aria-live="polite">{notice}</p>
  </main>;
}
