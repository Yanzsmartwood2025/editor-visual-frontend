import {createRelay} from './relay.mjs';
import http from 'node:http';
import net from 'node:net';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,unlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const host='escritorio.ajnliq128.com',id='aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee';
const stateDir=mkdtempSync(join(tmpdir(),'ajn-ws-')),stateFile=join(stateDir,'lease.json');
const desktop=http.createServer();
const targets=new Set();
desktop.on('upgrade',(req,s)=>{
  targets.add(s);s.on('close',()=>targets.delete(s));s.on('error',()=>{});
  assert.equal(req.url,'/socket');
  assert.equal(req.headers['cf-access-client-secret'],undefined);
  const key=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  s.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: '+key+'\r\n\r\n');
  s.write(Buffer.from([0x81,0x02,0x6f,0x6b]));
});
const listen=server=>new Promise(resolve=>server.listen(process.env.AJN_REAL_SSH==='1'&&server===desktop?16100:0,'127.0.0.1',()=>resolve(server.address().port)));
writeFileSync(stateFile,JSON.stringify({id,instanceId:123,expiresAt:new Date(Date.now()+60_000).toISOString()}),{mode:0o600});
const desktopPort=await listen(desktop);
const relay=createRelay({stateFile,port:process.env.AJN_REAL_SSH==='1'?16101:desktopPort,publicHost:host,enabled:true});
const port=await listen(relay);
const clients=new Set();
function dial(origin) {
  const socket=net.connect(port,'127.0.0.1');
  clients.add(socket);
  const closed=new Promise(resolve=>socket.on('close',()=>{clients.delete(socket);resolve();}));
  socket.on('error',()=>{});
  socket.on('connect',()=>socket.write('GET /desktop/'+id+'/socket HTTP/1.1\r\nHost: '+host+'\r\nOrigin: '+origin+'\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nCF-Access-Client-Secret: secret-fixture\r\n\r\n'));
  return {socket,closed};
}
try {
  const good=dial('https://'+host);
  await new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(Error('no WS frame')),1500);
    let data=Buffer.alloc(0);
    good.socket.on('data',chunk=>{
      data=Buffer.concat([data,chunk]);
      if(data.at(-2)===111&&data.at(-1)===107){clearTimeout(t);assert.match(data.toString(),/^HTTP\/1.1 101 /);resolve();}
    });
  });
  const bad=dial('https://invalid.example');
  await bad.closed;
  unlinkSync(stateFile);
  await Promise.race([good.closed,new Promise((_,reject)=>setTimeout(()=>reject(Error('not revoked')),1300))]);
  console.log('WebSocket handshake, frame, wrong-origin refusal and active revocation passed.');
}finally{
  for(const s of [...clients,...targets])s.destroy();
  relay.close();desktop.close();rmSync(stateDir,{recursive:true,force:true});
}
