import { inspectVastVideoOffer } from './vastVideoPreflight';
import { createVastVideoQuote, matchesVastVideoQuote, openVastVideoQuote, vastVideoQuoteScope } from './vastVideoQuote';
import { GPU_VIDEO_RECIPE, isGpuVideoRecipe, validateGpuVideoInput } from './videoContract';
import { newVideoSession, getVideoSession, updateVideoSession, VIDEO_IDLE_MS, canContinueVideo } from './videoSession';

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createR2PresignedGetUrl, createR2PresignedPutUrl, createR2StorageUrl, headR2Object } from '../r2';
import { shouldStopGpuManifest } from './gpuJobLifecycle';
import {
  countActiveGpuJobs,
  getGalleryItemById,
  getGpuJob,
  getGpuJobForUser,
  getGpuSupabaseAdmin,
  insertGpuJob,
  listExpiredGpuJobs,
  updateGpuJob,
  updateGpuJobIfStatus,
  usedBudgetPilotEstimateUsd,
  type GpuJobRow,
} from './jobStore';
import {
  estimatedWorstCaseCost,
  getGpuBudgetPolicy,
  getGpuProfile,
  type GpuWorkload,
} from './profiles';
import { buildRecipeBootstrap } from './recipes';
import { resolveGpuExecutionPlan } from './planner';
import {
  createVastInstance,
  destroyVastInstance,
  getVastInstance,
  findVastInstancesByExactLabel,
  getVastAccountSummary,
  type VastOffer,
  searchVastOffers,
  supportsVastWorker,
  VAST_COLD_VIDEO_MIN_DOWNLOAD_SCORE,
} from './vastApi';
import {
  sanitizeNaylaPublicText,
  toNaylaComputeEstimatedPrice,
  toNaylaComputeHourlyPrice,
} from '../naylaSystemCatalog';
import {
  createComputeTargetSelectionId,
  findComputeTargetBySelectionId,
  computeSelectionScope,
} from './selection';
import { getComputeCatalog, type ComputeCandidate } from './computeCatalog';
import {
  createRunpodPod,
  getRunpodPod,
  terminateRunpodPod,
} from './runpodApi';
import {
  buildVultrWorkerUserData,
  createVultrGpuInstance,
  deleteVultrInstance,
  getVultrInstance,
  parseVultrCandidateId,
} from './vultrApi';

export type GpuJobInput = {
  workload: GpuWorkload;
  recipe?: string;
  prompt?: string;
  inputUrls?: string[];
  options?: Record<string, unknown>;
  computeSelectionId?: string;
  ownedVideoInputs?: true;
};

const tokenHash = (token: string) =>
  createHash('sha256').update(token, 'utf8').digest('hex');

const normalizeAppBaseUrl = (value: string) => {
  const parsed = new URL(value);
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
    throw new Error('La URL pública de Nayla debe usar HTTPS.');
  }
  parsed.pathname = '';
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString().replace(/\/$/, '');
};

const computeRuntimeCost = (job: GpuJobRow, end = new Date()) => {
  const hourly = Number(job.hourly_price);
  const started = job.started_at ? new Date(job.started_at).getTime() : Number.NaN;
  if (!Number.isFinite(hourly) || !Number.isFinite(started)) return null;
  const elapsedSeconds = Math.max(0, (end.getTime() - started) / 1000);
  const billingMinimumMinutes = Number(job.metadata?.billingMinimumMinutes || 0);
  const billedSeconds = Math.max(
    elapsedSeconds,
    Number.isFinite(billingMinimumMinutes) && billingMinimumMinutes > 0
      ? billingMinimumMinutes * 60
      : 0
  );
  return Math.ceil(hourly * (billedSeconds / 3600) * 1_000_000) / 1_000_000;
};

const getRunpodPodId = (job: GpuJobRow): string | null => {
  const value = job.metadata?.runpodPodId;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
};

const getVultrInstanceId = (job: GpuJobRow): string | null => {
  const value = job.metadata?.vultrInstanceId;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
};

const hasComputeInstance = (job: GpuJobRow) => {
  if (job.provider === 'runpod') return Boolean(getRunpodPodId(job));
  if (job.provider === 'vultr') return Boolean(getVultrInstanceId(job));
  return Boolean(job.instance_id);
};

const destroyComputeInstance = async (job: GpuJobRow): Promise<void> => {
  if (job.provider === 'runpod') {
    const podId = getRunpodPodId(job);
    if (!podId) return;
    await terminateRunpodPod(podId);
    if (await getRunpodPod(podId)) throw new Error("La GPU de RunPod todavía existe; se reintentará la eliminación.");
    return;
  }

  if (job.provider === 'vultr') {
    const instanceId = getVultrInstanceId(job);
    if (!instanceId) return;
    await deleteVultrInstance(instanceId);
    if (await getVultrInstance(instanceId)) throw new Error("La GPU de Vultr todavía existe; se reintentará la eliminación.");
    return;
  }

  if (job.instance_id) {
    await destroyVastInstance(job.instance_id);
    if (await getVastInstance(job.instance_id)) throw new Error("La GPU de Vast todavía existe; se reintentará la eliminación.");
  }
};

// A paid resource must never be marked destroyed merely because a delete was attempted.
// Keep its provider ID recoverable by the janitor if cleanup fails.
export const cleanupFailedRental = async (
  job: GpuJobRow,
  resource: { instance_id?: number; runpodPodId?: string; vultrInstanceId?: string },
  error: unknown
) => {
  const latest = await getGpuJob(job.id).catch(() => null) || job;
  const metadata = { ...latest.metadata,
    ...(resource.runpodPodId ? { runpodPodId: resource.runpodPodId } : {}),
    ...(resource.vultrInstanceId ? { vultrInstanceId: resource.vultrInstanceId } : {}),
  };
  const rental = { ...latest, ...resource, metadata };
  const terminalStatus = latest.metadata?.cancelRequested || latest.status === 'cancelled'
    ? 'cancelled' : latest.status === 'completed' || latest.metadata?.terminalStatus === 'completed'
      ? 'completed' : 'failed';
  const errorMessage = (error instanceof Error ? error.message : 'No se pudo iniciar la GPU').slice(0, 2000);
  const patch = {
    ...(resource.instance_id ? { instance_id: resource.instance_id } : {}),
    metadata: { ...metadata, terminalStatus },
    completed_at: latest.completed_at || new Date().toISOString(),
    error_message: terminalStatus === 'completed' ? null : errorMessage,
  };
  // Record the instance before attempting deletion. Even if this write fails,
  // attempt deletion directly with the provider ID in memory.
  await updateGpuJob(job.id, { ...patch, status: 'cleanup_pending',
    lease_expires_at: new Date().toISOString() }).catch(() => undefined);
  try {
    await destroyComputeInstance(rental);
  } catch (cleanupError) {
    await updateGpuJob(job.id, { ...patch, status: 'cleanup_pending',
      lease_expires_at: new Date().toISOString(),
      error_message: (cleanupError instanceof Error ? cleanupError.message : 'Error destruyendo GPU').slice(0, 2000),
    }).catch(() => undefined);
    return;
  }
  await updateGpuJob(job.id, { ...patch, status: terminalStatus,
    destroyed_at: new Date().toISOString(),
    runtime_cost_estimate: computeRuntimeCost(rental),
  });
};

const publicJob = async (job: GpuJobRow) => {
  const rawGalleryItem = job.gallery_item_id
    ? await getGalleryItemById(job.gallery_item_id)
    : null;
  const publicGalleryItem = rawGalleryItem
    ? {
        ...rawGalleryItem,
        fuente: String(rawGalleryItem.fuente || '').startsWith('gpu:')
          ? 'nayla-compute'
          : rawGalleryItem.fuente,
        metadata: {
          ...(rawGalleryItem.metadata || {}),
          ...(String(rawGalleryItem.fuente || '').startsWith('gpu:')
            ? { sourceProvider: 'nayla-compute' }
            : {}),
        },
      }
    : null;
  const galleryItem =
    publicGalleryItem?.r2_key
      ? {
          ...publicGalleryItem,
          url: createR2PresignedGetUrl({ key: publicGalleryItem.r2_key, expiresIn: 900 }).url,
        }
      : publicGalleryItem;
  const outputKey = job.metadata?.outputKey as string | null | undefined;

  const internalHourlyPrice = job.hourly_price === null ? null : Number(job.hourly_price);
  const internalEstimatedMaxCost =
    job.estimated_max_cost === null ? null : Number(job.estimated_max_cost);
  const internalRuntimeCost =
    job.runtime_cost_estimate === null ? null : Number(job.runtime_cost_estimate);

  return {
    id: job.id,
    projectId: job.project_id,
    threadId: job.thread_id,
    provider: 'nayla-compute',
    workload: job.workload,
    recipe: job.metadata?.request?.recipe || null,
    status: job.status,
    gpuName: job.gpu_name,
    hourlyPrice:
      internalHourlyPrice === null ? null : toNaylaComputeHourlyPrice(internalHourlyPrice),
    estimatedMaxCost:
      internalEstimatedMaxCost === null ? null : toNaylaComputeEstimatedPrice(internalEstimatedMaxCost),
    runtimeCostEstimate:
      internalRuntimeCost === null ? null : toNaylaComputeEstimatedPrice(internalRuntimeCost),
    leaseExpiresAt: job.lease_expires_at,
    outputUrl: outputKey
      ? createR2PresignedGetUrl({ key: outputKey, expiresIn: 900 }).url
      : job.output_url,
    outputContentType: job.output_content_type,
    error: job.error_message ? sanitizeNaylaPublicText(job.error_message) : null,
    galleryItem,
    videoSession: getVideoSession(job) ? { phase: getVideoSession(job)!.phase, idleUntil: getVideoSession(job)!.idleUntil, hardDeadline: getVideoSession(job)!.hardDeadline, clips: getVideoSession(job)!.clips, clipStartedAt: getVideoSession(job)!.clipStartedAt, canContinue: canContinueVideo(job) } : null,
    createdAt: job.created_at,
    startedAt: job.started_at,
    completedAt: job.completed_at,
    destroyedAt: job.destroyed_at,
    progress: job.metadata?.progress || null,
  };
};

