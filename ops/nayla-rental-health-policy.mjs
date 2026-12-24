// AJN: separate provider allocation, host readiness, capture and game.
// This is pure selection/health policy; it never rents or charges by itself.
export const Phase = Object.freeze({
  QUOTED:"quoted", RENTED:"rented", HOST_BOOTING:"host_booting", HOST_READY:"host_ready",
  STREAM_READY:"stream_ready", GAME_READY:"game_ready", CLOSED:"closed"
});
export const Fault = Object.freeze({
  PROVIDER_GPU:"provider_gpu", BOOT_TIMEOUT:"boot_timeout", STREAM:"stream",
  STEAM:"steam", OFFER_GONE:"offer_gone"
});
export const quarantineMs = 6 * 60 * 60 * 1000;
export function classifyFault({providerStatus="", phase, videoFrames=0, gameReady=false}){
  if (/gpu error|unable to start instance/i.test(providerStatus)) return Fault.PROVIDER_GPU;
  if (phase===Phase.HOST_READY && videoFrames===0) return Fault.STREAM;
  if (phase===Phase.STREAM_READY && !gameReady) return Fault.STEAM;
  return null;
}
export function canDeliverLink({phase,videoFrames=0,authVerified=false,tunnelConnected=false}){
  return (phase===Phase.STREAM_READY||phase===Phase.GAME_READY)
    && Number.isFinite(videoFrames)&&videoFrames>0&&authVerified&&tunnelConnected;
}
export function eligibleHost({hostId,machineId,profileId,history=[],now=Date.now()}){
  return !history.some(e=>{
    const recent=Number.isFinite(e.at)&&e.at<=now&&now-e.at<quarantineMs;
    if(!recent) return false;
    if(e.fault===Fault.PROVIDER_GPU||e.fault===Fault.BOOT_TIMEOUT) return e.hostId===hostId;
    if(e.fault===Fault.STREAM) return e.machineId===machineId&&e.profileId===profileId;
    return false;
  });
}
export function canRetry({previousClosed, remainingUsd, estimatedMaxUsd, authorized, attemptsRemaining}){
  return previousClosed===true&&authorized===true&&Number.isFinite(remainingUsd)
    &&Number.isFinite(estimatedMaxUsd)&&estimatedMaxUsd>=0&&remainingUsd>=estimatedMaxUsd
    &&Number.isInteger(attemptsRemaining)&&attemptsRemaining>0;
}
