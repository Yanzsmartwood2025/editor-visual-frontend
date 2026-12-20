export const VAST_BILLING_URL='https://console.vast.ai/api/v0/charges';

export function elapsedEstimate(lease, nowMs) {
  if (lease.status!=='active' || !lease.instance_id) return null;
  const start=Date.parse(lease.activated_at || lease.created_at);
  const rate=Number(lease.hourly_usd);
  const end=lease.deleted_at ? Math.min(nowMs,Date.parse(lease.deleted_at)) : nowMs;
  if(!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(rate)||rate<=0||end<start)return null;
  return {usd:(end-start)/3600000*rate,from:lease.activated_at?'active':'request'};
}

export function matchedCharges(results, ids) {
  const allowed=new Set(ids.map(id=>'instance-'+id));
  const byId=new Map();
  for (const row of results) {
    if (row?.type!=='instance'||!allowed.has(row.source)) continue;
    const id=Number(row.source.slice(9));
    if (!byId.has(id)) byId.set(id,[]);
    byId.get(id).push(row);
  }
  const totals={};
  for(const [id,lines] of byId){
    // The table format is one aggregate per contract; duplicated or malformed
    // records are ambiguous, so do not guess or sum potentially repeated totals.
    if(lines.length!==1)continue;
    const value=lines[0].amount;
    if(typeof value!=='number'||!Number.isFinite(value)||value<0)continue;
    totals[id]=value;
  }
  return totals;
}