export const reportGpuJobProgress = async ({
  jobId,
  token,
  percent,
  stage,
}: {
  jobId: string;
  token: string;
  percent: number;
  stage: string;
}) => {
  const job = await getGpuJob(jobId);
  if (!job || !job.callback_token_hash) throw new Error('Trabajo GPU no encontrado.');
  const actual = Buffer.from(tokenHash(token), 'hex');
  const expected = Buffer.from(job.callback_token_hash, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new Error('Token GPU inválido.');
  }
  if (job.metadata?.cancelRequested || ['completed', 'failed', 'expired', 'cancelled', 'cleanup_pending'].includes(job.status)) {
    return publicJob(job);
  }

  const previous = job.metadata?.progress as { percent?: number } | null | undefined;
  const boundedPercent = Math.min(99, Math.max(0, Math.round(percent)));
  const nextPercent = Math.max(Number(previous?.percent) || 0, boundedPercent);
  const safeStage = sanitizeNaylaPublicText(stage).slice(0, 120) || 'Procesando modelo 3D';
  const updated = await updateGpuJob(job.id, {
    metadata: {
      ...job.metadata,
      progress: {
        percent: nextPercent,
        stage: safeStage,
        updatedAt: new Date().toISOString(),
      },
    },
  });
  return publicJob(updated);
};

const buildProbeOnstart = () => [
  'set -eu',
  "python - <<'PY'",
  'import json, os, subprocess, urllib.request',
  'status = "completed"',
  'error = None',
  'metadata = {}',
  'try:',
  '    output = subprocess.check_output(["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"], text=True, timeout=30).strip()',
  '    metadata["nvidia_smi"] = output[:2000]',
  'except Exception as exc:',
  '    status = "failed"',
  '    error = str(exc)[:1000]',
  'body = json.dumps({"jobId": os.environ["NAYLA_GPU_JOB_ID"], "status": status, "error": error, "metadata": metadata}).encode("utf-8")',
  'req = urllib.request.Request(os.environ["NAYLA_GPU_CALLBACK_URL"], data=body, headers={"Content-Type": "application/json", "Authorization": "Bearer " + os.environ["NAYLA_GPU_CALLBACK_TOKEN"]}, method="POST")',
  'urllib.request.urlopen(req, timeout=30).read()',
  'PY',
].join('\n');

const buildWorkerOnstart = () => [
  'set -u',
  'status="completed"',
  'error=""',
  'if [ ! -x /opt/nayla/run-job ]; then',
  '  status="failed"',
  '  error="La imagen GPU no contiene /opt/nayla/run-job"',
  'else',
  '  /opt/nayla/run-job "$NAYLA_GPU_MANIFEST_URL" || {',
  '    status="failed"',
  '    error="El worker GPU terminó con código distinto de cero"',
  '    if [ -s /tmp/nayla-triposr/torchmcubes-build-diagnostic.txt ]; then',
  '      error="No se pudo compilar la dependencia CUDA de la malla 3D (torchmcubes)"',
  '    fi',
  '  }',
  'fi',
  'NAYLA_GPU_FINAL_STATUS="$status" NAYLA_GPU_FINAL_ERROR="$error" python - <<\'PY\'',
  'import json, os, urllib.request',
  'diagnostic = ""',
  'try:',
  '    with open("/tmp/nayla-triposr/torchmcubes-build-diagnostic.txt", encoding="utf-8") as handle:',
  '        diagnostic = handle.read()[:1800]',
  'except OSError:',
  '    pass',
  'metadata = {"workerDiagnostic": diagnostic} if diagnostic else {}',
  'body = json.dumps({"jobId": os.environ["NAYLA_GPU_JOB_ID"], "status": os.environ.get("NAYLA_GPU_FINAL_STATUS", "failed"), "error": os.environ.get("NAYLA_GPU_FINAL_ERROR") or None, "metadata": metadata}).encode("utf-8")',
  'req = urllib.request.Request(os.environ["NAYLA_GPU_CALLBACK_URL"], data=body, headers={"Content-Type": "application/json", "Authorization": "Bearer " + os.environ["NAYLA_GPU_CALLBACK_TOKEN"]}, method="POST")',
  'urllib.request.urlopen(req, timeout=30).read()',
  'PY',
].join('\n');

const workloadToGalleryType = (workload: GpuWorkload) => {
  if (workload === 'image') return 'foto';
  if (workload === 'video') return 'video';
  if (workload === 'audio') return 'audio';
  if (workload === '3d') return 'modelo3d';
  return null;
};

const workloadLabelPrefix = (workload: GpuWorkload) => {
  if (workload === 'image') return 'FG';
  if (workload === 'video') return 'VG';
  if (workload === 'audio') return 'AG';
  if (workload === '3d') return 'MG';
  return 'GPU';
};

export const cleanupExpiredComputeJobs = async () => {
  const expired = await listExpiredGpuJobs(20);
  let destroyed = 0;
  let failed = 0;

  for (let job of expired) {
    if (!hasComputeInstance(job) && job.provider === 'vast' && job.metadata?.pilotAllocationUnknown) {
      try {
        const matches = await findVastInstancesByExactLabel(String(job.metadata.pilotProviderLabel));
        if (matches.length === 1) {
          job = await updateGpuJob(job.id, { instance_id: matches[0], status: 'cleanup_pending',
            metadata: { ...job.metadata, terminalStatus: 'failed', pilotAllocationUnknown: false } });
        } else {
          // Do not infer non-allocation from an empty or ambiguous listing.
          // Keep the pilot locked for another automatic/account-level audit.
          failed += 1;
          continue;
        }
      } catch {
        failed += 1;
        continue;
      }
    }
    if (!hasComputeInstance(job)) continue;
    const previousStatus = job.status;
    const session = getVideoSession(job);
    if (session) {
      const terminalStatus = session.phase === 'idle' ? 'completed' : job.metadata?.terminalStatus === 'failed' ? 'failed' : job.status === 'cleanup_pending' ? job.metadata?.terminalStatus : 'expired';
      const claimed = await updateVideoSession(job, { status: 'cleanup_pending', metadata: { ...job.metadata, terminalStatus, videoSession: { ...session, phase: 'closing' } } });
      if (!claimed) continue;
      job = claimed;
    }

    try {
      await destroyComputeInstance(job);
      const now = new Date();
      const requestedTerminal = job.metadata?.terminalStatus;
      const terminalStatus =
        requestedTerminal === 'cancelled'
          ? 'cancelled'
          : (job.status === 'cleanup_pending' || getVideoSession(job)?.phase === 'idle') &&
            (requestedTerminal === 'completed' || requestedTerminal === 'failed')
            ? requestedTerminal
            : previousStatus === 'completed' || previousStatus === 'failed' || previousStatus === 'cancelled'
              ? previousStatus : 'expired';

      await updateGpuJob(job.id, {
        status: terminalStatus,
        error_message:
          terminalStatus === 'completed'
            ? null
            : (job.error_message ||
              'La GPU superó el tiempo máximo asignado y Nayla la destruyó automáticamente.'),
        completed_at: job.completed_at || now.toISOString(),
        destroyed_at: now.toISOString(),
        runtime_cost_estimate: computeRuntimeCost(job, now),
      });
      destroyed += 1;
    } catch (error) {
      failed += 1;
      await updateGpuJob(job.id, {
        status: 'cleanup_pending',
        error_message: (
          error instanceof Error ? error.message : 'Error destruyendo GPU'
        ).slice(0, 2000),
      }).catch(() => undefined);
    }
  }

  return { checked: expired.length, destroyed, failed };
};

// Backward-compatible export for the existing cron route while callers migrate.
export const cleanupExpiredVastJobs = cleanupExpiredComputeJobs;

type BudgetPilot = { jobId: string; reservedEstimateUsd: number };

