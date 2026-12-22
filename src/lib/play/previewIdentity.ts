import type { NextApiRequest } from 'next';

export const isPrivateGamesPreview = (env: NodeJS.ProcessEnv = process.env) =>
  env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF === 'codex/nayla-play-private-trial';

export async function requireGamesPreviewIdentity(req: NextApiRequest) {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  const token = req.headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!isPrivateGamesPreview() || process.env.FIREBASE_AUTH_EMULATOR_HOST || !projectId || !token) {
    throw new Error('Private preview identity unavailable');
  }
  const [{ getApps, initializeApp }, { getAuth }] = await Promise.all([
    import('firebase-admin/app'), import('firebase-admin/auth'),
  ]);
  const name = 'games-preview-verifier';
  const app = getApps().find(item => item.name === name) ?? initializeApp({ projectId }, name);
  const identity = await getAuth(app).verifyIdToken(token);
  if (identity.email_verified !== true) throw new Error('Preview email not verified');
  return { uid: identity.uid, email: identity.email };
}

export async function requireGamesPreviewUid(req: NextApiRequest) {
  return (await requireGamesPreviewIdentity(req)).uid;
}
