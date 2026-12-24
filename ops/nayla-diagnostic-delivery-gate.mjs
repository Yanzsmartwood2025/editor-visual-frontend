// Strict delivery gate for NAYLA. No I/O or credentials in this policy.
// Receipts must originate from the authenticated per-lease diagnostic service,
// not client claims, and refer to an isolated preflight with test content.
export function canDeliverVerifiedGame({evidence, leaseId, now=Date.now(), maxAgeMs=120000}={}){
  if (!evidence || typeof leaseId!=="string" || !leaseId || evidence.leaseId!==leaseId) return false;
  if (!Number.isFinite(evidence.checkedAt)||evidence.checkedAt>now||now-evidence.checkedAt>maxAgeMs) return false;
  const p=evidence.provider, r=evidence.render, v=evidence.video, a=evidence.audio, i=evidence.input;
  return evidence.authenticated===true && evidence.diagnosticScope==="isolated_preflight"
    && evidence.gameReady===true && p?.running===true && p?.gpuDetected===true
    && r?.gpuAccelerated===true && r?.gameFramesChanging===true
    && v?.clientDecoded===true && v?.blackScreen===false && Number.isFinite(v?.fps) && v.fps>=25
    && Number.isFinite(v?.durationSeconds) && v.durationSeconds>=15
    && a?.clientDecoded===true && a?.nonSilentSample===true
    && i?.roundTripVerified===true && i?.touchVerified===true
    && i?.controllerVerified===true && evidence.customerAccessIsolated===true;
}
