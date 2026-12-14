import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createVastInstance,
  destroyVastInstance,
  getVastAccountSummary,
  getVastInstance,
  searchVastOffers,
  VAST_COLD_VIDEO_MIN_DOWNLOAD_SCORE,
} from '../lib/gpu/vastApi';
import { getGpuProfile } from '../lib/gpu/profiles';

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Vast API adapter', () => {
  it('uses Vast credit as the spendable budget without returning account secrets', async () => {
    process.env.VAST_API_KEY = 'vast-secret';

    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer vast-secret');
      return new Response(JSON.stringify({
        id: 7,
        balance: 0,
        credit: 4.87,
        api_key: 'must-not-escape',
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const account = await getVastAccountSummary();
    expect(account).toEqual({ id: 7, balance: 4.87, credit: 4.87, rawBalance: 0 });
    expect(JSON.stringify(account)).not.toContain('must-not-escape');
  });

  it('fails clearly when the API key cannot expose the account balance', async () => {
    process.env.VAST_API_KEY = 'vast-secret';

    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ id: 7 }), { status: 200 })
    ));

    await expect(getVastAccountSummary()).rejects.toThrow(
      'no permite leer el crédito'
    );
  });

  it('falls back to balance when an older Vast response omits credit', async () => {
    process.env.VAST_API_KEY = 'vast-secret';

    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ id: 8, balance: 3.25 }), { status: 200 })
    ));

    const account = await getVastAccountSummary();
    expect(account).toEqual({ id: 8, balance: 3.25, credit: undefined, rawBalance: 3.25 });
  });

  it('searches all compatible verified on-demand offers without hiding cards by price', async () => {
    process.env.VAST_API_KEY = 'vast-secret';
    let receivedBody: any;

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toContain('/bundles/');
      receivedBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({
        offers: [
          { id: 2, dph_total: 0.28, gpu_name: 'GPU B', gpu_ram: 24000 },
          { id: 1, dph_total: 0.18, gpu_name: 'GPU A', gpu_ram: 24000 },
        ],
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const profile = getGpuProfile('video');
    const offers = await searchVastOffers(profile, 0.96);

    expect(receivedBody.verified).toEqual({ eq: true });
    expect(receivedBody.rentable).toEqual({ eq: true });
    expect(receivedBody.rented).toEqual({ eq: false });
    expect(receivedBody.type).toBe('on-demand');
    expect(receivedBody.gpu_ram).toEqual({ gte: 24000 });
    expect(receivedBody.dph_total).toBeUndefined();
    expect(receivedBody.limit).toBeUndefined();
    expect(receivedBody.reliability).toEqual({ gte: 0.96 });
    expect(offers.map((offer) => offer.id)).toEqual([1, 2]);
  });

  it('filters driver, compute architecture, CPU architecture and capacity for the pinned Wan worker', async () => {
    process.env.VAST_API_KEY = 'vast-secret';
    const valid = { id: 1, num_gpus: 1, dph_total: 0.4, compute_cap: 890, cuda_max_good: 12.4, cpu_arch: 'amd64', gpu_ram: 24000, cpu_ram: 64000, disk_space: 80 };
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.compute_cap).toEqual({ gte: 800, lte: 900 });
      expect(body.cuda_max_good).toEqual({ gte: 12.4 });
      return Response.json({ offers: [
        valid, { ...valid, id: 2, compute_cap: 1200 }, { ...valid, id: 3, cuda_max_good: 12.2 },
        { ...valid, id: 4, cpu_arch: 'aarch64' }, { ...valid, id: 5, gpu_ram: 16000 },
        { ...valid, id: 6, cpu_ram: 32000 }, { ...valid, id: 7, disk_space: 70 },
        { ...valid, id: 8, compute_cap: undefined }, { ...valid, id: 9, dph_total: 0 },
        { ...valid, id: 10, num_gpus: 2 }, { ...valid, id: 11, num_gpus: undefined },
        { ...valid, id: 12, gpu_name: 'CMP 170HX', gpu_ram: 65536 },
      ] });
    }));
    const { getGpuRecipePlan } = await import('../lib/gpu/recipes');
    const profile = getGpuRecipePlan('video', 'wan22-image-to-video')!.profile;
    expect((await searchVastOffers(profile)).map(offer => offer.id)).toEqual([1]);
  });

  it('excludes slow or unreported network speeds only when a cold-start pilot requires it', async () => {
    process.env.VAST_API_KEY = 'test';
    const fetchMock = vi.fn(async (_url, init) => {
      return Response.json({ offers: [
        { id: 1, dph_total: 0.2, inet_down: 211.1 },
        { id: 2, dph_total: 0.21 },
        { id: 3, dph_total: 0.22, inet_down: 499 },
        { id: 4, dph_total: 0.23, inet_down: VAST_COLD_VIDEO_MIN_DOWNLOAD_SCORE },
      ] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const profile = getGpuProfile('video');
    expect((await searchVastOffers(profile)).map(row => row.id)).toEqual([1, 2, 3, 4]);
    const result = await searchVastOffers(profile, 0.95, undefined, undefined, VAST_COLD_VIDEO_MIN_DOWNLOAD_SCORE);
    expect(result.map(row => row.id)).toEqual([4]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).inet_down).toEqual({ gte: 500 });
  });

  it('treats an explicit Vast 404 as absent, but not malformed data or API failures', async () => {
    process.env.VAST_API_KEY = 'vast-secret';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(getVastInstance(42)).resolves.toBeNull();
    await expect(getVastInstance(42)).rejects.toThrow('no devolvió un estado verificable');
    await expect(getVastInstance(42)).rejects.toThrow('503');
  });

  it('queries an exact documented offer ID with limit 1 and rejects any other result', async () => {
    process.env.VAST_API_KEY = 'test';
    const fetchMock = vi.fn(async (_url, init) => {
      const query = JSON.parse(init.body);
      expect(query).toMatchObject({ id: { eq: 77 }, limit: 1, rentable: { eq: true } });
      return Response.json({ offers: [
        { id: 78, dph_total: 0.2, gpu_ram: 24000 },
        { id: 77, dph_total: 0.22, gpu_ram: 24000, rented: true },
      ] });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(searchVastOffers(getGpuProfile('video'), 0.95, 77)).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads Vast runtime status for startup diagnostics', async () => {
    process.env.VAST_API_KEY = 'vast-secret';

    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toContain('/instances/12345/');
      return new Response(JSON.stringify({
        instances: {
          id: 12345,
          actual_status: 'running',
          intended_status: 'running',
          status_msg: '',
        },
      }), { status: 200 });
    }));

    const instance = await getVastInstance(12345);
    expect(instance).toMatchObject({
      actual_status: 'running',
      intended_status: 'running',
    });
  });

  it('creates and destroys an instance through the current Vast endpoints', async () => {
    process.env.VAST_API_KEY = 'vast-secret';
    const calls: Array<{ url: string; method?: string; body?: any }> = [];

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const call = {
        url: String(url),
        method: init?.method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);

      if (call.method === 'PUT') {
        return new Response(JSON.stringify({ new_contract: 12345 }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const created = await createVastInstance({
      offerId: 99,
      image: 'pytorch/pytorch:test',
      diskGb: 10,
      label: 'nayla-test',
      onstart: 'echo ok',
      env: { TEST_ONLY: '1' },
    });
    expect(created.instanceId).toBe(12345);
    expect(calls[0]?.url).toContain('/asks/99/');
    expect(calls[0]?.body.cancel_unavail).toBe(true);
    expect(calls[0]?.body.runtype).toBe('args');
    expect(calls[0]?.body.onstart).toBe('bash');
    expect(calls[0]?.body.args).toEqual(['-lc', 'echo ok']);
    expect(calls[0]?.body.env).toEqual({ TEST_ONLY: '1' });

    await destroyVastInstance(12345);
    expect(calls[1]?.url).toContain('/instances/12345/');
    expect(calls[1]?.method).toBe('DELETE');
  });
});
