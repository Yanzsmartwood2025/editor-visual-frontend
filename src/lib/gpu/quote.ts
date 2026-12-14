import { createVastVideoQuote, openVastVideoQuote, matchesVastVideoQuote, vastVideoQuoteScope, type VideoQuoteOwner, VAST_VIDEO_QUOTE_TTL_MS } from './vastVideoQuote';
import { isGpuVideoRecipe } from './videoContract';
import type { VastOffer } from './vastApi';
import { countActiveGpuJobs } from './jobStore';
import { resolveGpuExecutionPlan, type GpuExecutionInput } from './planner';
import {
  estimatedWorstCaseCost,
  getGpuBudgetPolicy,
} from './profiles';
import {
  getComputeCatalog,
  type ComputeCandidate,
} from './computeCatalog';
import { getComputeProviderLabel } from './presentation';
import {
  createComputeTargetSelectionId,
  findComputeTargetBySelectionId,
  computeSelectionScope,
} from './selection';
import {
  sanitizeNaylaPublicText,
  toNaylaComputeEstimatedPrice,
  toNaylaComputeHourlyPrice,
} from '../naylaSystemCatalog';

export type NaylaComputeCard = {
  selectionId: string;
  expiresAt?: string;
  providerName: string;
  gpuName: string;
  gpuRamGb?: number;
  region?: string;
  hourlyPrice: number;
  estimatedMaxCost: number;
  available: boolean;
  unavailableReason?: string;
  recommended: boolean;
  selected: boolean;
};

export type ComputeGpuQuote = {
  provider: 'nayla-compute';
  workload: GpuExecutionInput['workload'];
  recipe?: string;
  available: boolean;
  reason?: string;
  gpuName?: string;
  gpuRamGb?: number;
  hourlyPrice?: number;
  estimatedMaxCost?: number;
  selectedSelectionId?: string;
  expiresAt?: string;
  cards?: NaylaComputeCard[];
  maxRuntimeMinutes: number;
  bootGraceMinutes: number;
  pricingStatus: 'preview';
  energy: {
    enabled: false;
    balanceUsd: null;
    status: 'coming_soon';
  };
};

// Compatibility type for existing imports.
export type VastGpuQuote = ComputeGpuQuote;

type EvaluatedCandidate = ComputeCandidate & {
  selectionId: string;
  expiresAt?: string;
  internalEstimatedMaxCost: number;
  publicHourlyPrice: number;
  publicEstimatedMaxCost: number;
  available: boolean;
  unavailableReason?: string;
};

