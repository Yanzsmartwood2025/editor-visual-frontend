// Staging only. Pure validation; no provider calls. The private broker must
// obtain an immutable owner-approved quote and reserve its cost transactionally.
import { buildTouchGuest } from './nayla-touch-webrtc-lease.mjs';
const GB=1e9;
const finite=(x)=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
function fail(code){throw new Error(code);}
export const RE4_PLANNING_PROFILE=Object.freeze({
  appId:2050650,title:'Resident Evil 4 (2023)',runtime:'proton-experimental',
  minVramGb:8,minRamGb:16, targetDiskGb:180,
  // Conservative upper planning envelope, not the owner's actual Steam entitlement.
  gameDownloadEstimateBytes:116*GB,installedEstimateBytes:132*GB,
  bootstrapReserveBytes:10*GB, minDownloadMbps:500,
  maxRxBytes:135*GB,maxTxBytes:5*GB,seconds:3600,
  width:1600,height:720,fps:30,bitrateMbps:3,rayTracing:false,
  status:'planning_only_confirm_steam_install_size_and_quote'
});
export function quoteGameMachine(profile, offer, maxTotalUsd){
  if(!int(profile?.appId,1,4294967295)||!int(profile?.seconds,60,3600)||
  !int(profile.maxRxBytes,GB,150*GB)||!int(profile.maxTxBytes,GB,5*GB)||
  !int(profile.gameDownloadEstimateBytes,1,150*GB)||
  !int(profile.bootstrapReserveBytes,0,30*GB)||
  !finite(profile.installedEstimateBytes)||!finite(profile.targetDiskGb)||
  !finite(profile.minVramGb)||!finite(profile.minRamGb)||!finite(profile.minDownloadMbps)||
  profile.maxRxBytes<profile.gameDownloadEstimateBytes+profile.bootstrapReserveBytes||
  profile.targetDiskGb*GB<profile.installedEstimateBytes+25*GB)
    fail('AJN_PROFILE_INVALID');
  if(!offer||!int(offer.id,1,Number.MAX_SAFE_INTEGER)||offer.x86_64!==true||offer.uinput!==true||offer.udp!==true||
  !finite(offer.vramGb)||offer.vramGb<profile.minVramGb||
  !finite(offer.ramGb)||offer.ramGb<profile.minRamGb||
  !finite(offer.diskGb)||offer.diskGb<profile.targetDiskGb||
  !finite(offer.downloadMbps)||offer.downloadMbps<profile.minDownloadMbps||
  !finite(offer.computeAndDiskUsdPerHour)||!finite(offer.rxUsdPerGb)||
  !finite(offer.txUsdPerGb)||!finite(offer.relayUsdPerGb)) fail('AJN_OFFER_INCOMPATIBLE');
  // Reserve 1 GB in each direction beyond the guest stop threshold for an
  // in-flight two-second sample; actual provider accounting may differ.
  const rxReserveGb=profile.maxRxBytes/GB+1,txReserveGb=profile.maxTxBytes/GB+1;
  // For the 8Mbps adaptive ceiling plus protocol overhead across a full hour.
  const relayReserveGb=8*profile.seconds/8000*1.10;
  const compute=offer.computeAndDiskUsdPerHour*profile.seconds/3600;
  const transfer=rxReserveGb*offer.rxUsdPerGb+txReserveGb*offer.txUsdPerGb;
  const relay=relayReserveGb*offer.relayUsdPerGb;
  const total=compute+transfer+relay+.02;
  if(!finite(maxTotalUsd)||total>maxTotalUsd) fail('AJN_QUOTE_OVER_BUDGET');
  const idealMinutes=profile.gameDownloadEstimateBytes*8/(offer.downloadMbps*1e6)/60;
  return {appId:profile.appId,offerId:offer.id,seconds:profile.seconds,
    rxLimitBytes:profile.maxRxBytes,txLimitBytes:profile.maxTxBytes,
    rxReserveGb,txReserveGb,relayReserveGb,totalUsd:total,idealDownloadMinutes:idealMinutes,
    estimatedDownloadMinutes:idealMinutes/0.7, maxTotalUsd,profile};
}
// These flags MUST come from broker's authoritative, transactional record, not
// from user/client JSON. This function never approves a rental or issues TURN.
export function buildQuotedGameGuest(order, prepared, approval, commit, sha){
  const q=approval?.quote;
  if(approval?.authorized!==true||approval.reserved!==true||!q||
  typeof approval.leaseId!=='string'||!approval.leaseId||
  !int(q.appId,1,4294967295)||!int(q.offerId,1,Number.MAX_SAFE_INTEGER)||q.appId!==order.appId||q.offerId!==order.offerId||q.seconds!==approval.remainingSeconds||
  !int(q.rxLimitBytes,GB,150*GB)||!int(q.txLimitBytes,GB,5*GB)||
  !finite(q.totalUsd)||!finite(q.maxTotalUsd)||q.totalUsd>q.maxTotalUsd||
  !finite(q.rxReserveGb)||!finite(q.txReserveGb)||q.rxReserveGb<q.rxLimitBytes/GB+1||q.txReserveGb<q.txLimitBytes/GB+1||
  (prepared?.relay===true&&(!finite(q.relayReserveGb)||!finite(prepared.requiredGb)||q.relayReserveGb<prepared.requiredGb)))
    fail('AJN_APPROVED_QUOTE_REQUIRED');
  const viewport=q.viewport??`${q.profile?.width??1280}x${q.profile?.height??720}`;
  if(!['1280x720','1600x720','1920x1080'].includes(viewport))fail('AJN_INVALID_VIEWPORT');
  const guest=buildTouchGuest(order,prepared,q.seconds,commit,sha);
  return {...guest,env:{...guest.env,AJN_RX_LIMIT_BYTES:String(q.rxLimitBytes),
    AJN_TX_LIMIT_BYTES:String(q.txLimitBytes),AJN_VIEWPORT:viewport,AJN_STREAM_DEFAULT:prepared.relay===true?'webrtc':'websockets'}};
}
