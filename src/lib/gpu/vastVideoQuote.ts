import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getNaylaComputePricingPolicy } from '../naylaSystemCatalog';
import type { GpuBudgetPolicy, GpuProfile } from './profiles';
import type { VastOffer } from './vastApi';

const PREFIX = 'nv1.';
export const VAST_VIDEO_QUOTE_TTL_MS = 120_000;
const PAYLOAD_BYTES = 33;
const KEY_CONTEXT = 'nayla-vast-exact-video-v1';
export type VideoQuoteOwner = { userId: string; projectId?: string; threadId?: string };

const invalidQuote = () => new Error('La cotización GPU venció o cambió. Vuelve a cotizar antes de alquilar.');
const hash = (text: string) => createHash('sha256').update(text).digest();
const quoteKey = () => {
  const secret = process.env.NAYLA_COMPUTE_SELECTION_SECRET?.trim() || process.env.VAST_API_KEY?.trim();
  if (!secret) throw new Error('Nayla Compute no tiene configurado el secreto de selección.');
  return hash(KEY_CONTEXT + '\0' + secret);
};
const hardware = (offer: VastOffer) => hash(JSON.stringify([
  String(offer.machine_id ?? ''), String(offer.gpu_name || '').trim().toLowerCase(),
  Number(offer.gpu_ram), Number(offer.num_gpus),
])).subarray(0, 12);

export const vastVideoQuoteScope = (
  input: { recipe?: string; workload: string }, owner: VideoQuoteOwner,
  profile: GpuProfile, policy: GpuBudgetPolicy,
) => {
  const pricing = getNaylaComputePricingPolicy();
  return JSON.stringify([
    KEY_CONTEXT, input.workload, input.recipe, owner.userId, owner.projectId || null,
    owner.threadId || null, profile.workerImage, profile.minGpuRamGb, profile.minCpuRamGb,
    profile.diskGb, profile.maxRuntimeMinutes, profile.maxHourlyUsd,
    profile.maxJobUsd ?? policy.maxJobUsd, policy.bootGraceMinutes, policy.safetyMultiplier,
    policy.offerReliabilityMin, policy.minBalanceReserveUsd, pricing.multiplier, pricing.fixedHourlyUsd,
  ]);
};

export function createVastVideoQuote(offer: VastOffer, scope: string, now = Date.now()) {
  const id = Number(offer.id);
  const hourly = Number(offer.dph_total);
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(hourly) || hourly <= 0) throw invalidQuote();
  const data = Buffer.alloc(PAYLOAD_BYTES);
  data.writeBigUInt64BE(BigInt(id), 0);
  data.writeDoubleBE(hourly, 8);
  data.writeUInt32BE(Math.floor((now + VAST_VIDEO_QUOTE_TTL_MS) / 1000), 16);
  hardware(offer).copy(data, 20);
  // Versioned purpose marker; only these envelopes authorize a video rental.
  data.writeUInt8(1, 32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', quoteKey(), iv);
  cipher.setAAD(Buffer.from(scope, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return PREFIX + Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString('base64url');
}

export function openVastVideoQuote(ticket: string, scope: string, now = Date.now()) {
  try {
    if (!/^nv1\.[A-Za-z0-9_-]{82}$/.test(ticket)) throw invalidQuote();
    const encoded = ticket.slice(PREFIX.length);
    const envelope = Buffer.from(encoded, 'base64url');
    if (envelope.length !== 12 + PAYLOAD_BYTES + 16 || envelope.toString('base64url') !== encoded) throw invalidQuote();
    const decipher = createDecipheriv('aes-256-gcm', quoteKey(), envelope.subarray(0, 12));
    decipher.setAAD(Buffer.from(scope, 'utf8'));
    decipher.setAuthTag(envelope.subarray(-16));
    const data = Buffer.concat([decipher.update(envelope.subarray(12, -16)), decipher.final()]);
    const offerId = Number(data.readBigUInt64BE(0));
    const maxHourly = data.readDoubleBE(8);
    const expiresAt = data.readUInt32BE(16) * 1000;
    if (data.readUInt8(32) !== 1 || !Number.isSafeInteger(offerId) || offerId <= 0 ||
      !Number.isFinite(maxHourly) || maxHourly <= 0 || expiresAt <= now || expiresAt - now > VAST_VIDEO_QUOTE_TTL_MS) {
      throw invalidQuote();
    }
    // Same ticket has the same real Postgres primary key even across web
    // processes, so simultaneous submissions cannot make two provider calls.
    const jobId = hash(KEY_CONTEXT + ':job:' + ticket).subarray(0, 16);
    jobId[6] = (jobId[6] & 0x0f) | 0x40;
    jobId[8] = (jobId[8] & 0x3f) | 0x80;
    const hex = jobId.toString('hex');
    return {
      offerId, maxHourly, expiresAt, hardware: data.subarray(20, 32),
      jobId: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
    };
  } catch {
    throw invalidQuote();
  }
}

export function matchesVastVideoHardware(
  offer: VastOffer, ticket: ReturnType<typeof openVastVideoQuote>,
) {
  return hardware(offer).equals(ticket.hardware);
}

export function matchesVastVideoQuote(
  offer: VastOffer, ticket: ReturnType<typeof openVastVideoQuote>,
) {
  const rate = Number(offer.dph_total);
  return Number(offer.id) === ticket.offerId && matchesVastVideoHardware(offer, ticket) &&
    Number.isFinite(rate) && rate > 0 && rate <= ticket.maxHourly;
}
