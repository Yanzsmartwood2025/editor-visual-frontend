const origin='https://escritorio.ajnliq128.com';
async function probe(path,env,send) {
  const id=env.NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_ID?.trim();
  const secret=env.NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_SECRET?.trim();
  if(env.NAYLA_CONCERT_PRIVATE_DESKTOP_ENABLED!=='true'||!id||!secret)return null;
  const url=origin+path;
  try {
    const r=await send(url,{method:'HEAD',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(2500),
      headers:{'CF-Access-Client-Id':id,'CF-Access-Client-Secret':secret}});
    return !r.redirected&&r.status===204&&r.url===url?r.headers:null;
  } catch {return null;}
}
export async function gatewayReady(env,send=fetch) {
  return (await probe('/desktop/healthz',env,send))?.get('x-ajn-desktop-gateway')==='ready';
}
export async function desktopForLease(row,env,send=fetch,now=Date.now) {
  const expiry=Date.parse(row.expires_at);
  if(row.status!=='active'||row.deleted_at||!(expiry>now())||
     !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.id)||
     !Number.isSafeInteger(row.instance_id)||row.instance_id<1)return null;
  const path='/desktop/'+row.id+'/';
  const headers=await probe(path+'healthz',env,send);
  return headers?.get('x-ajn-lease-id')===row.id&&headers.get('x-ajn-instance-id')===String(row.instance_id)&&
    expiry>now()?origin+path:null;
}