function budgetPilotJobId(userId: string, pilotId: string) {
  const bytes = createHash('sha256').update(JSON.stringify(['nayla-video-budget-pilot-v1', userId, pilotId]))
    .digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function pilotTransferEstimateUsd(offer: VastOffer) {
  const rate = (perGb: unknown, perTb: unknown) => {
    const values = [perGb, perTb == null ? undefined : Number(perTb) / 1000]
      .filter(value => value != null).map(Number);
    return values.some(value => !Number.isFinite(value) || value < 0) ? Infinity : Math.max(0, ...values);
  };
  return 60 * rate(offer.inet_down_cost, offer.internet_down_cost_per_tb) +
    0.5 * rate(offer.inet_up_cost, offer.internet_up_cost_per_tb);
}

export const startBudgetPilotGpuVideo = async ({
  userId, projectId, threadId, input, appBaseUrl, pilotId, budgetUsd,
}: {
  userId: string; projectId: string; threadId: string; input: GpuJobInput;
  appBaseUrl: string; pilotId: string; budgetUsd: number;
}) => {
  if (input.recipe !== GPU_VIDEO_RECIPE || input.workload !== 'video' || !input.ownedVideoInputs ||
      input.inputUrls?.length !== 1 || input.computeSelectionId ||
      !Number.isFinite(budgetUsd) || budgetUsd < 0.01 || budgetUsd > 1 ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pilotId)) {
    throw new Error('La prueba requiere una foto propia, una autorización y un presupuesto válido.');
  }
  const opts = validateGpuVideoInput(input);
  if (opts.duration !== 3 || opts.steps !== 30) throw new Error('La prueba requiere un clip rápido de 3 segundos.');
  const { profile, workerImage } = resolveGpuExecutionPlan(input);
  if (!workerImage || !profile.backends?.includes('vast')) throw new Error('No hay un worker compatible para la prueba.');
  const jobId = budgetPilotJobId(userId, pilotId.toLowerCase());
  const existing = await getGpuJobForUser(jobId, userId);
  if (existing) {
    if (existing.project_id !== projectId || existing.thread_id !== threadId || !existing.metadata?.budgetPilot) {
      throw new Error('Ese identificador de prueba corresponde a otro proyecto.');
    }
    return publicJob(existing);
  }
  await cleanupExpiredComputeJobs();
  if (await countActiveGpuJobs() > 0) throw new Error('Espera la eliminación verificada de la GPU anterior.');
  const policy = getGpuBudgetPolicy();
  const minutes = profile.maxRuntimeMinutes + policy.bootGraceMinutes;
  const used = await usedBudgetPilotEstimateUsd(userId, jobId);
  const remainingCap = Math.round((1 - used) * 1000) / 1000;
  const userCeiling = Math.min(remainingCap, budgetUsd);
  if (userCeiling <= 0) throw new Error('Se agotó el presupuesto acumulado de pruebas.');
  const account = await getVastAccountSummary();
  if (!Number.isFinite(account.balance)) throw new Error('No se pudo verificar el saldo GPU.');
  // One live response and one deterministic candidate. Do not re-search or
  // walk the list after a provider error; this authorization is for one attempt.
  const offers = await searchVastOffers(
    profile, policy.offerReliabilityMin, undefined, undefined, VAST_COLD_VIDEO_MIN_DOWNLOAD_SCORE,
  );
  const chosen = offers.flatMap((offer) => {
    const rate = Number(offer.dph_total);
    const name = String(offer.gpu_name || '').trim();
    if (!/^(?:NVIDIA[ _-]+)?RTX[ _-]+(?:3090(?:[ _-]*TI)?|4090)$/i.test(name) ||
        !Number.isSafeInteger(Number(offer.id)) || Number(offer.id) <= 0 ||
        !supportsVastWorker(offer, profile) ||
        offer.rented === true || offer.rentable === false || offer.verified === false || offer.external === true ||
        offer.is_bid === true || !Number.isFinite(rate) || rate <= 0 || rate > profile.maxHourlyUsd) return [];
    const estimated = estimatedWorstCaseCost(rate, minutes, policy.safetyMultiplier);
    const transfer = pilotTransferEstimateUsd(offer);
    if (!Number.isFinite(transfer)) return [];
    const publicEstimate = toNaylaComputeEstimatedPrice(estimated + transfer, minutes);
    return estimated <= (profile.maxJobUsd ?? policy.maxJobUsd) && publicEstimate <= userCeiling &&
      account.balance - estimated - transfer >= policy.minBalanceReserveUsd
      ? [{ offer, rate, publicEstimate }] : [];
  }).sort((a, b) => a.publicEstimate - b.publicEstimate || a.rate - b.rate || Number(a.offer.id) - Number(b.offer.id))[0];
  if (!chosen) throw new Error('No hay una RTX compatible con descarga rápida en el presupuesto aprobado. No se alquiló ninguna máquina.');
  const selectionId = createVastVideoQuote(chosen.offer,
    vastVideoQuoteScope(input, { userId, projectId, threadId }, profile, policy));
  return startVastGpuJob({
    userId, projectId, threadId, input: { ...input, computeSelectionId: selectionId }, appBaseUrl,
    candidate: {
      backend: 'vast', backendId: String(chosen.offer.id), gpuName: String(chosen.offer.gpu_name),
      hourlyPrice: chosen.rate, balanceUsd: account.balance, raw: chosen.offer,
    },
    pilot: { jobId, reservedEstimateUsd: chosen.publicEstimate },
  });
};

