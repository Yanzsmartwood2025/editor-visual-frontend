import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupFailedRental } from '../lib/gpu/orchestrator';
const state = vi.hoisted(() => ({ job: null as any, destroy: vi.fn(), terminate: vi.fn(), remove: vi.fn(), inspectRunpod: vi.fn() }));
vi.mock('../lib/gpu/jobStore', async original => ({
  ...(await original<any>()),
  getGpuJob: async () => state.job,
  updateGpuJob: async (_id: string, patch: any) => (state.job = { ...state.job, ...patch }),
}));
vi.mock('../lib/gpu/vastApi', async original => ({ ...(await original<any>()), destroyVastInstance: state.destroy, getVastInstance: async () => null }));
vi.mock('../lib/gpu/runpodApi', async original => ({ ...(await original<any>()), terminateRunpodPod: state.terminate, getRunpodPod: state.inspectRunpod }));
vi.mock('../lib/gpu/vultrApi', async original => ({ ...(await original<any>()), deleteVultrInstance: state.remove }));
describe('paid GPU allocation failure', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    state.inspectRunpod.mockResolvedValue(null);
    state.job = { id: 'job', provider: 'vast', status: 'renting', instance_id: null,
      metadata: {}, destroyed_at: null, completed_at: null };
  });
  it('retains the Vast ID if deletion fails, so the janitor can retry', async () => {
    state.destroy.mockRejectedValueOnce(new Error('provider offline'));
    await cleanupFailedRental(state.job, { instance_id: 12 }, new Error('database race'));
    expect(state.destroy).toHaveBeenCalledWith(12);
    expect(state.job.instance_id).toBe(12);
    expect(state.job.status).toBe('cleanup_pending');
    expect(state.job.destroyed_at).toBeNull();
    expect(state.job.metadata.terminalStatus).toBe('failed');
  });
  it('only marks a RunPod allocation destroyed after successful termination', async () => {
    state.job.provider = 'runpod';
    await cleanupFailedRental(state.job, { runpodPodId: 'pod-1' }, new Error('quote changed'));
    expect(state.terminate).toHaveBeenCalledWith('pod-1');
    expect(state.job.metadata.runpodPodId).toBe('pod-1');
    expect(state.job.status).toBe('failed');
    expect(state.job.destroyed_at).toBeTruthy();
  });
  it('keeps provider IDs and does not report deletion while verification still sees the pod', async () => {
    state.job.provider = 'runpod';
    state.inspectRunpod.mockResolvedValueOnce({ id: 'pod-1', desiredStatus: 'STOPPED' });
    await cleanupFailedRental(state.job, { runpodPodId: 'pod-1' }, new Error('test'));
    expect(state.job.status).toBe('cleanup_pending');
    expect(state.job.destroyed_at).toBeNull();
    expect(state.job.metadata.runpodPodId).toBe('pod-1');
  });
  it('preserves a cancelled job and a retryable Vultr ID', async () => {
    state.job.provider = 'vultr';
    state.job.metadata.cancelRequested = true;
    state.remove.mockRejectedValueOnce(new Error('network'));
    await cleanupFailedRental(state.job, { vultrInstanceId: 'vm-1' }, new Error('cancelled'));
    expect(state.remove).toHaveBeenCalledWith('vm-1');
    expect(state.job.metadata.vultrInstanceId).toBe('vm-1');
    expect(state.job.metadata.terminalStatus).toBe('cancelled');
    expect(state.job.status).toBe('cleanup_pending');
    expect(state.job.destroyed_at).toBeNull();
  });
});
