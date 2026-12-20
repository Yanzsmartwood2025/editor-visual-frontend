import type { GpuProfile } from './profiles';
import { checkConcertTemplate, templateLookupPath, type TemplatePreflight } from './concertTemplatePreflight.mjs';

const VAST_BASE_URL =
  process.env.VAST_API_BASE_URL?.trim().replace(/\/$/, '') ||
  'https://console.vast.ai/api/v0';

export type VastOffer = {
  id: number;
  gpu_name?: string;
  gpu_ram?: number;
  dph_total?: number;
  reliability?: number;
  inet_down?: number;
  disk_space?: number;
  num_gpus?: number;
  [key: string]: unknown;
};

const getVastApiKey = () => {
  const apiKey = process.env.VAST_API_KEY?.trim();
  if (!apiKey) throw new Error('VAST_API_KEY no está configurada en Vercel.');
  return apiKey;
};

const vastRequest = async <T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 20_000
): Promise<T> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${VAST_BASE_URL}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${getVastApiKey()}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      signal: controller.signal,
    });

    const raw = await response.text();
    let payload: any = {};
    if (raw) {
      try {
        payload = JSON.parse(raw);
      } catch {
        payload = { message: raw.slice(0, 500) };
      }
    }

    if (!response.ok) {
      const detail =
        payload?.msg ||
        payload?.message ||
        payload?.error ||
        `HTTP ${response.status}`;
      const error = new Error(`Vast.ai rechazó la operación: ${String(detail).slice(0, 500)}`);
      (error as Error & { status?: number }).status = response.status;
      throw error;
    }

    return payload as T;
  } finally {
    clearTimeout(timer);
  }
};

export const getVastAccountSummary = async () => {
  const user = await vastRequest<Record<string, unknown>>('/users/current', { method: 'GET' });
  const credit = Number(user.credit);
  const rawBalance = Number(user.balance);
  const spendable = Number.isFinite(credit)
    ? credit
    : Number.isFinite(rawBalance)
      ? rawBalance
      : Number.NaN;

  if (!Number.isFinite(spendable)) {
    const hasCreditField = Object.prototype.hasOwnProperty.call(user, 'credit');
    const hasBalanceField = Object.prototype.hasOwnProperty.call(user, 'balance');
    throw new Error(
      hasCreditField || hasBalanceField
        ? 'Vast.ai devolvió un crédito/saldo no válido. Revisa la API key o los permisos de cuenta.'
        : 'La API key de Vast.ai no permite leer el crédito de la cuenta. Activa permiso de lectura de User/Billing para esta key.'
    );
  }

  return {
    balance: spendable,
    credit: Number.isFinite(credit) ? credit : undefined,
    rawBalance: Number.isFinite(rawBalance) ? rawBalance : undefined,
    id: typeof user.id === 'number' || typeof user.id === 'string' ? user.id : undefined,
  };
};

export const supportsVastWorker = (offer: VastOffer, profile: GpuProfile) => {
  const worker = profile.cudaWorker;
  if (!worker) return true;
  const computeCap = Number(offer.compute_cap);
  // CMP offers can advertise memory unlocked by a modified host driver. The
  // Wan container is only qualified for standard NVIDIA CUDA devices.
  if (/^\s*(?:NVIDIA\s+)?CMP(?:\W|$)/i.test(offer.gpu_name || '')) return false;
  const model = String(offer.gpu_name || '');
  if (profile.qualifiedGpuNames && (!profile.qualifiedGpuNames.test(model) ||
      /(?:MIG|vGPU|fraction)/i.test(model) ||
      (offer.gpu_frac !== undefined && Number(offer.gpu_frac) !== 1))) return false;
  return Number(offer.cuda_max_good) >= worker.minCuda &&
    computeCap >= worker.minComputeCap && computeCap <= worker.maxComputeCap &&
    offer.cpu_arch === worker.cpuArch &&
    Number(offer.num_gpus) === 1 &&
    Number(offer.gpu_ram) >= profile.minGpuRamGb * 1000 &&
    Number(offer.cpu_ram) >= (profile.minCpuRamGb || 0) * 1000 &&
    Number(offer.disk_space) >= profile.diskGb;
};

