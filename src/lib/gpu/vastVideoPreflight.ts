import { toNaylaComputeHourlyPrice } from '../naylaSystemCatalog';
import { resolveGpuExecutionPlan, type GpuExecutionInput } from './planner';
import { getGpuBudgetPolicy, type GpuBudgetPolicy, type GpuProfile } from './profiles';
import { searchVastOffers, supportsVastWorker, type VastOffer } from './vastApi';
import {
  matchesVastVideoHardware,
  matchesVastVideoQuote,
  openVastVideoQuote,
  vastVideoQuoteScope,
  type VideoQuoteOwner,
} from './vastVideoQuote';
import { isGpuVideoRecipe } from './videoContract';

type Ticket = ReturnType<typeof openVastVideoQuote>;
type ProviderRead = {
  rows: readonly VastOffer[];
  eligible: readonly VastOffer[];
  failed: boolean;
};

const emptyRead = (): ProviderRead => ({ rows: [], eligible: [], failed: false });
const count = (rows: readonly VastOffer[]) => Math.min(rows.length, 999);

function summarizeRead(read: ProviderRead, ticket: Ticket) {
  const exactId = read.rows.filter(offer => Number(offer.id) === ticket.offerId);
  const sameHardware = exactId.filter(offer => matchesVastVideoHardware(offer, ticket));
  const sameAskAlias = read.rows.filter(offer => (
    Number(offer.ask_contract_id) === ticket.offerId && Number(offer.id) !== ticket.offerId
  ));
  const sameHardwareOtherId = read.rows.filter(offer => (
    Number(offer.id) !== ticket.offerId && matchesVastVideoHardware(offer, ticket)
  ));
  return {
    rows: count(read.rows), eligibleRows: count(read.eligible), sameOfferId: count(exactId),
    sameHardware: count(sameHardware), askAliasOnly: count(sameAskAlias),
    sameHardwareDifferentId: count(sameHardwareOtherId), providerError: read.failed,
  };
}

export async function inspectVastVideoOffer(profile: GpuProfile, policy: GpuBudgetPolicy, ticket: Ticket) {
  const read = async (exactId?: number): Promise<ProviderRead> => {
    let rows: readonly VastOffer[] | undefined;
    try {
      const eligible = await searchVastOffers(profile, policy.offerReliabilityMin, exactId, (result) => { rows = result; });
      return { rows: rows ?? eligible, eligible, failed: false };
    } catch {
      return { rows: [], eligible: [], failed: true };
    }
  };
  const direct = await read(ticket.offerId);
  let exact = direct.eligible.find(offer => matchesVastVideoQuote(offer, ticket));
  let market = emptyRead();
  const searchedMarket = !exact && direct.eligible.length === 0 && !direct.failed && Date.now() < ticket.expiresAt;
  if (searchedMarket) {
    market = await read();
    exact = market.eligible.find(offer => matchesVastVideoQuote(offer, ticket));
  }
  const rows = [...direct.rows, ...market.rows];
  const exactRows = rows.filter(offer => Number(offer.id) === ticket.offerId);
  const matchedHardware = exactRows.filter(offer => matchesVastVideoHardware(offer, ticket));
  const compared = matchedHardware.find(offer => Number.isFinite(Number(offer.dph_total)) && Number(offer.dph_total) > 0);
  const rate = compared ? Number(compared.dph_total) : null;
  const priceState = rate === null ? 'unknown' : rate > ticket.maxHourly ? 'higher' : rate < ticket.maxHourly ? 'lower' : 'same';
  const supported = matchedHardware.some(offer => supportsVastWorker(offer, profile));
  const toDelta = (value: number) => Number((toNaylaComputeHourlyPrice(value) -
    toNaylaComputeHourlyPrice(ticket.maxHourly)).toFixed(3));
  const expired = Date.now() >= ticket.expiresAt;
  const directSummary = summarizeRead(direct, ticket);
  const marketSummary = summarizeRead(market, ticket);
  const code = expired ? 'ticket_expired'
    : exact ? 'ready'
    : direct.failed || market.failed ? 'provider_unavailable'
    : !exactRows.length && (directSummary.askAliasOnly || marketSummary.askAliasOnly) ? 'alternate_ask_id'
    : !exactRows.length && (directSummary.sameHardwareDifferentId || marketSummary.sameHardwareDifferentId) ? 'reissued_offer'
    : !exactRows.length ? 'offer_not_listed'
    : !matchedHardware.length ? 'hardware_mismatch'
    : !supported ? 'incompatible'
    : priceState === 'higher' ? 'price_increased'
    : 'not_rentable';
  const reasons: Record<typeof code, string> = {
    ticket_expired: 'La cotización venció. Vuelve a cotizar.',
    ready: 'La misma oferta conserva el hardware y el precio aprobado. No se alquiló nada.',
    provider_unavailable: 'No se pudo verificar el mercado. No se alquiló nada.',
    alternate_ask_id: 'El proveedor devolvió la oferta con otro identificador. Se necesita nueva confirmación.',
    reissued_offer: 'El proveedor devolvió el mismo hardware con otra oferta. Se necesita nueva confirmación.',
    offer_not_listed: 'La oferta confirmada ya no aparece en el mercado. Se necesita otra cotización.',
    hardware_mismatch: 'La oferta confirmó un hardware distinto. No se alquiló otra tarjeta.',
    incompatible: 'La oferta ya no cumple los requisitos de este motor.',
    price_increased: 'La oferta subió de precio. Se necesita una nueva confirmación.',
    not_rentable: 'El proveedor no confirmó esa oferta como alquilable.',
  };

  return {
    offer: expired ? undefined : exact,
    diagnostic: {
      canRent: code === 'ready', code, reason: reasons[code], searchedMarket,
      direct: directSummary, market: marketSummary,
      priceState, hourlyPriceDelta: rate === null ? null : toDelta(rate),
    },
  };
}

export async function preflightVastVideoQuote(input: GpuExecutionInput, owner: VideoQuoteOwner, selectionId: string) {
  const { profile, workerImage } = resolveGpuExecutionPlan(input);
  if (!workerImage || !profile.backends?.includes('vast') || !isGpuVideoRecipe(input.recipe)) {
    return { canRent: false, code: 'worker_unavailable', reason: 'Este motor aún no está habilitado para alquilar.' };
  }
  const policy = getGpuBudgetPolicy();
  let ticket: Ticket;
  try {
    ticket = openVastVideoQuote(selectionId, vastVideoQuoteScope(input, owner, profile, policy));
  } catch {
    return { canRent: false, code: 'quote_invalid', reason: 'La cotización cambió o venció. Vuelve a cotizar.' };
  }
  return (await inspectVastVideoOffer(profile, policy, ticket)).diagnostic;
}
