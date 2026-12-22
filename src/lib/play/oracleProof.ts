import { validateGameBrowserUrl } from './browserSession';

const fakeLeaseId = 'aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee';
const maxProofMs = 30 * 60 * 1000;
const valuePattern = /^[a-zA-Z0-9_.-]{10,160}$/;

export async function testOracleWhileClosed(
  raw: string | undefined,
  verifiedEmail: string | undefined,
  origin: string,
  check: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<'not_enabled' | 'failed' | 'reached_closed'> {
  if (!raw || raw.length > 900 || !verifiedEmail) return 'not_enabled';
  let conf;
  try { conf = JSON.parse(raw); } catch { return 'not_enabled'; }
  if (!conf || typeof conf !== 'object' || conf.operator !== verifiedEmail ||
      typeof conf.id !== 'string' || typeof conf.secret !== 'string' ||
      !valuePattern.test(conf.id) || !valuePattern.test(conf.secret) ||
      !Number.isFinite(conf.expires) || conf.expires <= now() || conf.expires - now() > maxProofMs) {
    return 'not_enabled';
  }
  const stream = validateGameBrowserUrl(origin + '/desktop/' + fakeLeaseId + '/');
  if (!stream) return 'not_enabled';
  const path = new URL('/games-readiness/' + fakeLeaseId, stream.origin);
  const request = (method: 'GET' | 'HEAD') => check(path, {
    method, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(3500),
    headers: {'CF-Access-Client-Id': conf.id, 'CF-Access-Client-Secret': conf.secret},
  });
  try {
    const [get, head] = await Promise.all([request('GET'), request('HEAD')]);
    if (get.body) await get.body.cancel().catch(() => {});
    // The Oracle readiness listener sends this exact method rejection. HEAD 503
    // confirms our synthetic lease is closed; no stream or GPU is requested.
    return get.status === 405 && get.headers.get('allow')?.trim().toUpperCase() === 'HEAD' &&
      head.status === 503 && conf.expires > now() ? 'reached_closed' : 'failed';
  } catch { return 'failed'; }
}
