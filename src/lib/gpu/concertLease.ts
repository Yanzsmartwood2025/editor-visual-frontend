import { privateGatewayReady, processChecks, readyDesktop } from './concertDesktopReadiness.mjs';
import { getGpuSupabaseAdmin } from './jobStore';
import {
  createVastConcertDesktop, destroyVastInstance, findVastConcertDesktopIds, getVastAccountSummary,
  getVastInstance, searchVastOffers, verifyVastConcertTemplate, NoConcertRentalStarted,
} from './vastApi';
import {
  BUDGET_USD, DISK_GB, LAUNCH_GRACE_MS, TTL_MS, removeConcertRental, validateConcertOffer, watchdogIsFresh,
} from './concertLeaseCore.mjs';

type Lease = { id:string; user_id:string; label:string; offer_id:number; instance_id:number|null;
  status:'renting'|'active'|'cleanup_pending'|'deleted'; hourly_usd:number; estimated_usd:number;
  created_at:string; expires_at:string; deleted_at:string|null };

function leases() { return getGpuSupabaseAdmin().from('concert_gpu_leases'); }
export async function exposeLease(row: Lease) {
  return { id:row.id, status:row.status, instanceId:row.instance_id, hourlyUsd:Number(row.hourly_usd),
    estimatedUsd:Number(row.estimated_usd), expiresAt:row.expires_at, deletedAt:row.deleted_at,
    desktop: await readyDesktop(row,process.env) };
}
export async function getConcertLease(id: string, uid: string): Promise<Lease | null> {
  const q = await leases().select('*').eq('id', id).eq('user_id', uid).maybeSingle();
  if (q.error) throw q.error;
  return q.data as Lease | null;
}
const eligibleModels=['RTX 2070','RTX 3060 Ti','Tesla T4','T4'];
const concertProfile = {workload:'probe' as const, diskGb:DISK_GB, minGpuRamGb:7.5,
  minCpuRamGb:8, maxHourlyUsd:.20, maxRuntimeMinutes:45,
  cudaWorker:{minCuda:12.9,minComputeCap:750,maxComputeCap:999,cpuArch:'amd64' as const}};
export async function currentConcertLease(uid: string): Promise<Lease | null> {
  const q=await leases().select('*').eq('user_id',uid).is('deleted_at',null).maybeSingle();
  if(q.error) throw q.error;
  return q.data as Lease | null;
}
export async function quoteConcert(offerId?: number, ceiling?: number) {
  const offers=await searchVastOffers(concertProfile,.97,offerId,undefined,undefined,
    offerId === undefined ? eligibleModels : undefined);
  const candidates=offers.flatMap(offer=>{
    if(offerId !== undefined && Number(offer.id)!==offerId) return [];
    const quote=validateConcertOffer(offer,ceiling);
    if(!quote) return [];
    const location=String(offer.geolocation||'');
    return [{...quote,location,americas:/,\s*(?:US|CA|BR|CL|CO|MX|PE|AR|EC)\b/i.test(location)}];
  });
  return candidates.sort((a,b)=>a.hourlyUsd-b.hourlyUsd||Number(b.americas)-Number(a.americas))[0]??null;
}

async function setPending(row: Lease, instanceId?: number) {
  const q = await leases().update({status:'cleanup_pending', expires_at:new Date().toISOString(),
    ...(instanceId ? {instance_id:instanceId} : {})}).eq('id',row.id).is('deleted_at',null).select('*').maybeSingle();
  if(q.error) throw q.error;
  return q.data as Lease | null;
}
export async function reconcileConcertLease(row: Lease) {
  const state = await removeConcertRental({row, lookup:findVastConcertDesktopIds, show:getVastInstance, destroy:destroyVastInstance});
  const q = await leases().update(state.kind === 'deleted' ? {status:'deleted', instance_id:state.instanceId,
    deleted_at:new Date().toISOString()} : {status:'cleanup_pending', ...(state.instanceId ? {instance_id:state.instanceId} : {})})
    .eq('id',row.id).is('deleted_at',null).select('*').maybeSingle();
  if(q.error) throw q.error;
  return q.data as Lease | null;
}
async function watchdogHeartbeat() {
  const heartbeat = await getGpuSupabaseAdmin().from('concert_gpu_watchdog').select('checked_at').eq('id',1).maybeSingle();
  if(heartbeat.error) throw heartbeat.error;
  return heartbeat.data?.checked_at;
}

export async function concertDoctor() {
  const checks=processChecks(process.env);
  const heartbeat=checks.storageConfigured ? await watchdogHeartbeat().catch(()=>null) : null;
  const watchdogReady=checks.watchdogSecretConfigured && watchdogIsFresh(heartbeat,Date.now());
  const gatewayReady=checks.privateDesktopConfigured && await privateGatewayReady(process.env);
  const templateStatus=checks.rentalEnabled && !checks.productionBlocked && checks.templateConfigured && checks.vastConfigured
    ? await verifyVastConcertTemplate(process.env.VAST_CONCERT_DESKTOP_TEMPLATE_HASH ?? '') : 'unverified';
  return {checks,watchdogReady,gatewayReady,templateStatus,ready:!checks.productionBlocked && checks.rentalEnabled &&
    checks.templateConfigured && checks.vastConfigured && checks.storageConfigured &&
    templateStatus==='ready' && gatewayReady && watchdogReady};
}

