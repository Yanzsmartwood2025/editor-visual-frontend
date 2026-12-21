import { gatewayReady } from '../../../../lib/gpu/concertDesktopRelay.mjs';
import { liumConcertQuote, quoteWithFallback } from '../../../../lib/gpu/liumConcertQuote.mjs';
import type { NextApiRequest, NextApiResponse } from 'next';
import { z } from 'zod';
import { requireFirebaseUser } from '../../../../lib/firebaseAdmin';
import { currentConcertLease, endConcertLease, exposeLease, getConcertLease, quoteConcert, startConcertLease } from '../../../../lib/gpu/concertLease';

const idSchema=z.string().uuid();
const offerSchema=z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const startSchema=z.object({id:idSchema,offerId:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),hourlyCeilingUsd:z.number().positive().max(.20),confirmRental:z.literal(true),emergency:z.boolean().optional()}).strict();

export default async function handler(req:NextApiRequest,res:NextApiResponse) {
  res.setHeader('Cache-Control','no-store');
  // Production ships the panel and local capture first, not paid provisioning.
  // An explicit follow-up code change is required after desktop and cleanup QA.
  if (process.env.VERCEL_ENV === 'production') {
    if (req.method === 'GET' && req.query.current === '1') return res.json({session:null});
    if (req.method === 'GET' && req.query.quote === '1') return res.json({rentalEnabled:false});
    return res.status(503).json({error:'El alquiler de concierto está deshabilitado en producción.'});
  }
  let uid:string;
  if (process.env.VERCEL_ENV === 'preview') {
    // Verification only. Do not load production service-account credentials into Preview.
    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
    if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
      return res.status(503).json({error:'La verificación de Firebase no está configurada para esta vista de prueba.'});
    }
    const authorization = req.headers.authorization;
    const token = typeof authorization === 'string' && authorization.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) return res.status(401).json({error:'Inicia sesión.'});
    try {
      const [{ getApps, initializeApp }, { getAuth }] = await Promise.all([
        import('firebase-admin/app'), import('firebase-admin/auth'),
      ]);
      const appName = 'concert-preview-token-verifier';
      const app = getApps().find(app => app.name === appName)
        ?? initializeApp({projectId}, appName);
      const identity = await getAuth(app).verifyIdToken(token);
      if (identity.email_verified !== true) {
        return res.status(403).json({error:'Verifica primero el correo de la cuenta de Google.'});
      }
      uid = identity.uid;
    } catch {
      return res.status(401).json({error:'No se pudo validar la sesión de Google.'});
    }
  } else {
    try { uid=(await requireFirebaseUser(req)).uid; } catch {return res.status(401).json({error:'Inicia sesión.'});}
  }
  if(!process.env.NAYLA_CONCERT_OPERATOR_UID || uid!==process.env.NAYLA_CONCERT_OPERATOR_UID)
    return res.status(403).json({error:'Ensayo privado.'});
  try {
    if(req.method==='GET' && req.query.current==='1') {
      const row=await currentConcertLease(uid);
      return res.json({session:row?await exposeLease(row):null});
    }
    if(req.method==='GET' && (req.query.offerId||req.query.quote==='1') && !req.query.id) {
      const parsed=offerSchema.optional().safeParse(req.query.offerId);
      if(!parsed.success) return res.status(400).json({error:'Oferta inválida.'});
      const emergency=req.query.emergency==='1';
      if(parsed.data===undefined) {
        const result=await quoteWithFallback(()=>quoteConcert(undefined,undefined,emergency),()=>liumConcertQuote(emergency ? .20 : .15));
        if(result.error) return res.status(409).json(result);
        return res.json({...result,rentalEnabled:Boolean(result.quote)&&process.env.NAYLA_CONCERT_GPU_ENABLED==='true'&&await gatewayReady(process.env)});
      }
      const quote=await quoteConcert(parsed.data,undefined,emergency);
      return quote ? res.json({quote, rentalEnabled:process.env.NAYLA_CONCERT_GPU_ENABLED==='true'&&await gatewayReady(process.env)}) : res.status(409).json({error:'Oferta fuera de límite o no disponible.'});
    }
    if(req.method==='GET'||req.method==='DELETE') {
      const id=idSchema.safeParse(req.query.id);
      if(!id.success) return res.status(400).json({error:'Sesión inválida.'});
      const row=await getConcertLease(id.data,uid);
      if(!row) return res.status(404).json({error:'Sesión no encontrada.'});
      const result=req.method==='DELETE'?await endConcertLease(row):row;
      return res.status(req.method==='DELETE'&&!result.deleted_at?202:200).json({session:await exposeLease(result)});
    }
    if(req.method==='POST') {
      const parsed=startSchema.safeParse(req.body);
      if(!parsed.success) return res.status(400).json({error:'Confirma el alquiler y el precio máximo por hora.'});
      const {id,offerId,hourlyCeilingUsd,emergency}=parsed.data;
      return res.status(202).json({session:await exposeLease(await startConcertLease({id,uid,offerId,ceiling:hourlyCeilingUsd,emergency}))});
    }
    res.setHeader('Allow','GET, POST, DELETE');
    return res.status(405).end();
  } catch {
    return res.status(409).json({error:'No se completó la operación. Consulta el estado con el mismo ID antes de intentar otra reserva.'});
  }
}
