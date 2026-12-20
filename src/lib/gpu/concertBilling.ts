import { matchedCharges, VAST_BILLING_URL } from './concertBillingCore.mjs';

const utcDay=(ms:number)=>Math.floor(ms/86400000)*86400;
type ChargePage={success?:boolean;results?:unknown[];next_token?:string|null};

export async function getConcertRegisteredCharges(ids:number[], earliest:number, now=Date.now()) {
  const key=process.env.VAST_API_KEY?.trim();
  if (!ids.length) return {charges:{},billingAvailable:true};
  if (!key) return {charges:{},billingAvailable:false};
  const results:unknown[]=[];
  let token:string|undefined;
  const seen=new Set<string>();
  try {
    // Suppress exact totals if the bounded query did not reach the last page.
    for (let page=0;page<4;page++){
      const url=new URL(VAST_BILLING_URL);
      url.searchParams.set('select_filters',JSON.stringify({day:{gte:utcDay(earliest),lte:utcDay(now)+86399},type:{in:['instance']}}));
      url.searchParams.set('format','table');
      url.searchParams.set('limit','200');
      if(token)url.searchParams.set('after_token',token);
      const response=await fetch(url,{headers:{Authorization:'Bearer '+key},cache:'no-store',
        redirect:'error',signal:AbortSignal.timeout(3500)});
      if(!response.ok) return {charges:{},billingAvailable:false};
      const body=await response.json() as ChargePage;
      if(body.success!==true || !Array.isArray(body.results))return {charges:{},billingAvailable:false};
      results.push(...body.results);
      if(body.next_token===null)
        return {charges:matchedCharges(results,ids),billingAvailable:true};
      if(typeof body.next_token!=='string' || !body.next_token || seen.has(body.next_token))
        return {charges:{},billingAvailable:false};
      seen.add(body.next_token);
      token=body.next_token;
    }
  } catch {/* Missing ledger API access is never reported as a zero charge. */}
  return {charges:{},billingAvailable:false};
}
