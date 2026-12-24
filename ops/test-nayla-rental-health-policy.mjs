import assert from 'node:assert/strict';
import {Phase,Fault,eligibleHost,canDeliverLink,canRetry,classifyFault,quarantineMs,rankBootCandidates} from './nayla-rental-health-policy.mjs';
const now=100000000,history=[{hostId:79466,machineId:39235,at:now-1000,fault:Fault.PROVIDER_GPU},{hostId:123,machineId:456,profileId:'dual',at:now-1000,fault:Fault.STREAM}];
assert.equal(eligibleHost({hostId:79466,machineId:23865,history,now}),false);
assert.equal(eligibleHost({hostId:105356,machineId:1,history,now}),true);
assert.equal(eligibleHost({hostId:79466,machineId:23865,history,now:now+quarantineMs}),true);
assert.equal(eligibleHost({hostId:123,machineId:456,profileId:'direct',history,now}),true);
assert.equal(eligibleHost({hostId:123,machineId:456,profileId:'dual',history,now}),false);
assert.equal(canDeliverLink({phase:Phase.HOST_READY,videoFrames:0,authVerified:true,tunnelConnected:true}),false);
assert.equal(canDeliverLink({phase:Phase.STREAM_READY,videoFrames:1,authVerified:true,tunnelConnected:true}),true);
assert.equal(classifyFault({providerStatus:'Error: GPU error, unable to start instance.',phase:Phase.HOST_BOOTING}),Fault.PROVIDER_GPU);
assert.equal(canRetry({previousClosed:true,remainingUsd:.69,estimatedMaxUsd:.631,authorized:true,attemptsRemaining:1}),true);
assert.equal(canRetry({previousClosed:false,remainingUsd:.69,estimatedMaxUsd:.631,authorized:true,attemptsRemaining:1}),false);
assert.equal(canRetry({previousClosed:true,remainingUsd:.69,estimatedMaxUsd:.7,authorized:true,attemptsRemaining:1}),false);
assert.equal(classifyFault({providerStatus:'success, running',kernelLog:'nvidia-modeset: ERROR: GPU:0: Failed to initialize DMA.',phase:Phase.HOST_BOOTING}),Fault.DRIVER);
assert.equal(classifyFault({phase:Phase.HOST_BOOTING,bootElapsedMs:600000,bootDeadlineMs:600000}),Fault.BOOT_TIMEOUT);
assert.equal(classifyFault({phase:Phase.HOST_READY,accessStatus:403}),Fault.ACCESS);
const log=[...history,{hostId:287701,machineId:146370,at:now-1000,fault:Fault.DRIVER}];
assert.equal(eligibleHost({hostId:287701,machineId:146370,history:log,now}),false);
const choices=[{hostId:287701,machineId:146370,runtime:'vm',ramGb:96,totalUsd:.13,cachedImage:false},
 {hostId:701,machineId:1,runtime:'vm',ramGb:24,totalUsd:.10,cachedImage:true},
 {hostId:702,machineId:2,runtime:'container',ramGb:24,totalUsd:.12,cachedImage:true},
 {hostId:703,machineId:3,runtime:'container',ramGb:16,totalUsd:.08,cachedImage:false},
 {hostId:704,machineId:4,runtime:'vm',ramGb:64,totalUsd:.06,cachedImage:true}];
assert.deepEqual(rankBootCandidates(choices,{history:log,now}).map(o=>o.hostId),[702,703,701]);
assert.deepEqual(rankBootCandidates(choices,{needsVM:true,history:log,now}).map(o=>o.hostId),[701]);
assert.equal(rankBootCandidates([{hostId:1,machineId:9,runtime:'container',ramGb:4,totalUsd:.01}],{now}).length,0);
console.log('18 comprobaciones de selección y disponibilidad aprobadas');