// The 5B video worker downloads roughly 34 GB of weights in a cold start.
// A host's benchmark is not a guarantee of real Hugging Face throughput.
// Keep the minimum specific to disposable budget pilots, not regular quotes.
export const VAST_COLD_VIDEO_MIN_DOWNLOAD_SCORE = 500;
export const hasVastDownloadHeadroom = (offer: VastOffer, minimum: number) => {
  const score = Number(offer.inet_down);
  return Number.isFinite(score) && score >= minimum;
};

export const searchVastOffers = async (
  profile: GpuProfile,
  minReliability = 0.95,
  exactOfferId?: number,
  observe?: (rows: readonly VastOffer[]) => void,
  minDownloadScore?: number,
  exactGpuNames?: string[],
): Promise<VastOffer[]> => {
  const body = {
    ...(exactOfferId !== undefined ? { id: { eq: exactOfferId }, limit: 1 } : {}),
    ...(exactGpuNames?.length ? { gpu_name: { in: exactGpuNames }, limit: 100 } : {}),
    verified: { eq: true },
    external: { eq: false },
    rentable: { eq: true },
    rented: { eq: false },
    num_gpus: { eq: 1 },
    // La REST API usa MB para gpu_ram. La CLI multiplica GB × 1000 antes de enviar.
    gpu_ram: { gte: profile.minGpuRamGb * 1000 },
    disk_space: { gte: profile.diskGb },
    ...(profile.minCpuRamGb ? { cpu_ram: { gte: profile.minCpuRamGb * 1000 } } : {}),
    ...(profile.cudaWorker ? {
      cpu_arch: { eq: profile.cudaWorker.cpuArch },
      cuda_max_good: { gte: profile.cudaWorker.minCuda },
      compute_cap: { gte: profile.cudaWorker.minComputeCap, lte: profile.cudaWorker.maxComputeCap },
    } : {}),
    reliability: { gte: minReliability },
    ...(minDownloadScore ? { inet_down: { gte: minDownloadScore } } : {}),
    order: [
      ['dph_total', 'asc'],
      ['reliability', 'desc'],
    ],
    type: 'on-demand',
    allocated_storage: profile.diskGb,
  };

  const payload = await vastRequest<{ offers?: VastOffer[] | VastOffer }>('/bundles/', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  // The provider documents a single-object shape as well as listing arrays.
  const rows = Array.isArray(payload.offers) ? payload.offers : payload.offers ? [payload.offers] : [];
  observe?.(rows);
  return rows
    .filter((offer) => Number.isFinite(Number(offer.id)))
    .filter((offer) => Number.isFinite(Number(offer.dph_total)) && Number(offer.dph_total) > 0)
    .filter((offer) => supportsVastWorker(offer, profile))
    .filter((offer) => !minDownloadScore || hasVastDownloadHeadroom(offer, minDownloadScore))
    .filter((offer) => exactOfferId === undefined || (
      Number(offer.id) === exactOfferId && offer.rentable !== false && offer.rented !== true &&
      offer.verified !== false && offer.external !== true &&
      (offer.reliability === undefined || Number(offer.reliability) >= minReliability)
    ))
    .sort((a, b) => Number(a.dph_total) - Number(b.dph_total));
};

export const createVastInstance = async ({
  offerId,
  image,
  diskGb,
  label,
  onstart,
  env = {},
}: {
  offerId: number;
  image: string;
  diskGb: number;
  label: string;
  onstart: string;
  env?: Record<string, string>;
}) => {
  const payload = await vastRequest<Record<string, unknown>>(`/asks/${offerId}/`, {
    method: 'PUT',
    body: JSON.stringify({
      client_id: 'me',
      image,
      disk: diskGb,
      label,
      // En runtype=args Vast interpreta "onstart" como ENTRYPOINT.
      // El patrón oficial es entrypoint=bash + args=-lc <script>.
      // Pasar el script completo como onstart hacía que la instancia quedara
      // arrancando sin ejecutar el worker.
      onstart: 'bash',
      force: false,
      cancel_unavail: true,
      runtype: 'args',
      args: ['-lc', onstart],
      env,
    }),
  });

  const instanceId = Number(payload.new_contract);
  if (!Number.isInteger(instanceId) || instanceId <= 0) {
    throw new Error('Vast.ai no devolvió un instance_id válido.');
  }

  return { instanceId, raw: payload };
};

export const getVastInstance = async (instanceId: number, timeoutMs?: number) => {
  try {
    const payload = await vastRequest<{ instances?: Record<string, unknown> | Record<string, unknown>[] | null }>(
      `/instances/${instanceId}/?owner=me`,
      { method: 'GET' },
      timeoutMs
    );
    if (payload.instances === null) return null;
    if (Array.isArray(payload.instances)) return payload.instances.find(row => Number(row.id) === instanceId) ?? null;
    if (payload.instances && typeof payload.instances === 'object') return payload.instances;
    throw new Error('Vast no devolvió un estado verificable de la instancia.');
  } catch (error) {
    if ((error as Error & { status?: number }).status === 404) return null;
    throw error;
  }
};

// Only used to reconcile a paid pilot with an ambiguous creation response.
export async function findVastInstancesByExactLabel(label: string): Promise<number[]> {
  if (!/^nayla-pilot-[0-9a-f-]{36}$/.test(label)) throw new Error('Etiqueta de prueba inválida.');
  const payload = await vastRequest<{ instances?: Record<string, unknown>[] }>(
    '/instances/?owner=me', { method: 'GET' },
  );
  if (!Array.isArray(payload.instances)) throw new Error('No se pudo verificar la lista de instancias de Vast.');
  return payload.instances.filter(row => row.label === label).map(row => Number(row.id)).filter(
    id => Number.isSafeInteger(id) && id > 0,
  );
}

export const destroyVastInstance = async (instanceId: number): Promise<void> => {
  try {
    await vastRequest<Record<string, unknown>>(
      `/instances/${instanceId}/`,
      { method: 'DELETE', body: JSON.stringify({}) },
      20_000
    );
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    // Si ya no existe, la meta de limpieza ya se cumplió.
    if (status === 404) return;
    throw error;
  }
};

// Read the exact template from the provider. Never return its secret environment
// or the raw provider error to the browser.
export async function verifyVastConcertTemplate(hash: string):Promise<TemplatePreflight> {
  const path=templateLookupPath(hash);
  if(!path)return 'unverified';
  try {
    return checkConcertTemplate(await vastRequest<unknown>(path,{method:'GET'},4000),hash);
  } catch { return 'unverified'; }
}

export class NoConcertRentalStarted extends Error {}

// The operator's pre-reviewed Vast template supplies the authenticated desktop.
// No web-client supplied image, commands, published ports or environment.
export async function createVastConcertDesktop(input: { offerId: number; templateHash: string; label: string; diskGb: number }) {
  if(await verifyVastConcertTemplate(input.templateHash)!=='ready')
    throw new NoConcertRentalStarted('Vast no confirmó la plantilla privada con el arranque nativo.');
  const payload = await vastRequest<{ success?: boolean; new_contract?: number }>(`/asks/${input.offerId}/`, {
    method: 'PUT',
    body: JSON.stringify({ client_id: 'me', template_hash_id: input.templateHash, disk: input.diskGb, label: input.label, cancel_unavail: true }),
  });
  const id = Number(payload.new_contract);
  if (payload.success !== true || !Number.isSafeInteger(id) || id < 1) throw new Error('No se pudo confirmar el alquiler en Vast.');
  return id;
}

export async function findVastConcertDesktopIds(label: string) {
  if (!/^nayla-concert-[0-9a-f-]{36}$/.test(label)) throw new Error('Etiqueta inválida.');
  const payload = await vastRequest<{ instances?: Record<string, unknown>[] }>('/instances/?owner=me', { method: 'GET' });
  if (!Array.isArray(payload.instances)) throw new Error('No se pudo verificar el inventario Vast.');
  return payload.instances.filter(i => i.label === label).map(i => {
    const id = Number(i.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Identificador Vast inválido.');
    return id;
  });
}
