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
  try { uid = (await requireFirebaseUser(req)).uid; }
  catch { return res.status(401).json({ state: 'unavailable' }); }
  const session = readOperatorBrowserSession(process.env, uid);
  if (!session || !(await browserSessionReady(session, process.env))) {
    return res.status(200).json({ state: 'unavailable' });
  }
  return res.status(200).json({ state: 'ready', url: session.streamUrl, expiresAt: session.expiresAt });
}