export const quoteComputeGpuJob = async (
  input: GpuExecutionInput,
  requestedSelectionId?: string,
  owner?: VideoQuoteOwner,
): Promise<ComputeGpuQuote> => {
  const { profile, recipePlan, workerImage } = resolveGpuExecutionPlan(input);
  const policy = getGpuBudgetPolicy();

  const base: ComputeGpuQuote = {
    provider: 'nayla-compute',
    workload: input.workload,
    recipe: input.recipe,
    available: false,
    maxRuntimeMinutes: profile.maxRuntimeMinutes,
    bootGraceMinutes: policy.bootGraceMinutes,
    pricingStatus: 'preview',
    energy: {
      enabled: false,
      balanceUsd: null,
      status: 'coming_soon',
    },
  };

  if (!workerImage) {
    return {
      ...base,
      reason: 'Esta capacidad todavía no tiene un worker GPU compatible configurado.',
    };
  }

  const activeJobs = await countActiveGpuJobs();
  if (activeJobs >= policy.maxConcurrentJobs) {
    return {
      ...base,
      reason: 'Ya existe un trabajo GPU activo. Nayla espera a que termine antes de reservar otra tarjeta.',
    };
  }

  const catalog = await getComputeCatalog({
    profile,
    minReliability: policy.offerReliabilityMin,
  });

  const isVideo = isGpuVideoRecipe(input.recipe);
  if (isVideo && !owner) return { ...base, reason: 'Cotiza desde tu proyecto de video autenticado.' };
  const videoScope = isVideo && owner ? vastVideoQuoteScope(input, owner, profile, policy) : null;
  const ticket = videoScope && requestedSelectionId
    ? (() => { try { return openVastVideoQuote(requestedSelectionId, videoScope); } catch { return null; } })()
    : null;
  const issuedAt = Date.now();
  const selectionScope = computeSelectionScope(input, profile, policy);
  const nominalRuntimeMinutes = profile.maxRuntimeMinutes + policy.bootGraceMinutes;

  const evaluated: EvaluatedCandidate[] = catalog.candidates.map((candidate) => {
    const billedRuntimeMinutes = Math.max(
      nominalRuntimeMinutes,
      Number(candidate.billingMinimumMinutes || 0)
    );
    const internalEstimatedMaxCost = estimatedWorstCaseCost(
      candidate.hourlyPrice,
      billedRuntimeMinutes,
      policy.safetyMultiplier
    );

    let unavailableReason: string | undefined;
    if (candidate.hourlyPrice > profile.maxHourlyUsd) {
      unavailableReason = 'Supera el límite por hora configurado para este tipo de trabajo.';
    } else if (internalEstimatedMaxCost > (profile.maxJobUsd ?? policy.maxJobUsd)) {
      unavailableReason = 'Supera el tope de gasto configurado para un solo trabajo.';
    } else if (
      candidate.balanceUsd - internalEstimatedMaxCost <
      policy.minBalanceReserveUsd
    ) {
      unavailableReason = 'No entra dentro del saldo protegido actual de Nayla Compute.';
    }

    const isExactVideo = videoScope && candidate.backend === 'vast';
    const reuseTicket = isExactVideo && ticket && matchesVastVideoQuote(candidate.raw as VastOffer, ticket) && requestedSelectionId;
    const expiresAt = isExactVideo
      ? new Date(reuseTicket && ticket ? ticket.expiresAt : Math.floor((issuedAt + VAST_VIDEO_QUOTE_TTL_MS) / 1000) * 1000).toISOString()
      : undefined;
    return {
      ...candidate, expiresAt,
      selectionId: videoScope && candidate.backend === 'vast'
        ? (reuseTicket || createVastVideoQuote(candidate.raw as VastOffer, videoScope, issuedAt))
        : createComputeTargetSelectionId(candidate, selectionScope),
      internalEstimatedMaxCost,
      publicHourlyPrice: toNaylaComputeHourlyPrice(candidate.hourlyPrice),
      publicEstimatedMaxCost: toNaylaComputeEstimatedPrice(
        internalEstimatedMaxCost,
        billedRuntimeMinutes
      ),
      available: !unavailableReason,
      unavailableReason,
    };
  });

  // A higher-step video uses the same model/resolution but benefits from hardware headroom.
  // Rank eligible cards only; never override price, balance or reliability limits.
  const qualityFirst = input.workload === 'video' && input.options?.steps === 50;
  const eligible = evaluated.filter((candidate) => candidate.available);
  if (qualityFirst) {
    eligible.sort((a, b) =>
      Number(b.gpuRamGb || 0) - Number(a.gpuRamGb || 0) ||
      a.internalEstimatedMaxCost - b.internalEstimatedMaxCost);
  }
  const recommended = eligible[0] || null;
  const requested = requestedSelectionId
    ? (videoScope ? evaluated.find((candidate) => candidate.selectionId === requestedSelectionId) ?? null
      : findComputeTargetBySelectionId(evaluated, requestedSelectionId, selectionScope))
    : null;

  if (requestedSelectionId && !requested) {
    return {
      ...base,
      cards: evaluated.map((candidate) => ({
        selectionId: candidate.selectionId,
        expiresAt: candidate.expiresAt,
        providerName: getComputeProviderLabel(candidate.backend),
        gpuName: candidate.gpuName,
        gpuRamGb: candidate.gpuRamGb,
        region: candidate.regionLabel,
        hourlyPrice: candidate.publicHourlyPrice,
        estimatedMaxCost: candidate.publicEstimatedMaxCost,
        available: candidate.available,
        unavailableReason: candidate.unavailableReason,
        recommended: candidate.selectionId === recommended?.selectionId,
        selected: false,
      })),
      reason: 'La tarjeta seleccionada ya no está disponible. Elige otra de la lista actualizada.',
    };
  }

  const selected = requested || recommended || evaluated[0] || null;

  const cards: NaylaComputeCard[] = evaluated.map((candidate) => ({
    selectionId: candidate.selectionId,
    expiresAt: candidate.expiresAt,
    providerName: getComputeProviderLabel(candidate.backend),
    gpuName: candidate.gpuName,
    gpuRamGb: candidate.gpuRamGb,
    hourlyPrice: candidate.publicHourlyPrice,
    estimatedMaxCost: candidate.publicEstimatedMaxCost,
    available: candidate.available,
    unavailableReason: candidate.unavailableReason,
    recommended: candidate.selectionId === recommended?.selectionId,
    selected: candidate.selectionId === selected?.selectionId,
  }));

  if (!selected) {
    return {
      ...base,
      cards: [],
      reason: catalog.errors.length
        ? 'Nayla Compute no pudo obtener tarjetas GPU disponibles de sus redes configuradas.'
        : 'No hay una GPU compatible disponible en este momento.',
    };
  }

  if (!selected.available) {
    return {
      ...base,
      gpuName: selected.gpuName,
      gpuRamGb: selected.gpuRamGb,
      selectedSelectionId: selected.selectionId,
    expiresAt: selected.expiresAt,
      cards,
      hourlyPrice: selected.publicHourlyPrice,
      estimatedMaxCost: selected.publicEstimatedMaxCost,
      reason:
        selected.unavailableReason ||
        'La tarjeta seleccionada no está disponible dentro de los límites actuales.',
    };
  }

  return {
    ...base,
    available: true,
    gpuName: selected.gpuName,
    gpuRamGb: selected.gpuRamGb,
    selectedSelectionId: selected.selectionId,
    expiresAt: selected.expiresAt,
    cards,
    hourlyPrice: selected.publicHourlyPrice,
    estimatedMaxCost: selected.publicEstimatedMaxCost,
    reason: recipePlan ? sanitizeNaylaPublicText(recipePlan.label) : undefined,
  };
};

// Keep the old exported name while callers migrate.
export const quoteVastGpuJob = quoteComputeGpuJob;
