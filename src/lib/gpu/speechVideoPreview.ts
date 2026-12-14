import {
  sanitizeNaylaPublicText,
  toNaylaComputeEstimatedPrice,
  toNaylaComputeHourlyPrice,
} from '../naylaSystemCatalog';
import { estimatedWorstCaseCost, getGpuBudgetPolicy } from './profiles';
import { getGpuRecipePlan } from './recipes';
import { searchVastOffers } from './vastApi';
import { GPU_SPEECH_VIDEO_RECIPE } from './videoContract';

export const SPEECH_VIDEO_PREVIEW_MAX_OFFERS = 5;

/**
 * Read-only market indicator. Do not call the normal compute catalog: that
 * fetches account balance and may enable signed, executable selections.
 */
export async function getSpeechVideoOfferPreview(limit: number) {
  const recipe = getGpuRecipePlan('video', GPU_SPEECH_VIDEO_RECIPE);
  if (!recipe) throw new Error('S2V recipe unavailable');
  const policy = getGpuBudgetPolicy();
  const maxRuntimeMinutes = recipe.profile.maxRuntimeMinutes;
  const totalMinutes = maxRuntimeMinutes + policy.bootGraceMinutes;
  // The same full hardware filter as execution, but intentionally independent
  // from worker image, scheduler, approved caps, credit and active jobs.
  const market = await searchVastOffers(recipe.profile, policy.offerReliabilityMin);
  const offers = market.slice(0, Math.min(SPEECH_VIDEO_PREVIEW_MAX_OFFERS, limit)).map((offer) => {
    const hourly = Number(offer.dph_total);
    return {
      gpuName: sanitizeNaylaPublicText(String(offer.gpu_name || '')).slice(0, 60),
      gpuRamGb: Math.round((Number(offer.gpu_ram) / 1000) * 10) / 10,
      hourlyPrice: toNaylaComputeHourlyPrice(hourly),
      estimatedMaxCost: toNaylaComputeEstimatedPrice(
        estimatedWorstCaseCost(hourly, totalMinutes, policy.safetyMultiplier),
        totalMinutes,
      ),
    };
  });

  return {
    mode: 'photo-audio' as const,
    provider: 'nayla-compute' as const,
    pricingStatus: 'indicative' as const,
    executable: false as const,
    currency: 'USD' as const,
    maxRuntimeMinutes,
    bootGraceMinutes: policy.bootGraceMinutes,
    checkedAt: new Date().toISOString(),
    note: 'Estimación variable del mercado. No reserva una GPU ni fija el precio final.',
    offers,
  };
}
