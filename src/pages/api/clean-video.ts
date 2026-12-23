import type {NextApiRequest,NextApiResponse} from 'next';
// Candidate: disable the incomplete remote inpaint route, without executing a paid request.
export default function handler(req:NextApiRequest,res:NextApiResponse) {
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'Usa POST.'});}
 return res.status(503).json({error:'Edición de video pendiente de comprobación; no se procesó ni modificó tu archivo.'});
}