const startVastGpuJob = async ({
  userId,
  projectId,
  threadId,
  input,
  appBaseUrl,
  candidate,
  pilot,
}: {
  userId: string;
  projectId?: string;
  threadId?: string;
  input: GpuJobInput;
  appBaseUrl: string;
  candidate: ComputeCandidate;
  pilot?: BudgetPilot;
}) => {
  const baseUrl = normalizeAppBaseUrl(appBaseUrl);
  const { profile, recipePlan, workerImage } = resolveGpuExecutionPlan(input);
  const policy = getGpuBudgetPolicy();

  if (!workerImage) {
    throw new Error(
      'La máquina para ' + input.workload +
      ' está preparada, pero falta configurar su imagen worker en Vercel. Nayla no rentará una GPU hasta tener un worker válido.'
    );
  }

  const videoTicket = isGpuVideoRecipe(input.recipe)
    ? openVastVideoQuote(input.computeSelectionId || '', vastVideoQuoteScope(input, { userId, projectId, threadId }, profile, policy))
    : null;
  if (!videoTicket) {
    await cleanupExpiredComputeJobs().catch((error) => {
      console.warn('[gpu] No se pudo completar la limpieza preventiva:', error);
    });
  }
  const activeJobs = await countActiveGpuJobs();
  if (activeJobs >= policy.maxConcurrentJobs) {
    throw new Error(
      'Ya hay ' + activeJobs + ' trabajo GPU activo. Para proteger el saldo, Nayla solo permite ' +
      policy.maxConcurrentJobs + ' a la vez.'
    );
  }

  const offer = candidate.raw as VastOffer;
  const account = { balance: candidate.balanceUsd };
  if (candidate.backend !== 'vast' || !offer.id || (videoTicket
      ? !matchesVastVideoQuote(offer, videoTicket)
      : createComputeTargetSelectionId(candidate, computeSelectionScope(input, profile, policy)) !== input.computeSelectionId)) {
    throw new Error('La selección GPU no coincide con la oferta verificada.');
  }
  if (!Number.isFinite(account.balance)) throw new Error('No se pudo verificar el saldo GPU.');

  const hourlyPrice = Number(offer.dph_total);
  const estimatedMaxCost = estimatedWorstCaseCost(
    hourlyPrice,
    profile.maxRuntimeMinutes + policy.bootGraceMinutes,
    policy.safetyMultiplier
  );

  // Credit and configured caps must still hold at the promised upper rate,
  // even if the exact offer briefly came back cheaper during revalidation.
  const protectedHourly = videoTicket?.maxHourly ?? hourlyPrice;
  const protectedTotal = estimatedWorstCaseCost(
    protectedHourly, profile.maxRuntimeMinutes + policy.bootGraceMinutes, policy.safetyMultiplier,
  );
  if (protectedHourly > profile.maxHourlyUsd) {
    throw new Error(
      'La GPU seleccionada supera el límite por hora configurado para este tipo de trabajo. ' +
      'No se reservó ninguna máquina.'
    );
  }

  if (protectedTotal > (profile.maxJobUsd ?? policy.maxJobUsd)) {
    throw new Error(
      'La GPU seleccionada excede el límite por trabajo ($' +
      protectedTotal.toFixed(3) + ' > $' + (profile.maxJobUsd ?? policy.maxJobUsd).toFixed(2) +
      '). No se alquiló ninguna máquina.'
    );
  }

  if (account.balance - protectedTotal < policy.minBalanceReserveUsd) {
    throw new Error(
      'Saldo protegido: el trabajo podría dejar menos de $' +
      policy.minBalanceReserveUsd.toFixed(2) +
      ' de reserva. No se alquiló ninguna GPU.'
    );
  }

  const callbackToken = randomBytes(32).toString('base64url');
  const leaseExpiresAt = new Date(
    Date.now() + (profile.maxRuntimeMinutes + policy.bootGraceMinutes) * 60_000
  );

  const jobValues = {
    ...(pilot ? { id: pilot.jobId } : videoTicket ? { id: videoTicket.jobId } : {}),
    user_id: userId,
    project_id: projectId || null,
    thread_id: threadId || null,
    provider: 'vast',
    workload: input.workload,
    status: 'renting',
    offer_id: Number(offer.id),
    gpu_name: typeof offer.gpu_name === 'string' ? offer.gpu_name : null,
    hourly_price: hourlyPrice,
    estimated_max_cost: estimatedMaxCost,
    balance_before: account.balance,
    lease_expires_at: leaseExpiresAt.toISOString(),
    callback_token_hash: tokenHash(callbackToken),
    metadata: {
      ...(pilot ? { budgetPilot: true, pilotReservedEstimateUsd: pilot.reservedEstimateUsd } : {}),
      ...(videoTicket ? { allocationPriceVerified: false, videoSession: newVideoSession(leaseExpiresAt.toISOString()) } : {}),
      request: {
        recipe: input.recipe || 'default',
        prompt: input.prompt || null,
        inputUrls: input.inputUrls || [],
        options: input.options || {},
        computeSelectionId: pilot ? null : input.computeSelectionId || null,
      },
      profile: {
        minGpuRamGb: profile.minGpuRamGb,
        diskGb: profile.diskGb,
        maxHourlyUsd: profile.maxHourlyUsd,
        maxRuntimeMinutes: profile.maxRuntimeMinutes,
      },
      recipePlan: recipePlan
        ? {
            id: recipePlan.id,
            label: recipePlan.label,
          }
        : null,
    },
  };
  let job: GpuJobRow;
  try {
    job = await insertGpuJob(jobValues);
  } catch (error) {
    if (videoTicket && (error as { code?: string } | null)?.code === '23505') {
      const existing = await getGpuJobForUser(pilot?.jobId || videoTicket.jobId, userId);
      if (existing) return publicJob(existing);
    }
    throw error;
  }

  const outputKey =
    profile.outputExtension
      ? userId +
        '/projects/' + (projectId || 'unfiled') +
        '/' + (threadId ? 'threads/' + threadId : 'shared') +
        '/gpu/' + input.workload + '/' +
        job.id + '.' + profile.outputExtension
      : null;

  const outputUrl = outputKey ? createR2StorageUrl(outputKey) : null;

  job = await updateGpuJob(job.id, {
    output_url: outputUrl,
    output_content_type: profile.outputContentType || null,
    metadata: {
      ...job.metadata,
      outputKey,
    },
  });

  const manifestUrl =
    baseUrl + '/api/gpu/manifest?jobId=' + encodeURIComponent(job.id);
  const callbackUrl = baseUrl + '/api/gpu/callback';
  const label = pilot ? 'nayla-pilot-' + job.id : 'nayla-gpu-' + input.workload + '-' + job.id.slice(0, 8);

  let rentedResource: { instance_id?: number; runpodPodId?: string; vultrInstanceId?: string } | undefined;
  let attemptedProvider = false;
  try {
    if (pilot) {
      // Recheck AFTER inserting the durable record: of concurrent pilots,
      // at least one sees the other's committed claim before contacting Vast.
      if (await countActiveGpuJobs() > 1) throw new Error('Hay otra reserva en curso. Esta prueba no se inició.');
      if (Math.round(((await usedBudgetPilotEstimateUsd(userId, job.id)) + pilot.reservedEstimateUsd) * 1000) > 1000) {
        throw new Error('Esta prueba supera el presupuesto acumulado de $1.');
      }
    }
    if (videoTicket && videoTicket.expiresAt <= Date.now()) {
      throw new Error('La cotización venció antes de alquilar. Vuelve a cotizar.');
    }
    attemptedProvider = true;
    const instance = await createVastInstance({
      offerId: Number(offer.id),
      image: workerImage,
      diskGb: profile.diskGb,
      label,
      onstart:
        input.workload === 'probe'
          ? buildProbeOnstart()
          : recipePlan
            ? buildRecipeBootstrap(recipePlan) + '\n' + buildWorkerOnstart()
            : buildWorkerOnstart(),
      env: {
        NAYLA_GPU_JOB_ID: job.id,
        NAYLA_GPU_MANIFEST_URL: manifestUrl,
        NAYLA_GPU_CALLBACK_URL: callbackUrl,
        NAYLA_GPU_CALLBACK_TOKEN: callbackToken,
      },
    });

    rentedResource = { instance_id: instance.instanceId };

    const bootingJob = await updateGpuJobIfStatus(job.id, 'renting', {
      instance_id: instance.instanceId,
      status: 'booting',
      started_at: new Date().toISOString(),
      metadata: {
        ...job.metadata,
        offer: {
          id: Number(offer.id),
          gpuName: offer.gpu_name || null,
          gpuRamMb: Number(offer.gpu_ram) || null,
          reliability: Number(offer.reliability) || null,
          inetDown: Number(offer.inet_down) || null,
        },
      },
    });

    if (bootingJob) {
      job = bootingJob;
      if (videoTicket) {
        // On-demand PUT documents no atomic ceiling. Persist the instance ID
        // first, then verify the reported rate before releasing the worker.
        const rented = await getVastInstance(instance.instanceId);
        const billedHour = Number(rented?.dph_total);
        if (!Number.isFinite(billedHour) || billedHour <= 0 || billedHour > videoTicket.maxHourly) {
          throw new Error('No se confirmó el precio aprobado de la GPU. Se activó la eliminación.');
        }
        const estimated = estimatedWorstCaseCost(billedHour, profile.maxRuntimeMinutes + policy.bootGraceMinutes, policy.safetyMultiplier);
        const confirmed = await updateGpuJobIfStatus(job.id, 'booting', {
          hourly_price: billedHour,
          estimated_max_cost: estimated,
          metadata: { ...job.metadata, allocationPriceVerified: true },
        });
        if (!confirmed) throw new Error('La reserva cambió antes de confirmar el precio.');
        job = confirmed;
      }
    } else {
      // El worker pudo terminar durante los pocos milisegundos entre crear la
      // instancia y guardar su ID. No revivimos el job: destruimos la GPU ya.
      await destroyComputeInstance({ ...job, instance_id: instance.instanceId });
      job = await updateGpuJob(job.id, {
        instance_id: instance.instanceId,
        destroyed_at: new Date().toISOString(),
      });
    }
  } catch (error) {
    if (rentedResource) {
      await cleanupFailedRental(job, rentedResource, error);
      throw error;
    }
    if (pilot && attemptedProvider) {
      const status = (error as { status?: number } | null)?.status;
      if (![400, 401, 403, 404, 410, 429].includes(status ?? 0)) {
        // An ambiguous transport/5xx result MAY have allocated. Block another
        // attempt and retain the exact operation label for reconciliation.
        await updateGpuJob(job.id, {
          status: 'cleanup_pending',
          lease_expires_at: new Date(Date.now() + 30_000).toISOString(),
          metadata: { ...job.metadata, pilotAllocationUnknown: true, pilotProviderLabel: label },
          error_message: 'No se pudo confirmar si Vast creó la instancia. No se intentará otra hasta verificarlo.',
        });
        throw new Error('No se pudo confirmar si la instancia existe. No se intentará otra hasta verificarlo.');
      }
    }
    await updateGpuJob(job.id, {
      status: 'failed',
      error_message: (
        error instanceof Error ? error.message : 'No se pudo crear la instancia GPU'
      ).slice(0, 2000),
      completed_at: new Date().toISOString(),
    }).catch(() => undefined);
    throw error;
  }

  return publicJob(job);
};


const startRunpodGpuJob = async ({
  userId,
  projectId,
  threadId,
  input,
  appBaseUrl,
  candidate,
}: {
  userId: string;
  projectId?: string;
  threadId?: string;
  input: GpuJobInput;
  appBaseUrl: string;
  candidate: ComputeCandidate;
}) => {
  const baseUrl = normalizeAppBaseUrl(appBaseUrl);
  const { profile, recipePlan, workerImage } = resolveGpuExecutionPlan(input);
  const policy = getGpuBudgetPolicy();

  if (!workerImage) {
    throw new Error(
      'La máquina para ' + input.workload +
      ' está preparada, pero falta configurar su imagen worker en Vercel. Nayla no rentará una GPU hasta tener un worker válido.'
    );
  }

  const hourlyPrice = candidate.hourlyPrice;
  const estimatedMaxCost = estimatedWorstCaseCost(
    hourlyPrice,
    profile.maxRuntimeMinutes + policy.bootGraceMinutes,
    policy.safetyMultiplier
  );

  if (hourlyPrice > profile.maxHourlyUsd) {
    throw new Error(
      'La GPU seleccionada supera el límite por hora configurado para este tipo de trabajo. No se reservó ninguna máquina.'
    );
  }
  if (estimatedMaxCost > policy.maxJobUsd) {
    throw new Error(
      'La GPU seleccionada supera el tope configurado por trabajo. No se reservó ninguna máquina.'
    );
  }
  if (candidate.balanceUsd - estimatedMaxCost < policy.minBalanceReserveUsd) {
    throw new Error(
      'Saldo protegido: la GPU seleccionada no entra dentro de la reserva mínima de Nayla Compute.'
    );
  }

  const callbackToken = randomBytes(32).toString('base64url');
  const leaseExpiresAt = new Date(
    Date.now() + (profile.maxRuntimeMinutes + policy.bootGraceMinutes) * 60_000
  );

  let job = await insertGpuJob({
    user_id: userId,
    project_id: projectId || null,
    thread_id: threadId || null,
    provider: 'runpod',
    workload: input.workload,
    status: 'renting',
    offer_id: null,
    gpu_name: candidate.gpuName,
    hourly_price: hourlyPrice,
    estimated_max_cost: estimatedMaxCost,
    balance_before: candidate.balanceUsd,
    lease_expires_at: leaseExpiresAt.toISOString(),
    callback_token_hash: tokenHash(callbackToken),
    metadata: {
      request: {
        recipe: input.recipe || 'default',
        prompt: input.prompt || null,
        inputUrls: input.inputUrls || [],
        options: input.options || {},
        computeSelectionId: input.computeSelectionId || null,
      },
      profile: {
        minGpuRamGb: profile.minGpuRamGb,
        diskGb: profile.diskGb,
        maxHourlyUsd: profile.maxHourlyUsd,
        maxRuntimeMinutes: profile.maxRuntimeMinutes,
      },
      recipePlan: recipePlan
        ? { id: recipePlan.id, label: recipePlan.label }
        : null,
      runpodGpuTypeId: candidate.backendId,
    },
  });

  const outputKey =
    profile.outputExtension
      ? userId +
        '/projects/' + (projectId || 'unfiled') +
        '/' + (threadId ? 'threads/' + threadId : 'shared') +
        '/gpu/' + input.workload + '/' +
        job.id + '.' + profile.outputExtension
      : null;

  job = await updateGpuJob(job.id, {
    output_url: outputKey ? createR2StorageUrl(outputKey) : null,
    output_content_type: profile.outputContentType || null,
    metadata: { ...job.metadata, outputKey },
  });

  const manifestUrl =
    baseUrl + '/api/gpu/manifest?jobId=' + encodeURIComponent(job.id);
  const callbackUrl = baseUrl + '/api/gpu/callback';
  const label = 'nayla-gpu-' + input.workload + '-' + job.id.slice(0, 8);
  const onstart =
    input.workload === 'probe'
      ? buildProbeOnstart()
      : recipePlan
        ? buildRecipeBootstrap(recipePlan) + '\n' + buildWorkerOnstart()
        : buildWorkerOnstart();

  let rentedResource: { instance_id?: number; runpodPodId?: string; vultrInstanceId?: string } | undefined;
  try {
    const pod = await createRunpodPod({
      gpuTypeId: candidate.backendId,
      imageName: workerImage,
      diskGb: profile.diskGb,
      name: label,
      onstart,
      env: {
        NAYLA_GPU_JOB_ID: job.id,
        NAYLA_GPU_MANIFEST_URL: manifestUrl,
        NAYLA_GPU_CALLBACK_URL: callbackUrl,
        NAYLA_GPU_CALLBACK_TOKEN: callbackToken,
      },
      terminateAfter: leaseExpiresAt,
    });

    rentedResource = { runpodPodId: pod.id };

    const actualHourly = Number(pod.costPerHr);
    if (
      Number.isFinite(actualHourly) &&
      actualHourly > hourlyPrice + 0.0001
    ) {
      throw new Error(
        'El precio de la GPU cambió antes de reservarla. Nayla canceló la operación para evitar un cargo distinto al confirmado.'
      );
    }

    const effectiveHourly =
      Number.isFinite(actualHourly) && actualHourly > 0
        ? actualHourly
        : hourlyPrice;
    const effectiveEstimate = estimatedWorstCaseCost(
      effectiveHourly,
      profile.maxRuntimeMinutes + policy.bootGraceMinutes,
      policy.safetyMultiplier
    );

    if (
      effectiveHourly > profile.maxHourlyUsd ||
      effectiveEstimate > policy.maxJobUsd
    ) {
      throw new Error(
        'La GPU cambió fuera de los límites de gasto antes de reservarla. Nayla canceló la operación.'
      );
    }

    const bootingJob = await updateGpuJobIfStatus(job.id, 'renting', {
      status: 'booting',
      started_at: new Date().toISOString(),
      hourly_price: effectiveHourly,
      estimated_max_cost: effectiveEstimate,
      metadata: {
        ...job.metadata,
        runpodPodId: pod.id,
        runpodRuntime: {
          desiredStatus: pod.desiredStatus || null,
          lastStatusChange: pod.lastStatusChange || null,
          checkedAt: new Date().toISOString(),
        },
      },
    });

    if (bootingJob) {
      job = bootingJob;
    } else {
      await destroyComputeInstance({ ...job, metadata: { ...job.metadata, runpodPodId: pod.id } });
      job = await updateGpuJob(job.id, {
        destroyed_at: new Date().toISOString(),
        metadata: { ...job.metadata, runpodPodId: pod.id },
      });
    }
  } catch (error) {
    if (rentedResource) {
      await cleanupFailedRental(job, rentedResource, error);
      throw error;
    }
    await updateGpuJob(job.id, {
      status: 'failed',
      error_message: (
        error instanceof Error ? error.message : 'No se pudo crear la GPU'
      ).slice(0, 2000),
      completed_at: new Date().toISOString(),
    }).catch(() => undefined);
    throw error;
  }

  return publicJob(job);
};


