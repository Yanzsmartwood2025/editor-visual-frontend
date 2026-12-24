// Pure broker policy: verifies renewal request and recomputes budget.
// Guest watchdog must consume the authenticated revised deadline; never extend billing alone.
export function renewLease({lease,request,now,guestAcknowledged,providerGuardAcknowledged}){
 if(!lease||!request|| request.leaseId!==lease.id||request.approved!==true) return {ok:false,reason:'not_authorized'};
 if(!Number.isSafeInteger(lease.deadline)||!Number.isSafeInteger(now)||now>=lease.deadline) return {ok:false,reason:'expired'};
 if(!Number.isSafeInteger(request.seconds)||request.seconds<=0||request.seconds>3600) return {ok:false,reason:'invalid_duration'};
 if(request.expectedRevision!==lease.revision) return {ok:false,reason:'stale_revision'};
 const incremental=lease.hourlyUsd*request.seconds/3600+request.additionalTxGB*lease.txUsdPerGB;
 if(![lease.hourlyUsd,lease.txUsdPerGB,request.additionalTxGB,request.approvedExtraUsd,incremental].every(x=>Number.isFinite(x)&&x>=0)||incremental>request.approvedExtraUsd)
   return {ok:false,reason:'budget'};
 if(guestAcknowledged!==true||providerGuardAcknowledged!==true) return {ok:false,reason:'not_verified_both_guards',keepDeadline:lease.deadline};
 return {ok:true,leaseId:lease.id,revision:lease.revision+1,deadline:lease.deadline+request.seconds,incremental};
}
