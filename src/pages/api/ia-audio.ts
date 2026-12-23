import type {NextApiRequest,NextApiResponse} from 'next';
// Candidate: never return a demonstration track as the user's own TTS.
export default function handler(req:NextApiRequest,res:NextApiResponse) {
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'Usa POST.'});}
 return res.status(503).json({error:'Motor de síntesis no verificado. Esta ruta no genera audio.'});
}
