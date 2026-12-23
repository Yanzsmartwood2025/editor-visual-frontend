import type {NextApiRequest,NextApiResponse} from 'next';
// Candidate: do not return executable JavaScript from model prompts.
export default function handler(req:NextApiRequest,res:NextApiResponse) {
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'Usa POST.'});}
 return res.status(503).json({error:'Usa el editor de instrucciones validadas o el chat de Nayla.'});
}
