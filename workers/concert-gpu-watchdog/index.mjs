export const WATCHDOG_URL='https://editor-visual-frontend-cauc.vercel.app/api/gpu/concert/watchdog';
export async function tick(secret, send=fetch) {
  if(typeof secret !== 'string' || secret.length<32) throw new Error('Falta el secreto del control de cierre.');
  const response=await send(WATCHDOG_URL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(50_000),
    headers:{Authorization:'Bearer '+secret}});
  if(!response.ok) throw new Error('El control de GPU respondió HTTP '+response.status);
  const result=await response.json();
  if (!Number.isSafeInteger(result?.deleted) || result.deleted < 0 || result.pending !== 0)
    throw new Error('El control de GPU no confirmó la limpieza.');
  return result;
}
export default {
  async scheduled(_event,env) {
    const result=await tick(env.NAYLA_CONCERT_WATCHDOG_SECRET);
    console.log(JSON.stringify({event:'concert_gpu_watchdog',deleted:Number(result.deleted)||0,pending:Number(result.pending)||0}));
  },
};
