import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveGpuExecutionPlan } from '../lib/gpu/planner';
import { getGpuBudgetPolicy } from '../lib/gpu/profiles';
import { startBudgetPilotGpuVideo, startComputeGpuJob } from '../lib/gpu/orchestrator';
import { createVastVideoQuote, openVastVideoQuote, vastVideoQuoteScope, VAST_VIDEO_QUOTE_TTL_MS } from '../lib/gpu/vastVideoQuote';

const mocks = vi.hoisted(() => ({
  row: null as any, active: vi.fn(), usedPilot: vi.fn(), search: vi.fn(), account: vi.fn(), create: vi.fn(), inspect: vi.fn(), destroy: vi.fn(),
  broadCatalog: vi.fn(), insert: vi.fn(), lookup: vi.fn(), update: vi.fn(), updateIf: vi.fn(),
}));
vi.mock('../lib/gpu/computeCatalog', () => ({ getComputeCatalog: mocks.broadCatalog }));
vi.mock('../lib/gpu/vastApi', async (original) => ({
  ...await original<any>(), searchVastOffers: mocks.search,
  getVastAccountSummary: mocks.account, createVastInstance: mocks.create,
  getVastInstance: mocks.inspect, destroyVastInstance: mocks.destroy,
}));
vi.mock('../lib/gpu/jobStore', async (original) => ({
  ...await original<any>(), countActiveGpuJobs: mocks.active, usedBudgetPilotEstimateUsd: mocks.usedPilot, listExpiredGpuJobs: async () => [],
  getGpuJob: async () => mocks.row, getGpuJobForUser: mocks.lookup, insertGpuJob: mocks.insert, updateGpuJob: mocks.update,
  updateGpuJobIfStatus: mocks.updateIf,
}));
vi.mock('../lib/r2', () => ({
  createR2StorageUrl: () => 'https://example.com/result.mp4',
  createR2PresignedGetUrl: () => ({ url: 'https://example.com/result.mp4' }),
}));
const input = { workload: 'video' as const, recipe: 'wan22-image-to-video', prompt: 'Fixed full body frame',
  inputUrls: ['https://r2.example/still.png'], options: { duration: 3 } };
const owner = { userId: 'owner', projectId: 'project', threadId: 'thread' };
const offer = { id: 12345, machine_id: 33, gpu_name: 'RTX 3090', num_gpus: 1, gpu_ram: 24000, dph_total: 0.221, cpu_ram: 64000, disk_space: 80, cpu_arch: 'amd64', compute_cap: 860, cuda_max_good: 12.4 };
function quoteScope(context = owner) {
  const { profile } = resolveGpuExecutionPlan(input);
  return vastVideoQuoteScope(input, context, profile, getGpuBudgetPolicy());
}
const ticketFor = () => createVastVideoQuote(offer, quoteScope());
function start(ticket: string) {
  return startComputeGpuJob({ ...owner, input: { ...input, computeSelectionId: ticket }, appBaseUrl: 'https://editor.example' });
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NAYLA_COMPUTE_SELECTION_SECRET', 'test-key');
  mocks.row = null;
  mocks.active.mockResolvedValue(0);
  mocks.usedPilot.mockResolvedValue(0);
  mocks.search.mockResolvedValue([offer]);
  mocks.account.mockResolvedValue({ balance: 5 });
  mocks.create.mockResolvedValue({ instanceId: 77 });
  mocks.inspect.mockResolvedValue({ dph_total: offer.dph_total });
  mocks.lookup.mockImplementation(async (id, ownerId) =>
    mocks.row?.id === id && mocks.row?.user_id === ownerId ? mocks.row : null);
  mocks.insert.mockImplementation(async (row) => {
    if (mocks.row?.id === row.id) throw { code: '23505' };
    mocks.row = row;
    return row;
  });
  mocks.update.mockImplementation(async (_id, values) => mocks.row = { ...mocks.row, ...values });
  mocks.updateIf.mockImplementation(async (_id, _status, values) => mocks.row = { ...mocks.row, ...values });
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

it('authenticates a compact opaque ticket, binds it to owner/policy, and rejects expiry', () => {
  const now = Date.now();
  const ticket = createVastVideoQuote(offer, quoteScope(), now);
  expect(ticket.length).toBeLessThan(128);
  expect(ticket).not.toContain(String(offer.id));
  const decoded = openVastVideoQuote(ticket, quoteScope(), now);
  expect(decoded).toMatchObject({ offerId: offer.id, maxHourly: 0.221 });
  expect(() => openVastVideoQuote(ticket, quoteScope({ ...owner, userId: 'someone else' }), now)).toThrow();
  expect(() => openVastVideoQuote(ticket, quoteScope(), now + VAST_VIDEO_QUOTE_TTL_MS)).toThrow();
  expect(() => openVastVideoQuote(ticket.slice(0, 14) + (ticket[14] === 'A' ? 'B' : 'A') + ticket.slice(15), quoteScope(), now)).toThrow();
});

it('prices and reserves exactly the approved offer, even if it is missing from the broad catalog', async () => {
  const ticket = ticketFor();
  mocks.search.mockResolvedValue([{ ...offer, dph_total: 0.219 }]);
  mocks.inspect.mockResolvedValue({ dph_total: 0.219 });
  expect((await start(ticket)).status).toBe('booting');
  expect(mocks.search).toHaveBeenCalledWith(expect.objectContaining({ minGpuRamGb: 24 }), expect.any(Number), offer.id, expect.any(Function));
  expect(mocks.broadCatalog).not.toHaveBeenCalled();
  expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ offer_id: offer.id, hourly_price: 0.219 }));
  expect(mocks.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ offerId: offer.id }));
});

