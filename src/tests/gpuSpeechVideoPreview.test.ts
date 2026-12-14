import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import handler from '../pages/api/generar/gpu-video-preview';

const auth = vi.hoisted(() => vi.fn());
vi.mock('../lib/firebaseAdmin', () => ({ requireFirebaseUser: auth }));

async function invoke(method = 'GET', query: Record<string, unknown> = {}) {
  let code = 0;
  let data: any;
  const headers: Record<string, string> = {};
  const res = {
    setHeader(name: string, value: string) { headers[name] = value; },
    status(status: number) { code = status; return res; },
    json(body: unknown) { data = body; return res; },
  };
  await handler({ method, query } as any, res as any);
  return { code, data, headers };
}

const eligible = {
  id: 9345, gpu_name: 'H100 SXM', gpu_ram: 81920, cpu_ram: 96000,
  disk_space: 120, dph_total: 1.2, cuda_max_good: 12.4, compute_cap: 900,
  cpu_arch: 'amd64', num_gpus: 1, gpu_frac: 1,
};
const fetchStub = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetchStub);
  vi.stubEnv('VAST_API_KEY', 'must-not-be-returned');
  vi.stubEnv('VAST_BOOT_GRACE_MINUTES', '8');
  vi.stubEnv('VAST_COST_SAFETY_MULTIPLIER', '1.25');
  vi.stubEnv('NAYLA_COMPUTE_FIXED_HOURLY_USD', '0.1');
  vi.stubEnv('NAYLA_COMPUTE_PRICE_MULTIPLIER', '2');
  vi.stubEnv('NAYLA_WAN_S2V_ENABLED', 'false');
  vi.stubEnv('NAYLA_WAN_S2V_WORKER_IMAGE', '');
  vi.stubEnv('NAYLA_WAN_S2V_MAX_JOB_USD', '0');
  auth.mockResolvedValue({ uid: 'owner' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('queries only Vast market search with the real S2V hardware and uses the full lease', async () => {
  fetchStub.mockResolvedValue(Response.json({
    offers: [
      { ...eligible, id: 1, dph_total: 0.1, gpu_name: 'GB10', cpu_arch: 'arm64' },
      { ...eligible, id: 2, dph_total: 0.2, num_gpus: 2 },
      { ...eligible, id: 3, dph_total: 0.3, gpu_frac: 0.5 },
      { ...eligible, id: 4, dph_total: 0.4, gpu_ram: 40000 },
      eligible,
      { ...eligible, id: 5, dph_total: 1.4, gpu_name: 'H200 SXM' },
    ],
    balance: 127, secret: 'must-not-be-returned',
  }));
  const reply = await invoke('GET', { limit: '1' });
  expect(reply.code).toBe(200);
  expect(reply.headers['Cache-Control']).toBe('private, no-store');
  expect(fetchStub).toHaveBeenCalledTimes(1);
  const [url, init] = fetchStub.mock.calls[0];
  expect(url).toMatch(/\/bundles\/$/);
  // Vast's on-demand listing search is POST, not a provider allocation API.
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body)).toMatchObject({
    num_gpus: { eq: 1 }, gpu_ram: { gte: 80000 }, cpu_ram: { gte: 96000 },
    disk_space: { gte: 120 }, cuda_max_good: { gte: 12.4 }, cpu_arch: { eq: 'amd64' },
    verified: { eq: true }, rentable: { eq: true }, rented: { eq: false },
  });
  expect(reply.data).toMatchObject({
    mode: 'photo-audio', executable: false, pricingStatus: 'indicative',
    maxRuntimeMinutes: 45, bootGraceMinutes: 8, currency: 'USD',
  });
  expect(reply.data.offers).toEqual([{
    gpuName: 'H100 SXM', gpuRamGb: 81.9, hourlyPrice: 2.5,
    estimatedMaxCost: 2.739,
  }]);
  expect(JSON.stringify(reply.data)).not.toMatch(/9345|selectionId|balance|127|must-not-be-returned|instanceId/);
});

it('rejects unauthorized, mutating and unbounded requests without querying the provider', async () => {
  expect((await invoke('POST')).code).toBe(405);
  auth.mockRejectedValueOnce(new Error('not signed in'));
  expect((await invoke()).code).toBe(401);
  expect((await invoke('GET', { limit: '10' })).code).toBe(400);
  expect((await invoke('GET', { limit: ['2', '3'] })).code).toBe(400);
  expect(fetchStub).not.toHaveBeenCalled();
});

it('returns no cards for a successful empty search and hides sensitive provider failures', async () => {
  fetchStub.mockResolvedValueOnce(Response.json({ offers: [] }));
  const empty = await invoke();
  expect(empty.code).toBe(200);
  expect(empty.data.offers).toEqual([]);
  fetchStub.mockResolvedValueOnce(Response.json({ message: 'must-not-be-returned' }, { status: 503 }));
  const failure = await invoke();
  expect(failure.code).toBe(503);
  expect(failure.data).toMatchObject({ pricingStatus: 'unavailable', executable: false });
  expect(JSON.stringify(failure.data)).not.toContain('must-not-be-returned');
});
