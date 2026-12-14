import { createHmac, timingSafeEqual } from 'node:crypto';
import type { VastOffer } from './vastApi';
import type { GpuBudgetPolicy, GpuProfile } from './profiles';
import { GPU_SPEECH_VIDEO_RECIPE } from './videoContract';

// S2V quotes cannot be reused from smaller engines or after lease/budget or
// worker-image changes. Include the applicable total-cost calculation inputs.
export const computeSelectionScope = (
  input: { recipe?: string }, profile: GpuProfile, policy: GpuBudgetPolicy
): string => input.recipe === GPU_SPEECH_VIDEO_RECIPE
  ? JSON.stringify([input.recipe, profile.workerImage, profile.maxRuntimeMinutes, profile.maxJobUsd,
      profile.maxHourlyUsd, policy.bootGraceMinutes, policy.safetyMultiplier]) : '';


export type ComputeSelectionTarget = {
  backend: 'vast' | 'runpod' | 'vultr';
  backendId: string;
  gpuName: string;
  gpuRamGb?: number;
  hourlyPrice: number;
};

const selectionSecret = () => {
  const value =
    process.env.NAYLA_COMPUTE_SELECTION_SECRET?.trim() ||
    process.env.VAST_API_KEY?.trim() ||
    process.env.RUNPOD_API_KEY?.trim() ||
    process.env.VULTR_API_KEY?.trim();
  if (!value) throw new Error('Nayla Compute no tiene configurado el secreto de selección.');
  return value;
};

const targetFingerprint = (target: ComputeSelectionTarget) =>
  [
    target.backend,
    target.backendId,
    target.gpuName,
    Number(target.gpuRamGb || 0).toFixed(3),
    Number(target.hourlyPrice || 0).toFixed(8),
  ].join('|');

export const createComputeTargetSelectionId = (
  target: ComputeSelectionTarget, scope = ''
): string =>
  createHmac('sha256', selectionSecret())
    .update(targetFingerprint(target) + (scope ? '|' + scope : ''), 'utf8')
    .digest('base64url');

const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
};

export const findComputeTargetBySelectionId = <T extends ComputeSelectionTarget>(
  targets: T[],
  selectionId?: string | null, scope = ''
): T | null => {
  if (!selectionId) return targets[0] || null;
  return (
    targets.find((target) =>
      safeEqual(createComputeTargetSelectionId(target, scope), selectionId)
    ) || null
  );
};

// Compatibility wrappers for the existing Vast adapter/tests.
const vastTarget = (offer: VastOffer): ComputeSelectionTarget => ({
  backend: 'vast',
  backendId: String(offer.id),
  gpuName: String(offer.gpu_name || 'GPU'),
  gpuRamGb: Number.isFinite(Number(offer.gpu_ram))
    ? Math.round((Number(offer.gpu_ram) / 1000) * 10) / 10
    : undefined,
  hourlyPrice: Number(offer.dph_total || 0),
});

export const createComputeSelectionId = (offer: VastOffer): string =>
  createComputeTargetSelectionId(vastTarget(offer));

export const findOfferByComputeSelectionId = (
  offers: VastOffer[],
  selectionId?: string | null
): VastOffer | null => {
  if (!selectionId) return offers[0] || null;
  return (
    offers.find((offer) =>
      safeEqual(createComputeSelectionId(offer), selectionId)
    ) || null
  );
};