export async function startConcertLease({id, uid, offerId, ceiling}: {id:string;uid:string;offerId:number;ceiling:number}) {
  // Replays do not rent. This also recovers an ambiguous client response.
  const existing = await getConcertLease(id, uid);
  if (existing) return existing;
  const templateHash = process.env.VAST_CONCERT_DESKTOP_TEMPLATE_HASH || '';
  if (!(await concertDoctor()).ready) throw new Error('El escritorio privado de ensayo todavía no está habilitado.');
  const quote = await quoteConcert(offerId,ceiling);
  if(!quote) throw new Error('La oferta cambió o no cumple el límite y requisitos del ensayo.');
  const {balance} = await getVastAccountSummary();
  if(balance < BUDGET_USD + quote.estimatedUsd) throw new Error('Saldo insuficiente para la prueba y su reserva.');
  if(!watchdogIsFresh(await watchdogHeartbeat(),Date.now())) throw new Error('El control de borrado dejó de responder.');
  // The partial index, not a read-before-write, is the paid session lock.
  const created = await leases().insert({id,user_id:uid,label:'nayla-concert-'+id,
    offer_id:offerId,status:'renting',hourly_usd:quote.hourlyUsd,estimated_usd:quote.estimatedUsd,
    expires_at:new Date(Date.now()+LAUNCH_GRACE_MS).toISOString()}).select('*').single();
  if(created.error) {
    const replay = await getConcertLease(id,uid);
    if(replay) return replay;
    throw new Error('Hay una instancia sin borrar o no se pudo registrar la sesión.');
  }
  const row=created.data as Lease;
  let instanceId: number | undefined;
  try {
    instanceId=await createVastConcertDesktop({offerId,templateHash,label:row.label,diskGb:DISK_GB});
    const pending=await leases().update({instance_id:instanceId,status:'active',
      expires_at:new Date(Date.parse(row.created_at)+TTL_MS).toISOString()}).eq('id',id)
      .eq('status','renting').gt('expires_at',new Date().toISOString()).select('*').maybeSingle();
    if(pending.error || !pending.data) throw new Error('No se pudo asociar la instancia.');
    return pending.data as Lease;
  } catch (error) {
    if(error instanceof NoConcertRentalStarted) {
      // This error is thrown before calling PUT /asks. Unlike an ambiguous
      // provider failure we know there is no rental or instance to reconcile.
      const closed=await leases().update({status:'deleted',deleted_at:new Date().toISOString()})
        .eq('id',row.id).eq('status','renting').is('instance_id',null);
      if(closed.error)throw closed.error;
      throw error;
    }
    // Even a failed ledger write leaves a durable exact-label record for the watchdog.
    // Do not start another provider request and do not mark an ambiguous create as deleted.
    const pending=await setPending(row,instanceId).catch(()=>null);
    if(instanceId) {
      // A known provider ID should be cleaned immediately, even if the ledger session lost its write.
      const candidate=pending??{...row,instance_id:instanceId};
      await reconcileConcertLease(candidate).catch(()=>undefined);
    }
    const saved=await getConcertLease(id,uid).catch(()=>null);
    if(saved && saved.status !== 'renting') return saved;
    throw new Error('No se confirmó el alta. No reintentes: el control buscará la instancia por su etiqueta.');
  }
}

export async function endConcertLease(row: Lease) {
  if(row.deleted_at) return row;
  if (row.status === 'renting' && Date.now()-Date.parse(row.created_at)<LAUNCH_GRACE_MS) {
    const q=await leases().update({status:'cleanup_pending'}).eq('id',row.id).eq('status','renting')
      .select('*').maybeSingle();
    if(q.error) throw q.error;
    if(q.data) return q.data as Lease;
  }
  const pending = await setPending(row);
  return pending ? await reconcileConcertLease(pending).catch(()=>pending) ?? pending : row;
}

export async function runConcertWatchdog() {
  const q=await leases().select('*').is('deleted_at',null).lte('expires_at',new Date().toISOString()).limit(5);
  if(q.error) throw q.error;
  let deleted=0, pending=0;
  for(const row of q.data as Lease[]) {
    try { (await reconcileConcertLease(row))?.status==='deleted' ? deleted++ : pending++; }
    catch { pending++; }
  }
  // An unresolved cleanup suspends all future starts; retries keep running even if feature flag is off.
  {
    // Persist a stale marker on a failed cleanup so a previous good tick does not permit rental.
    const beat=await getGpuSupabaseAdmin().from('concert_gpu_watchdog').upsert({id:1,checked_at:pending === 0 ? new Date().toISOString() : new Date(0).toISOString()});
    if(beat.error) throw beat.error;
  }
  return {deleted,pending};
}
