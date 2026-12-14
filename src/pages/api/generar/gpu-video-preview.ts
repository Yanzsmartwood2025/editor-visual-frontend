import type { NextApiRequest, NextApiResponse } from 'next';
import { requireFirebaseUser } from '../../../lib/firebaseAdmin';
import {
  getSpeechVideoOfferPreview,
  SPEECH_VIDEO_PREVIEW_MAX_OFFERS,
} from '../../../lib/gpu/speechVideoPreview';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método no permitido.' });
  }
  try {
    await requireFirebaseUser(req);
  } catch {
    return res.status(401).json({ error: 'Inicia sesión para consultar estimaciones GPU.' });
  }

  const rawLimit = req.query.limit;
  if (rawLimit !== undefined && (typeof rawLimit !== 'string' || !/^[1-5]$/.test(rawLimit))) {
    return res.status(400).json({ error: `El número de ofertas debe estar entre 1 y ${SPEECH_VIDEO_PREVIEW_MAX_OFFERS}.` });
  }
  try {
    return res.status(200).json(await getSpeechVideoOfferPreview(rawLimit === undefined ? 3 : Number(rawLimit)));
  } catch {
    return res.status(503).json({
      error: 'No se pudo consultar el mercado de GPUs en este momento.',
      pricingStatus: 'unavailable',
      executable: false,
    });
  }
}
