// Separate runtime, graphics capability and storage/transfer; no provider calls.
// AWS GameLift Streams reference: choosing-configuration + multi-apps.
export const profiles = Object.freeze({
  economica: {width:1280,height:720,fps:30,mbps:3, minCores:4},
  media: {width:1280,height:720,fps:60,mbps:6, minCores:6},
  media_alta: {width:1920,height:1080,fps:60,mbps:8,minCores:6},
  alta: {width:1920,height:1080,fps:60,mbps:8,minCores:8}
});
export const initialQuality = Object.freeze({width:1280,height:720,fps:30,mbps:3});
function positive(x){return Number.isFinite(x)&&x>0}
export function planGame({game,downloadGB,hours=1,allowTurn=false,turnAvailable=false,latencyMs=null}){
  if(!game || !Number.isSafeInteger(game.appId) || !game.tier || !profiles[game.tier]
    || !positive(game.minVramGb)||!positive(game.minRamGb)||!positive(game.targetDiskGb)
    ||!positive(hours)) return {ready:false,reason:"invalid_game_profile"};
  const q=profiles[game.tier];
  const target = latencyMs!==null&&latencyMs>120 ? initialQuality : q;
  const streamGB=target.mbps*3600*hours/8000*1.15;
  const transport=allowTurn&&turnAvailable?"webrtc_turn_available":"websocket_direct";
  // Installed size is not a download estimate. Unknown transfer must be confirmed before charging.
  return {ready:positive(downloadGB),appId:game.appId,runtime:game.runtime,tier:game.tier,
    minVramGb:game.minVramGb,minRamGb:game.minRamGb,minCores:q.minCores,
    diskGB:game.targetDiskGb,downloadGB:positive(downloadGB)?downloadGB:null,streamGB,
    initial:initialQuality,target,transport,needsGameSize:!positive(downloadGB)};
}
export function candidateFits(plan,offer){
  if(!plan.ready||!offer||!offer.rentable||!offer.vms_enabled||offer.cpu_arch!=="amd64")return false;
  return offer.gpu_ram>=plan.minVramGb*1000 && offer.cpu_ram>=plan.minRamGb*1000
    &&offer.cpu_cores_effective>=plan.minCores&&offer.disk_space>=plan.diskGB
    &&offer.inet_down>=100&&offer.inet_up>=20;
}
export function readyForUser({auth,tunnel,videoFrames,audioVerified,inputVerified,gameReady}){
  return {stream:auth===true&&tunnel===true&&videoFrames>0&&audioVerified===true,
    playable:auth===true&&tunnel===true&&videoFrames>0&&audioVerified===true&&inputVerified===true&&gameReady===true};
}
