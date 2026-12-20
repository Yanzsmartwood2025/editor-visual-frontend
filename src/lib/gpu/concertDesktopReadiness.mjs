const providerSuffixes = ['vast.ai','trycloudflare.com','localhost','local','internal','test','invalid','example'];

function managedOrigin(value) {
  try {
    const url = new URL(value);
    const parts = url.hostname.split('.');
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        url.pathname !== '/' || url.search || url.hash || !url.hostname.match(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/) ||
        !parts.at(-1).match(/^[a-z]{2,}$/) ||
        providerSuffixes.some(x => url.hostname === x || url.hostname.endsWith('.'+x))) return null;
    return url.origin;
  } catch { return null; }
}

export function desktopConfig(env) {
  if (env.NAYLA_CONCERT_PRIVATE_DESKTOP_ENABLED !== 'true') return null;
  const origin = managedOrigin(env.NAYLA_CONCERT_PRIVATE_DESKTOP_ORIGIN);
  const clientId = env.NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_ID?.trim();
  const clientSecret = env.NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_SECRET?.trim();
  return origin && clientId && clientSecret ? {origin, clientId, clientSecret} : null;
}

export function processChecks(env) {
  return {
    rentalEnabled: env.NAYLA_CONCERT_GPU_ENABLED === 'true',
    productionBlocked: env.VERCEL_ENV === 'production',
    templateConfigured: /^[0-9a-f]{32}$/i.test(env.VAST_CONCERT_DESKTOP_TEMPLATE_HASH ?? ''),
    vastConfigured: Boolean(env.VAST_API_KEY?.trim()),
    storageConfigured: Boolean(env.NEXT_PUBLIC_SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    watchdogSecretConfigured: (env.NAYLA_CONCERT_WATCHDOG_SECRET?.length ?? 0) >= 32,
    privateDesktopConfigured: Boolean(desktopConfig(env)),
  };
}

async function probe(config, health, send) {
  try {
    const result = await send(health, {method:'HEAD', redirect:'error', cache:'no-store',
      signal:AbortSignal.timeout(3000), headers:{'CF-Access-Client-Id':config.clientId,
        'CF-Access-Client-Secret':config.clientSecret}});
    return result.status === 204 && !result.redirected && result.url === health.href ? result.headers : null;
  } catch { return null; }
}

export async function privateGatewayReady(env, send = fetch) {
  const config = desktopConfig(env);
  if (!config) return false;
  const health = new URL('/desktop/healthz', config.origin);
  return (await probe(config, health, send))?.get('x-ajn-desktop-gateway') === 'ready';
}

export async function readyDesktop(row, env, send = fetch, now = Date.now) {
  const config = desktopConfig(env);
  if (!config || row.status !== 'active' || row.deleted_at || !(Date.parse(row.expires_at) > now()) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id) ||
      !Number.isSafeInteger(row.instance_id) || row.instance_id < 1) return null;
  const desktop = new URL('/desktop/'+row.id+'/', config.origin);
  const health = new URL('healthz', desktop);
  // Ignore all provider/agent supplied URLs. Only announce the constructed path
  // when the private gateway confirms this exact lease and its provisioned desktop.
  const headers = await probe(config, health, send);
  return headers?.get('x-ajn-lease-id') === row.id &&
    headers.get('x-ajn-instance-id') === String(row.instance_id) &&
    Date.parse(row.expires_at) > now() ? desktop.href : null;
}
