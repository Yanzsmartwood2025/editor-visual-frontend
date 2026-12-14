import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveGpuExecutionPlan } from '../lib/gpu/planner';
import { getGpuBudgetPolicy } from '../lib/gpu/profiles';
import { preflightVastVideoQuote } from '../lib/gpu/vastVideoPreflight';
import { createVastVideoQuote, vastVideoQuoteScope } from '../lib/gpu/vastVideoQuote';

const input = { workload: 'video' as const, recipe: 'wan22-image-to-video', prompt: 'Fixed full body frame',
  inputUrls: ['https://r2.example/still.png'], options: { duration: 3 } };
const owner = { userId: 'owner', projectId: 'project', threadId: 'thread' };
const offer = {
  id: 12345, ask_contract_id: 12345, machine_id: 333334, gpu_name: 'RTX 3090', num_gpus: 1, gpu_ram: 24000,
  dph_total: 0.221, cpu_ram: 64000, disk_space: 80, cpu_arch: 'amd64', compute_cap: 860, cuda_max_good: 12.4,
  reliability: 0.97, rentable: true, verified: true, hostname: 'do-not-return.example',
};
const fetchStub = vi.fn();
const ticket = () => createVastVideoQuote(offer,
  vastVideoQuoteScope(input, owner, resolveGpuExecutionPlan(input).profile, getGpuBudgetPolicy()));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetchStub);
  vi.stubEnv('NAYLA_COMPUTE_SELECTION_SECRET', 'signing-key');
  vi.stubEnv('VAST_API_KEY', 'do-not-return-api-key');
  vi.stubEnv('NAYLA_COMPUTE_PRICE_MULTIPLIER', '1');
  vi.stubEnv('NAYLA_COMPUTE_FIXED_HOURLY_USD', '0');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('accepts exact single-object response without any account reads or mutations', async () => {
  fetchStub.mockResolvedValueOnce(Response.json({ offers: offer }));
  const result = await preflightVastVideoQuote(input, owner, ticket());
  expect(result).toMatchObject({ canRent: true, code: 'ready', direct: { rows: 1, sameOfferId: 1, sameHardware: 1 } });
  expect(fetchStub).toHaveBeenCalledTimes(1);
  expect(fetchStub.mock.calls[0][0]).toMatch(/\/bundles\/$/);
  expect(fetchStub.mock.calls[0][1].method).toBe('POST');
  expect(JSON.stringify(result)).not.toMatch(/12345|333334|do-not-return|RTX/);
});

it('distinguishes observed raw reissue and alias from disappearance without authorizing either', async () => {
  fetchStub.mockResolvedValueOnce(Response.json({ offers: [] })).mockResolvedValueOnce(Response.json({
    offers: [{ ...offer, id: 90001, ask_contract_id: 12345 }],
  }));
  await expect(preflightVastVideoQuote(input, owner, ticket())).resolves.toMatchObject({
    canRent: false, code: 'alternate_ask_id',
    direct: { rows: 0, sameOfferId: 0 },
    market: { rows: 1, sameOfferId: 0, askAliasOnly: 1, sameHardwareDifferentId: 1 },
  });
  fetchStub.mockResolvedValueOnce(Response.json({ offers: [] })).mockResolvedValueOnce(Response.json({
    offers: [{ ...offer, id: 90002, ask_contract_id: 90002 }],
  }));
  await expect(preflightVastVideoQuote(input, owner, ticket())).resolves.toMatchObject({ canRent: false, code: 'reissued_offer' });
});

it('distinguishes a higher price from incompatible rows filtered before rental', async () => {
  fetchStub.mockResolvedValueOnce(Response.json({ offers: [{ ...offer, dph_total: 0.225 }] }));
  await expect(preflightVastVideoQuote(input, owner, ticket())).resolves.toMatchObject({
    canRent: false, code: 'price_increased', priceState: 'higher', hourlyPriceDelta: 0.004,
    direct: { rows: 1, eligibleRows: 1, sameOfferId: 1, sameHardware: 1 },
  });
  fetchStub.mockResolvedValueOnce(Response.json({ offers: [{ ...offer, cpu_ram: 100 }] }))
    .mockResolvedValueOnce(Response.json({ offers: [] }));
  await expect(preflightVastVideoQuote(input, owner, ticket())).resolves.toMatchObject({
    canRent: false, code: 'incompatible', direct: { rows: 1, eligibleRows: 0, sameOfferId: 1 },
  });
});

it('fails closed for wrong owner, or vendor request errors with sensitive response bodies', async () => {
  await expect(preflightVastVideoQuote(input, { ...owner, userId: 'other' }, ticket())).resolves.toMatchObject({
    canRent: false, code: 'quote_invalid',
  });
  expect(fetchStub).not.toHaveBeenCalled();
  fetchStub.mockResolvedValueOnce(Response.json({ msg: 'do-not-return.example' }, { status: 429 }));
  const result = await preflightVastVideoQuote(input, owner, ticket());
  expect(result).toMatchObject({ canRent: false, code: 'provider_unavailable' });
  expect(JSON.stringify(result)).not.toContain('do-not-return');
});
