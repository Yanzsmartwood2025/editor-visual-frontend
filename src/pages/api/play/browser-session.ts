import type { NextApiRequest, NextApiResponse } from 'next';
import { requireFirebaseUser } from '../../../lib/firebaseAdmin';
import { browserSessionReady, readOperatorBrowserSession } from '../../../lib/play/browserSession';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ state: 'unavailable' });
  }
  let uid: string;
  try {
    // Verify signed identity on Preview without copying service-account keys.
    if (process.env.VERCEL_ENV === 'preview' && !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
      const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
      const token = req.headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
      if (!projectId || !token) return res.status(401).json({ state: 'unavailable' });
      const [{ getApps, initializeApp }, { getAuth }] = await Promise.all([
        import('firebase-admin/app'), import('firebase-admin/auth'),
      ]);
      const name = 'games-preview-verifier';
      const app = getApps().find(item => item.name === name) ?? initializeApp({ projectId }, name);
      const identity = await getAuth(app).verifyIdToken(token);
      if (identity.email_verified !== true) return res.status(403).json({ state: 'unavailable' });
      uid = identity.uid;
    } else if (process.env.NODE_ENV === 'development' && process.env.NAYLA_BROWSER_LOCAL_TEST === '1') {
      uid = (await requireFirebaseUser(req)).uid;
    } else return res.status(404).json({ state: 'unavailable' });
  }
  catch { return res.status(401).json({ state: 'unavailable' }); }
  const session = readOperatorBrowserSession(process.env, uid);
  if (!session || !(await browserSessionReady(session, process.env))) {
    return res.status(200).json({ state: 'unavailable' });
  }
  return res.status(200).json({ state: 'ready', url: session.streamUrl, expiresAt: session.expiresAt });
}
