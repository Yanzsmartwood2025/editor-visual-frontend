import type { NextApiRequest, NextApiResponse } from 'next';
import { requireFirebaseUser } from '../../../lib/firebaseAdmin';

import { parseOracleCatalog } from '../../../lib/gpu/factoryCatalogContract';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
 res.setHeader('Cache-Control','no-store, max-age=0');
 if(req.method!=='GET') return res.status(405).json({status:'method_not_allowed'});
 let user;
 try { user=await requireFirebaseUser(req); } catch { return res.status(401).json({status:'no_access'}); }
 const owner=process.env.AJN_FACTORY_OWNER_UID;
 if(!owner || user.uid!==owner) return res.status(403).json({status:'no_access'});
 const url=process.env.AJN_FACTORY_CATALOG_URL;
 const bearer=process.env.AJN_FACTORY_CATALOG_TOKEN;
 const id=process.env.AJN_FACTORY_CF_ACCESS_CLIENT_ID;
 const secret=process.env.AJN_FACTORY_CF_ACCESS_CLIENT_SECRET;
 if(!url||!id||!secret) return res.status(200).json({status:'not_configured',engines:[]});
 try {
  const endpoint=new URL(url);
  if(endpoint.protocol!=='https:'||endpoint.hostname!=='factory-private.ajnliq128.com'||endpoint.port||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.pathname!=='/v1/catalog') throw Error('config');
  const r=await fetch(endpoint,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000),headers:{...(bearer?{Authorization:'Bearer '+bearer}:{}),'CF-Access-Client-Id':id,'CF-Access-Client-Secret':secret}});
  if(!r.ok) throw Error('unavailable');
  const reader=r.body?.getReader();
  if(!reader) throw Error('body');
  const chunks: Uint8Array[]=[];let bytes=0;
  try {
   while(true){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>65536)throw Error('size');chunks.push(next.value);}
  } finally { await reader.cancel().catch(()=>undefined); }
  const raw=JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  const engines=parseOracleCatalog(raw);
  if(!engines) throw Error('catalog');
  return res.status(200).json({status:'catalog_connected',engines});
 } catch { return res.status(200).json({status:'unavailable',engines:[]}); }
}