const startVultrGpuJob = async ({
  userId,
  projectId,
  threadId,
  input,
  appBaseUrl,
  candidate,
}: {
  userId: string;
  projectId?: string;
  threadId?: string;
  input: GpuJobInput;
  appBaseUrl: string;
  candidate: ComputeCandidate;
}) => {
  const baseUrl = normalizeAppBaseUrl(appBaseUrl);
  const { profile, recipePlan, workerImage } = resolveGpuExecutionPlan(input);
  const policy = getGpuBudgetPolicy();

  if (!workerImage) {
    throw new Error(
      'La máquina para ' + input.workload +
      ' está preparada, pero falta configurar su imagen worker en Vercel.'
    );
  }

  const target = parseVultrCandidateId(candidate.backendId);
  if (!target) {
    throw new Error('La GPU seleccionada ya no tiene una ubicación válida.');
  }

  const hourlyPrice = candidate.hourlyPrice;
  const billedRuntimeMinutes = Math.max(
    profile.maxRuntimeMinutes + policy.bootGraceMinutes,
    Number(candidate.billingMinimumMinutes || 0)
  );
  const estimatedMaxCost = estimatedWorstCaseCost(
    hourlyPrice,
    billedRuntimeMinutes,
    policy.safetyMultiplier
  );

  if (hourlyPrice > profile.maxHourlyUsd) {
    throw new Error(
      'La GPU seleccionada supera el límite por hora configurado para este tipo de trabajo.'
    );
  }
  if (estimatedMaxCost > policy.maxJobUsd) {
    throw new Error(
      'La GPU seleccionada supera el tope configurado por trabajo.'
    );
  }
  if (candidate.balanceUsd - estimatedMaxCost < policy.minBalanceReserveUsd) {
    throw new Error(
      'Saldo protegido: la GPU seleccionada no entra dentro de la reserva mínima de Nayla Compute.'
    );
  }

  const callbackToken = randomBytes(32).toString('base64url');
  const leaseExpiresAt = new Date(
    Date.now() + (profile.maxRuntimeMinutes + policy.bootGraceMinutes) * 60_000
  );

  let job = await insertGpuJob({
    user_id: userId,
    project_id: projectId || null,
    thread_id: threadId || null,
    provider: 'vultr',
    workload: input.workload,
    status: 'renting',
    offer_id: null,
    gpu_name: candidate.gpuName,
    hourly_price: hourlyPrice,
    estimated_max_cost: estimatedMaxCost,
    balance_before: candidate.balanceUsd,
    lease_expires_at: leaseExpiresAt.toISOString(),
    callback_token_hash: tokenHash(callbackToken),
    metadata: {
      request: {
        recipe: input.recipe || 'default',
        prompt: input.prompt || null,
        inputUrls: input.inputUrls || [],
        options: input.options || {},
        computeSelectionId: input.computeSelectionId || null,
      },
      profile: {
        minGpuRamGb: profile.minGpuRamGb,
        diskGb: profile.diskGb,
        maxHourlyUsd: profile.maxHourlyUsd,
        maxRuntimeMinutes: profile.maxRuntimeMinutes,
      },
      recipePlan: recipePlan
        ? { id: recipePlan.id, label: recipePlan.label }
        : null,
      vultrPlanId: target.planId,
      vultrRegionId: target.regionId,
      regionLabel: candidate.regionLabel || null,
      billingMinimumMinutes: Number(candidate.billingMinimumMinutes || 60),
      includedStorageGb: candidate.includedStorageGb || null,
      includedBandwidthGb: candidate.includedBandwidthGb || null,
      linkSpeedMbps: candidate.linkSpeedMbps || null,
    },
  });

  const outputKey =
    profile.outputExtension
      ? userId +
        '/projects/' + (projectId || 'unfiled') +
        '/' + (threadId ? 'threads/' + threadId : 'shared') +
        '/gpu/' + input.workload + '/' +
        job.id + '.' + profile.outputExtension
      : null;

  job = await updateGpuJob(job.id, {
    output_url: outputKey ? createR2StorageUrl(outputKey) : null,
    output_content_type: profile.outputContentType || null,
    metadata: { ...job.metadata, outputKey },
  });

  const manifestUrl =
    baseUrl + '/api/gpu/manifest?jobId=' + encodeURIComponent(job.id);
  const callbackUrl = baseUrl + '/api/gpu/callback';
  const label = 'nayla-gpu-' + input.workload + '-' + job.id.slice(0, 8);
  const onstart =
    input.workload === 'probe'
      ? buildProbeOnstart()
      : recipePlan
        ? buildRecipeBootstrap(recipePlan) + '\n' + buildWorkerOnstart()
        : buildWorkerOnstart();

  const userData = buildVultrWorkerUserData({
    imageName: workerImage,
    onstart,
    env: {
      NAYLA_GPU_JOB_ID: job.id,
      NAYLA_GPU_MANIFEST_URL: manifestUrl,
      NAYLA_GPU_CALLBACK_URL: callbackUrl,
      NAYLA_GPU_CALLBACK_TOKEN: callbackToken,
    },
  });

  let rentedResource: { instance_id?: number; runpodPodId?: string; vultrInstanceId?: string } | undefined;
  try {
    const instance = await createVultrGpuInstance({
      planId: target.planId,
      regionId: target.regionId,
      label,
      userData,
    });

    rentedResource = { vultrInstanceId: instance.id };

    const bootingJob = await updateGpuJobIfStatus(job.id, 'renting', {
      status: 'booting',
      started_at: new Date().toISOString(),
      metadata: {
        ...job.metadata,
        vultrInstanceId: instance.id,
        vultrRuntime: {
          status: instance.status || null,
          powerStatus: instance.power_status || null,
          serverStatus: instance.server_status || null,
          checkedAt: new Date().toISOString(),
        },
      },
    });

    if (bootingJob) {
      job = bootingJob;
    } else {
      await destroyComputeInstance({ ...job, metadata: { ...job.metadata, vultrInstanceId: instance.id } });
      job = await updateGpuJob(job.id, {
        destroyed_at: new Date().toISOString(),
        metadata: { ...job.metadata, vultrInstanceId: instance.id },
      });
    }
  } catch (error) {
    if (rentedResource) {
      await cleanupFailedRental(job, rentedResource, error);
      throw error;
    }
    await updateGpuJob(job.id, {
      status: 'failed',
      error_message: (
        error instanceof Error ? error.message : 'No se pudo crear la GPU'
      ).slice(0, 2000),
      completed_at: new Date().toISOString(),
    }).catch(() => undefined);
    throw error;
  }

  return publicJob(job);
};