it('rechecks a live exact match in the standard search when Vast omits the targeted result', async () => {
  mocks.search.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...offer, id: 999 }, offer]);
  expect((await start(ticketFor())).status).toBe('booting');
  expect(mocks.search.mock.calls.map((call) => call[2])).toEqual([offer.id, undefined]);
  expect(mocks.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ offerId: offer.id }));
});

it('does not accept a different machine or higher rate from the standard search', async () => {
  mocks.search.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...offer, id: 999 }, { ...offer, dph_total: 0.23 }]);
  await expect(start(ticketFor())).rejects.toThrow('[price_increased]');
  expect(mocks.create).not.toHaveBeenCalled();
});

it.each([
  ['replacement', { ...offer, id: 54321, dph_total: 0.2 }, 'reissued_offer'],
  ['price increase', { ...offer, dph_total: 0.222 }, 'price_increased'],
  ['machine changed', { ...offer, machine_id: 100 }, 'hardware_mismatch'],
  ['GPU changed', { ...offer, gpu_name: 'RTX 4090' }, 'hardware_mismatch'],
])('fails closed if the provider returns %s', async (_case, offerResult, reason) => {
  mocks.search.mockResolvedValue([offerResult]);
  await expect(start(ticketFor())).rejects.toThrow('[' + reason + ']');
  expect(mocks.broadCatalog).not.toHaveBeenCalled();
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});

it('rejects stale quotes, invalid credit, and insufficient reserve before provider allocation', async () => {
  await expect(start(createVastVideoQuote(offer, quoteScope(), Date.now() - VAST_VIDEO_QUOTE_TTL_MS))).rejects.toThrow('cotización GPU');
  expect(mocks.search).not.toHaveBeenCalled();
  mocks.account.mockResolvedValueOnce({ balance: Number.NaN }).mockResolvedValueOnce({ balance: 0 });
  await expect(start(ticketFor())).rejects.toThrow('verificar el saldo');
  await expect(start(ticketFor())).rejects.toThrow('Saldo protegido');
  expect(mocks.create).not.toHaveBeenCalled();
});

it('simultaneous replay uses the same existing database key and allocates only once', async () => {
  const ticket = ticketFor();
  await Promise.all([start(ticket), start(ticket)]);
  expect(mocks.create).toHaveBeenCalledTimes(1);
  expect(mocks.insert.mock.calls[0][0].id).toBe(mocks.insert.mock.calls[1][0].id);
  await start(ticket);
  expect(mocks.create).toHaveBeenCalledTimes(1);
});

it('does not retry rejected provider creation, even when the same ticket is submitted later', async () => {
  const ticket = ticketFor();
  mocks.create.mockRejectedValueOnce(new Error('provider unavailable'));
  await expect(start(ticket)).rejects.toThrow('provider unavailable');
  expect(mocks.row.status).toBe('failed');
  await start(ticket);
  expect(mocks.search).toHaveBeenCalledTimes(1);
  expect(mocks.create).toHaveBeenCalledTimes(1);
});

