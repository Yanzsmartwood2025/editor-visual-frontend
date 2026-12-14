import { afterEach, expect, it, vi } from 'vitest';
import { getGpuBudgetPolicy } from '../lib/gpu/profiles';
import { resolveGpuExecutionPlan } from '../lib/gpu/planner';
import { getGpuRecipePlan } from '../lib/gpu/recipes';
import { supportsVastWorker } from '../lib/gpu/vastApi';
import { GPU_SPEECH_VIDEO_RECIPE as recipe } from '../lib/gpu/videoContract';
import { computeSelectionScope, createComputeTargetSelectionId, findComputeTargetBySelectionId } from '../lib/gpu/selection';

const input = { recipe, workload: 'video' as const, prompt: 'Fixed camera, full body singing',
  inputUrls: ['https://assets.example/still.png', 'https://assets.example/song.mp3'],
  ownedVideoInputs: true as const };
const image = 'ghcr.io/example/editor/wan-s2v-worker@sha256:' + 'a'.repeat(64);
const setup = () => {
  vi.stubEnv('NAYLA_WAN_S2V_ENABLED', 'true');
  vi.stubEnv('CRON_SECRET', 'scheduler');
  vi.stubEnv('NAYLA_WAN_S2V_WORKER_IMAGE', image);
  vi.stubEnv('NAYLA_WAN_S2V_MAX_HOURLY_USD', '1.5');
  vi.stubEnv('NAYLA_WAN_S2V_MAX_JOB_USD', '1.8');
};
afterEach(() => vi.unstubAllEnvs());

it('does not fall back to generic GPU worker or price caps when S2V config is absent', () => {
  vi.stubEnv('VAST_VIDEO_WORKER_IMAGE', 'unrelated:latest');
  vi.stubEnv('NAYLA_WAN_S2V_ENABLED', 'false');
  expect(resolveGpuExecutionPlan(input).workerImage).toBeUndefined();
  setup();
  expect(resolveGpuExecutionPlan(input).profile).toMatchObject({
    minGpuRamGb: 80, minCpuRamGb: 96, diskGb: 120, maxHourlyUsd: 1.5,
    maxJobUsd: 1.8, workerImage: image, backends: ['vast'],
  });
  vi.stubEnv('NAYLA_WAN_S2V_WORKER_IMAGE', 'ghcr.io/example/image:latest');
  expect(resolveGpuExecutionPlan(input).workerImage).toBeUndefined();
});

it('refuses to resolve an S2V request outside the owned media route', () => {
  expect(() => resolveGpuExecutionPlan({ ...input, ownedVideoInputs: undefined })).toThrow('propios');
  expect(() => resolveGpuExecutionPlan({ ...input, inputUrls: input.inputUrls.slice(0, 1) })).toThrow();
  expect(() => resolveGpuExecutionPlan({ ...input, options: { negativePrompt: 'not supported' } })).toThrow();
});

it('requires a full compatible datacenter card and rejects unknown or fractional configurations', () => {
  const profile = getGpuRecipePlan('video', recipe)!.profile;
  const h100 = { id: 7, gpu_name: 'H100 SXM', gpu_frac: 1, num_gpus: 1, gpu_ram: 80000,
    cpu_ram: 96000, disk_space: 120, cpu_arch: 'amd64', cuda_max_good: 12.4, compute_cap: 900 };
  expect(supportsVastWorker(h100, profile)).toBe(true);
  expect(supportsVastWorker({ ...h100, gpu_name: 'H200' }, profile)).toBe(true);
  for (const changes of [{ gpu_frac: 0.5 }, { gpu_ram: 40000 }, { cpu_arch: 'arm64' }, { compute_cap: 1000 },
    { gpu_name: 'H100 3g MIG' }, { num_gpus: 2 }, { gpu_name: 'GB10' }, { gpu_name: 'RTX 4090' }]) {
    expect(supportsVastWorker({ ...h100, ...changes }, profile)).toBe(false);
  }
});

it('selection is tied to S2V engine, lease, and authorized price ceilings', () => {
  setup();
  vi.stubEnv('NAYLA_COMPUTE_SELECTION_SECRET', 'unit-test');
  const { profile } = resolveGpuExecutionPlan(input);
  const policy = getGpuBudgetPolicy();
  const target = { backend: 'vast' as const, backendId: '7', gpuName: 'H100', hourlyPrice: 1.2 };
  const scope = computeSelectionScope(input, profile, policy);
  const id = createComputeTargetSelectionId(target, scope);
  expect(findComputeTargetBySelectionId([target], id, scope)).toEqual(target);
  expect(findComputeTargetBySelectionId([target], id)).toBeNull();
  expect(findComputeTargetBySelectionId([target], id, computeSelectionScope(input, { ...profile, maxJobUsd: 2.1 }, policy))).toBeNull();
});