export const startComputeGpuJob = async ({
  userId,
  projectId,
  threadId,
  input,
  appBaseUrl,
}: {
  userId: string;
  projectId?: string;
  threadId?: string;
  input: GpuJobInput;
  appBaseUrl: string;
}) => {
  const { profile, workerImage } = resolveGpuExecutionPlan(input);
  if (isGpuVideoRecipe(input.recipe) && !input.computeSelectionId) {
    throw new Error('Primero confirma una cotización GPU.');
  }
  const policy = getGpuBudgetPolicy();

  if (!workerImage) {
    throw new Error(
      'Esta capacidad todavía no tiene un worker GPU compatible configurado.'
    );
  }

  const videoTicket = isGpuVideoRecipe(input.recipe)
    ? openVastVideoQuote(input.computeSelectionId || '', vastVideoQuoteScope(input, { userId, projectId, threadId }, profile, policy))
    : null;
  if (videoTicket) {
    const existing = await getGpuJobForUser(videoTicket.jobId, userId);
    if (existing) return publicJob(existing);
  }

  await cleanupExpiredComputeJobs().catch((error) => {
    console.warn('[gpu] No se pudo completar la limpieza preventiva:', error);
  });

  const activeJobs = await countActiveGpuJobs();
  if (activeJobs >= policy.maxConcurrentJobs) {
    throw new Error(
      'Ya existe un trabajo GPU activo. Nayla espera a que termine antes de reservar otra tarjeta.'
    );
  }

  if (videoTicket) {
    if (!profile.backends?.includes('vast')) throw new Error('La GPU no corresponde al motor de video.');
    // A provider-side ID filter can omit offers returned by the standard search.
    // In either response, accept only the authenticated ID, hardware and rate.
    const account = await getVastAccountSummary();
    const { offer: exact, diagnostic } = await inspectVastVideoOffer(profile, policy, videoTicket);
    if (!exact) {
      throw new Error(diagnostic.reason + ' [' + diagnostic.code + ']');
    }
    return startVastGpuJob({
      userId, projectId, threadId, input, appBaseUrl,
      candidate: {
        backend: 'vast', backendId: String(exact.id), gpuName: String(exact.gpu_name || 'GPU'),
        hourlyPrice: Number(exact.dph_total), balanceUsd: account.balance, raw: exact,
      },
    });
  }

  const catalog = await getComputeCatalog({
    profile,
    minReliability: policy.offerReliabilityMin,
  });

  const estimatedFor = (candidate: ComputeCandidate) =>
    estimatedWorstCaseCost(
      candidate.hourlyPrice,
      Math.max(
        profile.maxRuntimeMinutes + policy.bootGraceMinutes,
        Number(candidate.billingMinimumMinutes || 0)
      ),
      policy.safetyMultiplier
    );

  const isAllowed = (candidate: ComputeCandidate) => {
    const estimate = estimatedFor(candidate);
    return (
      Number.isFinite(candidate.hourlyPrice) && candidate.hourlyPrice > 0 &&
      candidate.hourlyPrice <= profile.maxHourlyUsd &&
      estimate <= (profile.maxJobUsd ?? policy.maxJobUsd) &&
      candidate.balanceUsd - estimate >= policy.minBalanceReserveUsd
    );
  };

  const selected = input.computeSelectionId
    ? findComputeTargetBySelectionId(catalog.candidates, input.computeSelectionId, computeSelectionScope(input, profile, policy))
    : catalog.candidates.find(isAllowed) || null;

  if (!selected) {
    throw new Error(
      input.computeSelectionId
        ? 'La GPU seleccionada ya no está disponible. Vuelve a cotizar y elige otra tarjeta.'
        : 'No encontré una GPU compatible dentro de los límites actuales de Nayla Compute.'
    );
  }

  if (!isAllowed(selected)) {
    throw new Error(
      'La GPU seleccionada ya no entra dentro de los límites protegidos de Nayla Compute.'
    );
  }

  const exactSelectionId = createComputeTargetSelectionId(selected, computeSelectionScope(input, profile, policy));
  const exactInput: GpuJobInput = {
    ...input,
    computeSelectionId: exactSelectionId,
  };

  if (selected.backend === 'vast') {
    return startVastGpuJob({
      userId,
      projectId,
      threadId,
      input: exactInput,
      appBaseUrl,
      candidate: selected,
    });
  }

  if (selected.backend === 'vultr') {
    return startVultrGpuJob({
      userId,
      projectId,
      threadId,
      input: exactInput,
      appBaseUrl,
      candidate: selected,
    });
  }

  return startRunpodGpuJob({
    userId,
    projectId,
    threadId,
    input: exactInput,
    appBaseUrl,
    candidate: selected,
  });
};

export const getGpuManifest = async ({
  jobId,
  token,
}: {
  jobId: string;
  token: string;
}) => {
  let job = await getGpuJob(jobId);
  if (!job || !job.callback_token_hash) {
    throw new Error('Trabajo GPU no encontrado.');
  }

  const actual = Buffer.from(tokenHash(token), 'hex');
  const expected = Buffer.from(job.callback_token_hash, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new Error('Token GPU inválido.');
  }

  if (shouldStopGpuManifest({
    status: job.status,
    destroyedAt: job.destroyed_at,
    cancelRequested: Boolean(job.metadata?.cancelRequested),
  })) return { action: 'stop' };

  const session = getVideoSession(job);
  if (session) {
    if (!job.destroyed_at && Date.parse(job.lease_expires_at || '') <= Date.now()) { await cleanupExpiredComputeJobs(); return { action: 'stop' }; }
    if (job.destroyed_at || job.metadata.cancelRequested || ['completed', 'failed', 'expired', 'cleanup_pending'].includes(job.status)) return { action: 'stop' };
    if (job.metadata?.allocationPriceVerified === false || session.phase === 'idle' || session.phase === 'finalizing') return { action: 'wait', deadline: session.hardDeadline };
    if (session.phase === 'queued') {
      const claimed = await updateVideoSession(job, { status: 'processing', metadata: { ...job.metadata, videoSession: { ...session, phase: 'generating' } } });
      if (!claimed) return { action: 'wait', deadline: session.hardDeadline };
      job = claimed;
    }
  }

  if (
    job.lease_expires_at &&
    new Date(job.lease_expires_at).getTime() < Date.now()
  ) {
    throw new Error('El lease GPU ya expiró.');
  }

  const profile = getGpuProfile(job.workload as GpuWorkload);
  const outputKey = job.metadata?.outputKey as string | null | undefined;
  const outputUpload =
    outputKey && profile.outputContentType
      ? createR2PresignedPutUrl({
          key: outputKey,
          contentType: profile.outputContentType,
          expiresIn: 3600,
        })
      : null;

  if (!session && ['renting', 'booting', 'running'].includes(job.status)) {
    const claimed = await updateGpuJobIfStatus(job.id, job.status, { status: 'processing' });
    if (!claimed) {
      const latest = await getGpuJob(job.id);
      if (!latest || shouldStopGpuManifest({
        status: latest.status,
        destroyedAt: latest.destroyed_at,
        cancelRequested: Boolean(latest.metadata?.cancelRequested),
      })) return { action: 'stop' };
    } else {
      job = claimed;
    }
  }

  const latest = await getGpuJob(job.id);
  if (!latest || shouldStopGpuManifest({
    status: latest.status,
    destroyedAt: latest.destroyed_at,
    cancelRequested: Boolean(latest.metadata?.cancelRequested),
  })) return { action: 'stop' };
  job = latest;

  return {
    action: 'generate',
    generationId: session?.generationId,
    jobId: job.id,
    workload: job.workload,
    recipe: job.metadata?.request?.recipe || 'default',
    prompt: job.metadata?.request?.prompt || null,
    inputUrls: job.metadata?.request?.inputUrls || [],
    options: job.metadata?.request?.options || {},
    budgetPilot: job.metadata?.budgetPilot === true,
    deadline: job.lease_expires_at,
    output: outputUpload
      ? {
          uploadUrl: outputUpload.uploadUrl,
          publicUrl: createR2PresignedGetUrl({
            key: outputUpload.key,
            expiresIn: 3600,
          }).url,
          contentType: outputUpload.contentType,
          key: outputUpload.key,
        }
      : null,
  };
};

export const cancelGpuJobForUser = async ({
  jobId,
  userId,
}: {
  jobId: string;
  userId: string;
}) => {
  const job = await getGpuJobForUser(jobId, userId);
  if (!job) throw new Error('Trabajo GPU no encontrado.');
  if (['completed', 'failed', 'expired', 'cancelled'].includes(job.status)) return publicJob(job);
  if (job.status === 'cleanup_pending' && job.metadata?.cancelRequested) return publicJob(job);

  const claimed = await updateGpuJobIfStatus(job.id, job.status, {
    status: 'cleanup_pending',
    error_message: 'Cancelación solicitada. Nayla está destruyendo la GPU temporal…',
    lease_expires_at: new Date(Date.now() + 60_000).toISOString(),
    metadata: {
      ...job.metadata,
      cancelRequested: true,
      terminalStatus: 'cancelled',
      progress: {
        ...(job.metadata?.progress || {}),
        stage: 'Cancelando y destruyendo la GPU',
        updatedAt: new Date().toISOString(),
      },
    },
  });
  if (!claimed) {
    const latest = await getGpuJobForUser(jobId, userId);
    if (!latest) throw new Error('Trabajo GPU no encontrado.');
    return publicJob(latest);
  }

  const markCancelled = async (row: GpuJobRow) => {
    const now = new Date();
    const cancelled = await updateGpuJobIfStatus(row.id, 'cleanup_pending', {
      status: 'cancelled',
      error_message: null,
      completed_at: now.toISOString(),
      destroyed_at: now.toISOString(),
      runtime_cost_estimate: computeRuntimeCost(row, now),
    });
    return publicJob(cancelled || (await getGpuJobForUser(jobId, userId)) || row);
  };

  if (!hasComputeInstance(claimed)) return markCancelled(claimed);
  try {
    await destroyComputeInstance(claimed);
    return markCancelled(claimed);
  } catch (error) {
    const pending = await updateGpuJob(claimed.id, {
      status: 'cleanup_pending',
      error_message: (
        error instanceof Error
          ? 'No se pudo confirmar la destrucción. Se reintentará automáticamente: ' + error.message
          : 'No se pudo confirmar la destrucción. Se reintentará automáticamente.'
      ).slice(0, 2000),
      lease_expires_at: new Date(Date.now() - 1000).toISOString(),
      metadata: { ...claimed.metadata, cancelRequested: true, terminalStatus: 'cancelled' },
    });
    return publicJob(pending);
  }
};