it('does not release the worker when Vast reports a higher price after allocation', async () => {
  const ticket = ticketFor();
  mocks.inspect.mockResolvedValueOnce({ dph_total: 0.229 }).mockResolvedValueOnce(null);
  await expect(start(ticket)).rejects.toThrow('No se confirmó el precio aprobado');
  expect(mocks.destroy).toHaveBeenCalledExactlyOnceWith(77);
  expect(mocks.create).toHaveBeenCalledTimes(1);
  expect(mocks.row).toMatchObject({ status: 'failed', instance_id: 77,
    metadata: { allocationPriceVerified: false } });
});

it('protects account reserve at the approved ceiling even if search returns a lower rate', async () => {
  mocks.account.mockResolvedValue({ balance: 1.17 });
  mocks.search.mockResolvedValue([{ ...offer, dph_total: 0.1 }]);
  await expect(start(ticketFor())).rejects.toThrow('Saldo protegido');
  expect(mocks.create).not.toHaveBeenCalled();
});

const pilot = (patch: Partial<Parameters<typeof startBudgetPilotGpuVideo>[0]> = {}) =>
  startBudgetPilotGpuVideo({ ...owner, input: { ...input, ownedVideoInputs: true }, appBaseUrl: 'https://editor.example',
    pilotId: '5842e1fa-8881-4f52-92fd-f3aa30f3b667', budgetUsd: 0.40, ...patch });

it('uses a single live market read and cheapest eligible total, not an H100 or expensive transfer host', async () => {
  mocks.search.mockResolvedValue([
    { ...offer, id: 9, gpu_name: 'H100 SXM', dph_total: 0.04 },
    { ...offer, id: 10, gpu_name: 'RTX 3090', dph_total: 0.11, internet_down_cost_per_tb: 100 },
    { ...offer, id: 11, gpu_name: 'RTX 4090', dph_total: 0.30 },
    offer,
  ]);
  expect((await pilot()).status).toBe('booting');
  expect(mocks.search).toHaveBeenCalledTimes(1);
  expect(mocks.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ offerId: offer.id }));
  expect(mocks.row.metadata).toMatchObject({ budgetPilot: true, pilotReservedEstimateUsd: 0.175, allocationPriceVerified: true });
  expect(mocks.row.metadata.request.computeSelectionId).toBeNull();
  await pilot();
  expect(mocks.search).toHaveBeenCalledTimes(1);
  expect(mocks.create).toHaveBeenCalledTimes(1);
});

it('checks public price including markup and internal floors, and counts earlier pilot reserves against $1', async () => {
  vi.stubEnv('NAYLA_COMPUTE_PRICE_MULTIPLIER', '2');
  await expect(pilot({ budgetUsd: 0.20 })).rejects.toThrow('presupuesto aprobado');
  vi.unstubAllEnvs();
  vi.stubEnv('NAYLA_COMPUTE_SELECTION_SECRET', 'test-key');
  mocks.usedPilot.mockResolvedValue(0.90);
  await expect(pilot()).rejects.toThrow('presupuesto aprobado');
  expect(mocks.create).not.toHaveBeenCalled();
});

it('does not try another RTX after Vast rejects the selected offer', async () => {
  mocks.search.mockResolvedValue([offer, { ...offer, id: 88, dph_total: 0.25 }]);
  mocks.create.mockRejectedValueOnce(Object.assign(new Error('no such ask'), { status: 410 }));
  await expect(pilot()).rejects.toThrow('no such ask');
  expect(mocks.row.status).toBe('failed');
  await pilot();
  expect(mocks.search).toHaveBeenCalledTimes(1);
  expect(mocks.create).toHaveBeenCalledTimes(1);
});

it('retains an ambiguous allocation for reconciliation rather than allocating again', async () => {
  mocks.create.mockRejectedValueOnce(new Error('timed out'));
  await expect(pilot()).rejects.toThrow('No se pudo confirmar');
  expect(mocks.row.status).toBe('cleanup_pending');
  expect(mocks.row.metadata).toMatchObject({ pilotAllocationUnknown: true });
  expect(mocks.row.metadata.pilotProviderLabel).toMatch(/^nayla-pilot-/);
  await pilot();
  expect(mocks.create).toHaveBeenCalledTimes(1);
});

it('checks for another durable claim after inserting and never starts a longer pilot', async () => {
  await expect(pilot({ input: { ...input, ownedVideoInputs: true, options: { duration: 5 } } })).rejects.toThrow('3 segundos');
  mocks.active.mockResolvedValueOnce(0).mockResolvedValueOnce(0).mockResolvedValueOnce(2);
  await expect(pilot()).rejects.toThrow('otra reserva');
  expect(mocks.create).not.toHaveBeenCalled();
});
