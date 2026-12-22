import type { NextApiRequest, NextApiResponse } from 'next';
import { requireFirebaseUser } from '../../../lib/firebaseAdmin';
import { isPrivateGamesPreview, requireGamesPreviewIdentity } from '../../../lib/play/previewIdentity';
import { testOracleWhileClosed } from '../../../lib/play/oracleProof';
import { desktopOrigin, browserSessionReady, readOperatorBrowserSession } from '../../../lib/play/browserSession';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ state: 'unavailable' });
  }
  let uid: string;
  let verifiedEmail: string | undefined;
  try {
    if (isPrivateGamesPreview()) {
      const identity = await requireGamesPreviewIdentity(req);
      uid = identity.uid;
      verifiedEmail = identity.email;
    } else if (process.env.NODE_ENV === 'development' && process.env.NAYLA_BROWSER_LOCAL_TEST === '1') {
      uid = (await requireFirebaseUser(req)).uid;
    } else return res.status(404).json({ state: 'unavailable' });
  }
  catch { return res.status(401).json({ state: 'unavailable' }); }
  const session = readOperatorBrowserSession(process.env, uid);
  if (!session) {
    const proof = isPrivateGamesPreview() ? await testOracleWhileClosed(
      process.env.NAYLA_ORACLE_CLOSED_PROOF, verifiedEmail, desktopOrigin,
    ) : 'not_enabled';
    return res.status(200).json({ state: 'unavailable', ...(proof !== 'not_enabled' ? { oracleCheck: proof } : {}) });
  }
  if (!(await browserSessionReady(session, process.env))) {
    return res.status(200).json({ state: 'unavailable' });
  }
  return res.status(200).json({ state: 'ready', url: session.streamUrl, expiresAt: session.expiresAt });
}
