export const DISK_GB = 32;
export const TTL_MS = 45 * 60_000;
export const LAUNCH_GRACE_MS = 2 * 60_000;
export const WATCHDOG_MAX_AGE_MS = 100_000;
export const BUDGET_USD = 1;
const MAX_HOURLY_USD = 0.20;
const MAX_USD_PER_TB = 10;

export function watchdogIsFresh(heartbeat, now) {
  const age = now - Date.parse(heartbeat ?? '');
  return Number.isFinite(age) && age >= 0 && age < WATCHDOG_MAX_AGE_MS;
}

export function validateConcertOffer(offer, ceiling = MAX_HOURLY_USD) {
  // Vast's raw inet_*_cost is per GB, not per TB.
  const perTb = (shown, raw) => shown ?? (raw == null || raw === '' ? null : Number(raw) * 1000);
  const fields = [offer?.dph_total, perTb(offer?.internet_up_cost_per_tb,offer?.inet_up_cost),
    perTb(offer?.internet_down_cost_per_tb,offer?.inet_down_cost)];
  if (fields.some(x => x == null || x === '' || !Number.isFinite(Number(x)))) return null;
  const [hourlyUsd, upload, download] = fields.map(Number);
  if (hourlyUsd <= 0 || hourlyUsd > Math.min(MAX_HOURLY_USD, ceiling) ||
    upload < 0 || download < 0 || Math.max(upload, download) > MAX_USD_PER_TB ||
    !/^(?:NVIDIA )?(?:RTX 2070|RTX 3060 Ti|(?:Tesla )?T4)$/i.test(String(offer.gpu_name || '')) ||
    offer.rentable !== true || offer.rented !== false ||
    !(offer.verified === true || offer.verification === 'verified') || offer.is_bid === true ||
    offer.cpu_arch !== 'amd64' || offer.gpu_display_active !== false ||
    !(Number(offer.cuda_max_good) >= 12.9) || !(Number(offer.direct_port_count) >= 11) ||
    Number(offer.num_gpus) !== 1 || !(Number(offer.disk_space) >= DISK_GB) ||
    !(Number(offer.cpu_ram) >= 8000) || !(Number(offer.gpu_ram) >= 7500) ||
    !(Number(offer.reliability) >= .97)) return null;
  // Estimate with a full hour and up to 25 GB in each direction. Not a provider billing cap.
  const estimatedUsd = Math.ceil((hourlyUsd + (upload + download) * .025) * 1000) / 1000;
  if (estimatedUsd > BUDGET_USD) return null;
  return { offerId: Number(offer.id), gpu: String(offer.gpu_name), hourlyUsd, estimatedUsd, uploadUsdPerTb: upload, downloadUsdPerTb: download };
}

export async function removeConcertRental({ row, lookup, show, destroy }) {
  const listing = row.instance_id ? [row.instance_id] : await lookup(row.label);
  // A timeout may hide an in-flight allocation; don't equate empty/ambiguous inventory with success.
  if (listing.length !== 1) return { kind: 'retry', instanceId: null };
  const instanceId = listing[0];
  const instance = await show(instanceId);
  if (!instance) return { kind: 'deleted', instanceId };
  if (instance.label !== row.label || Number(instance.id) !== instanceId) return { kind: 'retry', instanceId: null };
  await destroy(instanceId);
  if (await show(instanceId)) return { kind: 'retry', instanceId };
  return { kind: 'deleted', instanceId };
}

export const NORMAL_CONCERT_RATE = .15;
export const EMERGENCY_CONCERT_RATE = .20;
export function selectConcertPrice(candidates, emergency = false) {
  const eligible = candidates.filter(q => Number.isFinite(q.hourlyUsd) && q.hourlyUsd > 0 &&
    q.hourlyUsd <= (emergency ? EMERGENCY_CONCERT_RATE : NORMAL_CONCERT_RATE));
  const tier = rate => rate <= .06 ? 0 : rate <= NORMAL_CONCERT_RATE ? 1 : 2;
  return eligible.sort((a,b) => tier(a.hourlyUsd)-tier(b.hourlyUsd) ||
    a.hourlyUsd-b.hourlyUsd || Number(b.americas)-Number(a.americas))[0] ?? null;
}
