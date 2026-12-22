export const desktopOrigin = 'https://escritorio.ajnliq128.com';
const leasePattern = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const leaseIdPattern = new RegExp('^' + leasePattern + '$');
const readyPath = new RegExp('^/desktop/' + leasePattern + '/$');
const maxLeaseMs = 45 * 60 * 1000;

export function validateGameBrowserUrl(input: unknown) {
  if (typeof input !== 'string' || input.length > 180) return null;
  try {
    const url = new URL(input);
    if (url.origin !== desktopOrigin || !readyPath.test(url.pathname) || url.username || url.password ||
        url.hash || url.search || url.href !== input) return null;
    return url;
  } catch { return null; }
}

export type BrowserSession = { leaseId: string; instanceId: string; expiresAt: number; streamUrl: string };

export function readOperatorBrowserSession(env: Record<string, string | undefined>, uid: string, now = Date.now()): BrowserSession | null {
  const privateDeployment = (env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF === 'codex/nayla-play-private-trial') ||
    (env.NODE_ENV === 'development' && env.NAYLA_BROWSER_LOCAL_TEST === '1');
  if (!privateDeployment || env.NAYLA_BROWSER_PILOT !== '1' || !uid || uid !== env.NAYLA_BROWSER_OWNER_UID) return null;
  const leaseId = env.NAYLA_BROWSER_LEASE_ID || '';
  const instanceId = env.NAYLA_BROWSER_INSTANCE_ID || '';
  const expiresAt = Date.parse(env.NAYLA_BROWSER_EXPIRES_AT || '');
  if (!leaseIdPattern.test(leaseId) || !/^[1-9][0-9]{0,13}$/.test(instanceId) ||
      !Number.isFinite(expiresAt) || expiresAt <= now || expiresAt - now > maxLeaseMs) return null;
  return { leaseId, instanceId, expiresAt, streamUrl: desktopOrigin + '/desktop/' + leaseId + '/' };
}

export async function browserSessionReady(session: BrowserSession, env: Record<string, string | undefined>,
  check: typeof fetch = fetch, now = Date.now) {
  const authId = env.NAYLA_BROWSER_CF_ACCESS_CLIENT_ID;
  const authSecret = env.NAYLA_BROWSER_CF_ACCESS_CLIENT_SECRET;
  const url = validateGameBrowserUrl(session.streamUrl);
  if (!authId || !authSecret || !url || session.expiresAt <= now() ||
      url.pathname !== '/desktop/' + session.leaseId + '/') return false;
  try {
    const response = await check(new URL('/games-readiness/' + session.leaseId, url.origin), {
      method: 'HEAD', redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(4000),
      headers: { 'CF-Access-Client-Id': authId, 'CF-Access-Client-Secret': authSecret },
    });
    return response.status === 204 && session.expiresAt > now() &&
      response.headers.get('X-AJN-Lease-Id') === session.leaseId &&
      response.headers.get('X-AJN-Instance-Id') === session.instanceId &&
      response.headers.get('X-AJN-Lease-Expires-Ms') === String(session.expiresAt);
  } catch { return false; }
}