export const finishGpuJob = async ({
  jobId,
  token,
  status,
  error,
  metadata,
}: {
  jobId: string;
  token: string;
  status: 'completed' | 'failed';
  error?: string | null;
  metadata?: Record<string, unknown>;
}) => {
  let job = await getGpuJob(jobId);
  if (!job || !job.callback_token_hash) {
    throw new Error('Trabajo GPU no encontrado.');
  }

  const actual = Buffer.from(tokenHash(token), 'hex');
  const expected = Buffer.from(job.callback_token_hash, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new Error('Token GPU inválido.');
  }

  if (job.metadata?.cancelRequested || ['completed', 'failed', 'expired', 'cancelled', 'cleanup_pending'].includes(job.status)) {
    return publicJob(job);
  }

  const videoSession = getVideoSession(job);
  if (videoSession) {
    if ((status === 'completed' || metadata?.generationId) && metadata?.generationId !== videoSession.generationId) return publicJob(job);
    if (!['generating', 'queued'].includes(videoSession.phase)) return publicJob(job);
    const claimed = await updateVideoSession(job, { metadata: { ...job.metadata, videoSession: { ...videoSession, phase: 'finalizing' } } });
    if (!claimed) return publicJob((await getGpuJob(job.id)) || job);
    job = claimed;
  }

  const now = new Date();
  let finalStatus: 'completed' | 'failed' = status;
  let finalError = error?.slice(0, 2000) || null;
  let galleryItemId: string | null = job.gallery_item_id;
  const workload = job.workload as GpuWorkload;
  const outputKey = job.metadata?.outputKey as string | null | undefined;

  try {
    if (status === 'completed' && workload !== 'probe') {
      if (!outputKey || !job.output_url) {
        throw new Error('El trabajo GPU terminó sin una salida R2 preparada.');
      }

      const head = await headR2Object(outputKey);
      const galleryType = workloadToGalleryType(workload);
      if (!galleryType) {
        throw new Error('Tipo de salida GPU no soportado.');
      }

      const supabase = getGpuSupabaseAdmin();
      const prefix = workloadLabelPrefix(workload);
      let countQuery = supabase
        .from('galeria_multimedia')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', job.user_id)
        .eq('tipo', galleryType);
      if (job.project_id) countQuery = countQuery.eq('project_id', job.project_id);
      const { count, error: countError } = await countQuery;
      if (countError) throw countError;

      const requestedModelName = (
        job.metadata?.request?.options as Record<string, unknown> | undefined
      )?.modelName;
      const cleanModelName =
        typeof requestedModelName === 'string'
          ? requestedModelName.trim().replace(/[\\/\\\\]/g, '').slice(0, 80)
          : '';
      const galleryItem = {
        id: randomUUID(),
        user_id: job.user_id,
        project_id: job.project_id,
        thread_id: job.thread_id,
        url: createR2StorageUrl(outputKey),
        r2_key: outputKey,
        privacy: 'private',
        tipo: galleryType,
        nombre:
          workload === '3d' && cleanModelName
            ? cleanModelName.replace(/\\.glb$/i, '') + '.glb'
            : 'Nayla GPU ' + workload + ' ' + job.id.slice(0, 8) + '.' +
              (getGpuProfile(workload).outputExtension || 'bin'),
        creado_en: now.toISOString(),
        esOverlay: false,
        etiqueta: prefix + ((count || 0) + 1),
        fuente: 'nayla-compute',
        metadata: {
          sourceProvider: 'nayla-compute',
          gpuJobId: job.id,
          gpuName: job.gpu_name,
          recipe: job.metadata?.request?.recipe || 'default',
          contentType: head.contentType || job.output_content_type,
          contentLength: head.contentLength || null,
          workerMetadata: metadata || {},
        },
      };

      const { data: inserted, error: insertError } = await supabase
        .from('galeria_multimedia')
        .insert(galleryItem)
        .select('id')
        .single();
      if (insertError) throw insertError;
      galleryItemId = inserted.id as string;
    }
  } catch (outputError) {
    finalStatus = 'failed';
    finalError = (
      outputError instanceof Error ? outputError.message : 'Salida GPU inválida'
    ).slice(0, 2000);
  }

  const runtimeCost = computeRuntimeCost(job, now);

  if (videoSession) {
    const idleUntil = new Date(Math.min(Date.now() + VIDEO_IDLE_MS, Date.parse(videoSession.hardDeadline))).toISOString();
    const keepWarm = finalStatus === 'completed' && !job.metadata?.budgetPilot && Date.parse(idleUntil) > Date.now();
    const saved = await updateVideoSession(job, {
      status: keepWarm ? 'processing' : 'cleanup_pending',
      error_message: finalStatus === 'failed' ? finalError || 'El worker GPU falló.' : null,
      gallery_item_id: galleryItemId, runtime_cost_estimate: runtimeCost, completed_at: now.toISOString(),
      lease_expires_at: keepWarm ? idleUntil : new Date(Date.now() - 1000).toISOString(),
      metadata: { ...job.metadata, callbackMetadata: metadata || {}, terminalStatus: finalStatus,
        videoSession: { ...videoSession, phase: keepWarm ? 'idle' : 'closing', idleUntil, clips: videoSession.clips + (finalStatus === 'completed' ? 1 : 0) } },
    });
    if (!saved) return publicJob((await getGpuJob(job.id)) || job);
    if (!keepWarm) { await cleanupExpiredComputeJobs(); return publicJob((await getGpuJob(job.id)) || saved); }
    return publicJob(saved);
  }

  const finalized = await updateGpuJobIfStatus(job.id, job.status, {
    status: finalStatus,
    error_message:
      finalStatus === 'failed' ? finalError || 'El worker GPU falló.' : null,
    gallery_item_id: galleryItemId,
    runtime_cost_estimate: runtimeCost,
    completed_at: now.toISOString(),
    metadata: {
      ...job.metadata,
      callbackMetadata: metadata || {},
      progress: finalStatus === 'completed'
        ? { percent: 100, stage: 'Modelo guardado en Cloudflare R2', updatedAt: now.toISOString() }
        : job.metadata?.progress,
    },
  });
  if (!finalized) return publicJob((await getGpuJob(job.id)) || job);
  job = finalized;

  if (hasComputeInstance(job)) {
    try {
      await destroyComputeInstance(job);
      job = await updateGpuJob(job.id, {
        destroyed_at: new Date().toISOString(),
      });
    } catch (destroyError) {
      job = await updateGpuJob(job.id, {
        status: 'cleanup_pending',
        error_message:
          finalStatus === 'completed'
            ? 'La salida terminó, pero la GPU quedó pendiente de destrucción automática.'
            : (job.error_message || 'El trabajo falló y la GPU quedó pendiente de destrucción automática.'),
        lease_expires_at: new Date(Date.now() - 1000).toISOString(),
        metadata: {
          ...job.metadata,
          terminalStatus: finalStatus,
        },
      });
      console.error('[gpu] Error destruyendo instancia tras callback:', destroyError);
    }
  }

  return publicJob(job);
};

const hasStartupError = (value: unknown) => {
  if (typeof value !== 'string' || !value.trim()) return false;
  const normalized = value.toLowerCase();
  return [
    'error',
    'failed',
    'failure',
    'exception',
    'traceback',
    'oci runtime',
    'permission denied',
  ].some((token) => normalized.includes(token));
};

const videoBootStatus = new Map<number, {
  until: number;
  value: Promise<{ percent: number; stage: string }>;
}>();

function checkVastVideoBoot(instanceId: number) {
  const now = Date.now();
  const cached = videoBootStatus.get(instanceId);
  if (cached && cached.until > now) return cached.value;
  if (videoBootStatus.size >= 64) {
    const oldest = videoBootStatus.keys().next().value;
    if (oldest !== undefined) videoBootStatus.delete(oldest);
  }
  const value = getVastInstance(instanceId, 4_000).then((instance) => {
    if (!instance) return { percent: 1, stage: 'Vast aún no muestra la instancia asignada' };
    const status = String(instance.actual_status || '').toLowerCase();
    const intended = String(instance.intended_status || '').toLowerCase();
    const next = String(instance.next_state || '').toLowerCase();
    const stopped = ['offline', 'exited', 'stopped', 'terminated', 'destroyed'];
    if ([status, intended, next].some((state) => stopped.includes(state))) {
      return { percent: 1, stage: 'Vast indica que la máquina se detuvo o no pudo arrancar' };
    }
    // Prefer actual state over a possibly stale message about pulling the image.
    if (status === 'running') return { percent: 5, stage: 'Máquina en marcha, esperando al motor de video' };
    const message = String(instance.status_msg || '').toLowerCase();
    if (hasStartupError(message)) {
      return { percent: 1, stage: 'Vast reporta un problema al iniciar la máquina' };
    }
    if (status === 'loading' || /pulling|downloading|extracting/.test(message)) {
      const count = /\b(100|[1-9]?\d)\s*%/.exec(message)?.[1];
      return { percent: 3, stage: count
        ? `Vast está preparando el contenedor (proveedor: ${count}%)`
        : 'Vast está preparando el contenedor y todavía no ha iniciado el motor' };
    }
    return { percent: 2, stage: 'Vast está aprovisionando la máquina' };
  }).catch(() => ({ percent: 1, stage: 'Aún no se pudo consultar el arranque en Vast' }));
  videoBootStatus.set(instanceId, { until: now + 20_000, value });
  return value;
}

