import {createRelay} from './relay.mjs';
const server=createRelay({stateFile:'/run/ajn-oracle-relay/lease.json',port:16101,
  publicHost:'escritorio.ajnliq128.com',enabled:process.env.AJN_TRUSTED_ISSUER_READY==='true'});
server.listen(16102,'127.0.0.1');
