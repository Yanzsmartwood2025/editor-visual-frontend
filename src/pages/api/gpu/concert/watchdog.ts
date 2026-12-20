import type { NextApiRequest, NextApiResponse } from 'next';
import { timingSafeEqual } from 'node:crypto';
import { runConcertWatchdog } from '../../../../lib/gpu/concertLease';

export default async function handler(req:NextApiRequest,res:NextApiResponse) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST') return res.status(405).end();
  const key=process.env.NAYLA_CONCERT_WATCHDOG_SECRET;
  const received=Buffer.from(req.headers.authorization||'');
  const expected=Buffer.from('Bearer '+(key||''));
  if(!key || key.length<32 || received.length!==expected.length || !timingSafeEqual(received,expected))
    return res.status(401).end();
  try {
    const result=await runConcertWatchdog();
    return res.status(result.pending?503:200).json(result);
  } catch { return res.status(503).json({error:'No se pudo verificar el borrado.'}); }
}