export const getGpuJobStatusForUser = async ({
  jobId,
  userId,
}: {
  jobId: string;
  userId: string;
}) => {
  let job = await getGpuJobForUser(jobId, userId);
  if (!job) return null;

  if (getVideoSession(job)) {
    if (!job.destroyed_at && Date.parse(job.lease_expires_at || '') <= Date.now()) { await cleanupExpiredComputeJobs(); job = (await getGpuJobForUser(jobId, userId)) || job; }
    if (job.provider === 'vast' && job.status === 'booting' && job.instance_id &&
        !job.destroyed_at && !job.metadata?.progress && !job.metadata?.cancelRequested) {
      const [projected, stage] = await Promise.all([publicJob(job), checkVastVideoBoot(job.instance_id)]);
      return { ...projected, progress: stage };
    }
    return publicJob(job);
  }

  const terminal = ['completed', 'failed', 'expired'];
  if (terminal.includes(job.status) || !hasComputeInstance(job)) {
    return publicJob(job);
  }

  if (job.provider === 'runpod') {
    const podId = getRunpodPodId(job);
    if (!podId) return publicJob(job);

    try {
      const pod = await getRunpodPod(podId);
      const latest = await getGpuJobForUser(jobId, userId);
      if (!latest) return null;
      job = latest;

      if (terminal.includes(job.status)) {
        return publicJob(job);
      }

      if (!pod) {
        const now = new Date();
        job = await updateGpuJob(job.id, {
          status: 'failed',
          error_message:
            'Nayla Compute dejó de reportar la instancia antes de completar el trabajo.',
          completed_at: now.toISOString(),
          destroyed_at: now.toISOString(),
          runtime_cost_estimate: computeRuntimeCost(job, now),
        });
        return publicJob(job);
      }

      const desiredStatus = String(pod.desiredStatus || 'unknown').toUpperCase();
      const runtimeMetadata = {
        ...job.metadata,
        runpodRuntime: {
          desiredStatus,
          lastStatusChange: pod.lastStatusChange || null,
          checkedAt: new Date().toISOString(),
        },
      };

      const stopped = ['EXITED', 'DEAD', 'TERMINATED', 'STOPPED'].includes(
        desiredStatus
      );

      if (stopped) {
        // A stopped pod can still bill its local storage. Keep the ID until
        // termination is followed by a successful absence check.
        await cleanupFailedRental(job, { runpodPodId: podId }, new Error(
          'La GPU terminó antes de que el worker confirmara el resultado.',
        ));
        return publicJob((await getGpuJobForUser(jobId, userId)) || job);
      }

      if (
        desiredStatus === 'RUNNING' &&
        (job.status === 'renting' || job.status === 'booting')
      ) {
        const updated = await updateGpuJobIfStatus(job.id, job.status, {
          status: 'running',
          metadata: runtimeMetadata,
        });
        if (updated) job = updated;
        return publicJob(job);
      }

      job = await updateGpuJob(job.id, {
        metadata: runtimeMetadata,
      });
    } catch (error) {
      console.warn('[gpu] No se pudo reconciliar una instancia Nayla Compute:', error);
    }

    return publicJob(job);
  }

  if (job.provider === 'vultr') {
    const instanceId = getVultrInstanceId(job);
    if (!instanceId) return publicJob(job);

    try {
      const instance = await getVultrInstance(instanceId);
      const latest = await getGpuJobForUser(jobId, userId);
      if (!latest) return null;
      job = latest;

      if (terminal.includes(job.status)) {
        return publicJob(job);
      }

      if (!instance) {
        const now = new Date();
        job = await updateGpuJob(job.id, {
          status: 'failed',
          error_message:
            'Nayla Compute dejó de reportar la instancia antes de completar el trabajo.',
          completed_at: now.toISOString(),
          destroyed_at: now.toISOString(),
          runtime_cost_estimate: computeRuntimeCost(job, now),
        });
        return publicJob(job);
      }

      const status = String(instance.status || 'unknown').toLowerCase();
      const powerStatus = String(instance.power_status || 'unknown').toLowerCase();
      const serverStatus = String(instance.server_status || 'unknown').toLowerCase();
      const runtimeMetadata = {
        ...job.metadata,
        vultrRuntime: {
          status,
          powerStatus,
          serverStatus,
          mainIp: instance.main_ip || null,
          checkedAt: new Date().toISOString(),
        },
      };

      const stopped =
        ['stopped', 'suspended', 'terminated', 'destroyed'].includes(status) ||
        ['stopped', 'off'].includes(powerStatus);

      if (stopped) {
        const now = new Date();
        let destroyedAt: string | null = null;
        try {
          await destroyComputeInstance(job);
          destroyedAt = new Date().toISOString();
        } catch (destroyError) {
          console.error('[gpu] No se pudo destruir una GPU detenida:', destroyError);
        }

        job = await updateGpuJob(job.id, {
          status: destroyedAt ? 'failed' : 'cleanup_pending',
          error_message:
            'La GPU terminó antes de que el worker confirmara el resultado. Nayla activó la limpieza.',
          completed_at: now.toISOString(),
          destroyed_at: destroyedAt,
          runtime_cost_estimate: computeRuntimeCost(job, now),
          lease_expires_at: destroyedAt
            ? job.lease_expires_at
            : new Date(Date.now() - 1000).toISOString(),
          metadata: {
            ...runtimeMetadata,
            terminalStatus: 'failed',
          },
        });
        return publicJob(job);
      }

      if (
        status === 'active' &&
        (powerStatus === 'running' || serverStatus === 'ok') &&
        (job.status === 'renting' || job.status === 'booting')
      ) {
        const updated = await updateGpuJobIfStatus(job.id, job.status, {
          status: 'running',
          metadata: runtimeMetadata,
        });
        if (updated) job = updated;
        return publicJob(job);
      }

      job = await updateGpuJob(job.id, {
        metadata: runtimeMetadata,
      });
    } catch (error) {
      console.warn('[gpu] No se pudo reconciliar una instancia Nayla Compute:', error);
    }

    return publicJob(job);
  }

  try {
    const instance = job.instance_id
      ? await getVastInstance(job.instance_id)
      : null;
    const latest = await getGpuJobForUser(jobId, userId);
    if (!latest) return null;
    job = latest;

    if (terminal.includes(job.status)) {
      return publicJob(job);
    }

    if (!instance) {
      const now = new Date();
      job = await updateGpuJob(job.id, {
        status: 'failed',
        error_message:
          'Nayla Compute dejó de reportar la instancia antes de completar el trabajo.',
        completed_at: now.toISOString(),
        destroyed_at: now.toISOString(),
        runtime_cost_estimate: computeRuntimeCost(job, now),
      });
      return publicJob(job);
    }

    const actualStatus =
      typeof instance.actual_status === 'string'
        ? instance.actual_status
        : 'unknown';
    const intendedStatus =
      typeof instance.intended_status === 'string'
        ? instance.intended_status
        : 'unknown';
    const statusMessage =
      typeof instance.status_msg === 'string'
        ? instance.status_msg.trim().slice(0, 1000)
        : '';

    const runtimeMetadata = {
      ...job.metadata,
      vastRuntime: {
        actualStatus,
        intendedStatus,
        statusMessage: statusMessage || null,
        checkedAt: new Date().toISOString(),
      },
    };

    const stopped =
      ['offline', 'stopped', 'exited', 'destroyed', 'terminated'].includes(actualStatus) ||
      ['offline', 'stopped', 'exited', 'destroyed', 'terminated'].includes(intendedStatus);

    if (hasStartupError(statusMessage) || stopped) {
      const now = new Date();
      let destroyedAt: string | null = null;
      try {
        await destroyComputeInstance(job);
        destroyedAt = new Date().toISOString();
      } catch (destroyError) {
        console.error(
          '[gpu] No se pudo destruir la instancia tras fallo de arranque:',
          destroyError
        );
      }

      job = await updateGpuJob(job.id, {
        status: destroyedAt ? 'failed' : 'cleanup_pending',
        error_message:
          statusMessage ||
          'La instancia no alcanzó un estado ejecutable y Nayla activó la limpieza.',
        completed_at: now.toISOString(),
        destroyed_at: destroyedAt,
        runtime_cost_estimate: computeRuntimeCost(job, now),
        lease_expires_at: destroyedAt
          ? job.lease_expires_at
          : new Date(Date.now() - 1000).toISOString(),
        metadata: {
          ...runtimeMetadata,
          terminalStatus: 'failed',
        },
      });
      return publicJob(job);
    }

    if (
      actualStatus === 'running' &&
      intendedStatus === 'running' &&
      (job.status === 'renting' || job.status === 'booting')
    ) {
      const updated = await updateGpuJobIfStatus(job.id, job.status, {
        status: 'running',
        metadata: runtimeMetadata,
      });
      if (updated) job = updated;
      return publicJob(job);
    }

    job = await updateGpuJob(job.id, {
      metadata: runtimeMetadata,
    });
  } catch (error) {
    console.warn('[gpu] No se pudo reconciliar el estado de Nayla Compute:', error);
  }

  return publicJob(job);
};

