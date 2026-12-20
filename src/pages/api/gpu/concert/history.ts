import type {NextApiRequest, NextApiResponse} from 'next';
import {z} from 'zod';
import {requireFirebaseUser} from '../../../../lib/firebaseAdmin';
import {getGpuSupabaseAdmin} from '../../../../lib/gpu/jobStore';
import {elapsedEstimate} from '../../../../lib/gpu/concertBillingCore.mjs';
import {getConcertRegisteredCharges} from '../../../../lib/gpu/concertBilling';

const PAGE_SIZE=20;
const imported=z.object({instanceId:z.number().int().positive(),gpu:z.string().max(100),
  createdAt:z.string().datetime(),destroyedVerifiedAt:z.string().datetime(),
  rateUsd:z.number().positive(),observedUnderUsd:z.number().positive().optional()}).strict();
const dbRowSchema=z.object({
  id:z.string(), instance_id:z.number().int().positive().nullable(),
  status:z.enum(['renting','active','cleanup_pending','deleted']),
  hourly_usd:z.union([z.string(),z.number()]), created_at:z.string(), deleted_at:z.string().nullable(),
});
function earlierPilots() {
  try{return z.array(imported).max(100).parse(JSON.parse(process.env.NAYLA_CONCERT_IMPORTED_PILOTS??'[]'));}
  catch{return [];}
}

export default async function handler(req:NextApiRequest,res:NextApiResponse) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).end();}
  let uid:string;
  try{uid=(await requireFirebaseUser(req)).uid;}catch{return res.status(401).json({error:'Inicia sesión.'});}
  if(!process.env.NAYLA_CONCERT_OPERATOR_UID||uid!==process.env.NAYLA_CONCERT_OPERATOR_UID)
    return res.status(403).json({error:'Solo el operador puede ver el historial de cobros.'});
  const p=z.coerce.number().int().min(0).max(200).safeParse(req.query.page??0);
  if(!p.success)return res.status(400).json({error:'Página inválida.'});
  try{
    const from=p.data*PAGE_SIZE;
    const q=await getGpuSupabaseAdmin().from('concert_gpu_leases')
      .select('id,instance_id,status,hourly_usd,created_at,deleted_at')
      .eq('user_id',uid).order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,from+PAGE_SIZE);
    if(q.error)throw q.error;
    const db=z.array(dbRowSchema).parse(q.data);
    const seen=new Set(db.flatMap(row=>row.instance_id===null?[]:[row.instance_id]));
    const manual=p.data===0?earlierPilots().filter(x=>!seen.has(x.instanceId)):[];
    const current=db.slice(0,PAGE_SIZE).map(row=>({id:row.id,instanceId:row.instance_id,gpu:null,
      status:row.status,hourlyUsd:Number(row.hourly_usd),createdAt:row.created_at,destructionConfirmedAt:row.deleted_at,
      localEstimate:elapsedEstimate(row,Date.now()), manual:false, observedUnderUsd:null as number|null}));
    const rows=[...current,...manual.map(x=>({id:'pilot-'+x.instanceId,instanceId:x.instanceId,gpu:x.gpu,
      status:'deleted' as const,hourlyUsd:x.rateUsd,createdAt:x.createdAt,destructionConfirmedAt:x.destroyedVerifiedAt,
      localEstimate:null,manual:true,observedUnderUsd:x.observedUnderUsd??null}))];
    const ids=rows.flatMap(row=>row.instanceId===null?[]:[row.instanceId]);
    const since=Math.min(Date.now(),...rows.map(row=>Date.parse(row.createdAt)).filter(Number.isFinite));
    const {charges,billingAvailable}=await getConcertRegisteredCharges(ids,since);
    return res.json({rows:rows.map(row=>({...row,reportedUsd:row.instanceId===null?null:charges[row.instanceId]??null})),
      billingAvailable,nextPage:db.length>PAGE_SIZE?p.data+1:null,checkedAt:new Date().toISOString()});
  }catch{return res.status(503).json({error:'El historial no está disponible ahora.'});}
}
