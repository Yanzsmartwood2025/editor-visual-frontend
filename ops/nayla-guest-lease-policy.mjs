// Candidate policy only. Durable storage and authenticated broker integration are required.
// No network, purchases, payment processing, third-party accounts, or production deployment.
import {randomBytes, createHash, timingSafeEqual} from 'node:crypto';
const THREE_HOURS=3*60*60*1000;
const INVITE_ISSUANCE_TTL=30*60*1000;
function secret(){return randomBytes(32).toString('base64url')}
function digest(token){return createHash('sha256').update(token,'utf8').digest('hex')}
function compare(token,hash){
 if(typeof token!=='string'||token.length!==43||!hash) return false;
 return timingSafeEqual(Buffer.from(digest(token),'hex'),Buffer.from(hash,'hex'));
}
function validId(v){return typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v)}
// Every mutation must run in a serializable DB transaction/CAS (one per session).
// "ready" requires external end-to-end playback and input checks, not mere GPU boot.
export function createReady({orderId, instanceId, playerId, now, paid, mediaReady, inputReady}){
 if(!validId(orderId)||!validId(instanceId)||!validId(playerId)||!Number.isSafeInteger(now)||!paid||!mediaReady||!inputReady)throw Error('NOT_READY_OR_UNAUTHORIZED');
 const invite=secret();
 return {record:{orderId,instanceId,playerId,phase:'ready',inviteHash:digest(invite),inviteExpires:now+INVITE_ISSUANCE_TTL,sessionHash:null,expiresAt:null,activeController:null,revision:1,extensionReceipts:[]},invite};
}
export function redeem(r,{invite,playerId,now}){
 if(r.phase!=='ready'||r.playerId!==playerId||now>=r.inviteExpires||!compare(invite,r.inviteHash))throw Error('INVITE_DENIED');
 const session=secret();
 return {record:{...r,phase:'playing',inviteHash:null,sessionHash:digest(session),expiresAt:now+THREE_HOURS,revision:r.revision+1},session};
}
export function authorize(r,{session,playerId,now}){
 return r.phase==='playing'&&playerId===r.playerId&&now<r.expiresAt&&compare(session,r.sessionHash);
}
export function attachController(r,{session,playerId,connectionId,now}){
 if(!authorize(r,{session,playerId,now})||!validId(connectionId))throw Error('CONTROL_DENIED');
 if(r.activeController!==null&&r.activeController!==connectionId)throw Error('CONTROLLER_ALREADY_ACTIVE');
 return {...r,activeController:connectionId,revision:r.revision+1};
}
export function detachController(r,{connectionId}){
 return r.activeController===connectionId?{...r,activeController:null,revision:r.revision+1}:r;
}
export function extend(r,{now,ownerApproved,confirmedPayment,receiptId}){
 if(r.phase!=='playing'||now>=r.expiresAt||!ownerApproved||!confirmedPayment||!validId(receiptId)||r.extensionReceipts.includes(receiptId))throw Error('EXTENSION_DENIED');
 return {...r,expiresAt:r.expiresAt+THREE_HOURS,extensionReceipts:[...r.extensionReceipts,receiptId],revision:r.revision+1};
}
export function closeDue(r,{now,ownerStop=false}){
 const expires=r.phase==='ready'?r.inviteExpires:r.expiresAt;
 if(r.phase==='closed'||r.phase==='closing')return r;
 if(!ownerStop&&now<expires)return r;
 return {...r,phase:'closing',inviteHash:null,sessionHash:null,activeController:null,revision:r.revision+1};
}
export function confirmDestroyed(r,{instanceId,providerAbsent}){
 if(r.phase!=='closing'||instanceId!==r.instanceId||providerAbsent!==true)throw Error('CLOSURE_UNVERIFIED');
 return {...r,phase:'closed',revision:r.revision+1};
}
