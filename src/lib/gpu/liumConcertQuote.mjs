const feed='https://lium.io/api/public/v1/nodes';
export function selectLiumQuote(payload,cap) {
  if (!Array.isArray(payload?.nodes) || typeof payload.generated_at!=='string' ||
      !Number.isFinite(Date.parse(payload.generated_at))) throw new Error('Invalid Lium feed');
  const finite=n=>typeof n==='number'&&Number.isFinite(n);
  return payload.nodes.flatMap(n=>{
    if(!n || n.tier!=='secure'||n.available_now!==true||n.min_rentable_gpu_count!==1||
      !Number.isSafeInteger(n.gpu_count)||n.gpu_count<1||!Number.isSafeInteger(n.available_gpu_count)||
      n.available_gpu_count<1||n.available_gpu_count>n.gpu_count||
      !finite(n.price_per_gpu_hour)||n.price_per_gpu_hour<=0||n.price_per_gpu_hour>cap||
      !finite(n.gpu_memory_gb)||n.gpu_memory_gb<7.5||
      !finite(n.cpu_count)||n.cpu_count/n.gpu_count<4||
      !finite(n.ram_gb)||n.ram_gb/n.gpu_count<8||
      !finite(n.disk_free_gb)||n.disk_free_gb/n.gpu_count<20||
      typeof n.gpu_model!=='string'||!n.gpu_model.trim()||n.gpu_model.length>80||
      typeof n.id!=='string'||!(/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i).test(n.id)||
      n.rent_url!=='https://lium.io/browse-pods/'+n.id) return [];
    return [{gpu:n.gpu_model,hourlyUsd:n.price_per_gpu_hour,location:typeof n.country==='string'?n.country.slice(0,80):'',url:n.rent_url}];
  }).sort((a,b)=>a.hourlyUsd-b.hourlyUsd)[0]??null;
}
let cache;
export async function liumConcertQuote(cap) {
  if(!cache||cache.expires<=Date.now()) cache={expires:Date.now()+60000,promise:(async()=>{
    const response=await fetch(feed,{redirect:'error',signal:AbortSignal.timeout(4000),headers:{Accept:'application/json'}});
    if(!response.ok||response.url!==feed)throw new Error('Lium unavailable');
    return response.json();
  })()};
  return selectLiumQuote(await cache.promise,cap);
}
export async function quoteWithFallback(vast,lium) {
  let unavailable=false;
  try { const quote=await vast(); if(quote)return {quote}; } catch { unavailable=true; }
  try {
    const fallback=await lium();
    return fallback?{fallback}:{error:unavailable?'Vast no respondió y Lium no tiene oferta elegible.':'Sin ofertas elegibles en Vast ni Lium.'};
  } catch { return {error:unavailable?'Vast y Lium no están disponibles.':'Sin oferta elegible en Vast; Lium no está disponible.'}; }
}
