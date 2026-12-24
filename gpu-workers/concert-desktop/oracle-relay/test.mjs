import {createRelay} from './relay.mjs';
import http from 'node:http';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const start=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
const dir=mkdtempSync(join(tmpdir(),'concert-relay-test-'));
const host='escritorio.ajnliq128.com',id='aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee', file=join(dir,'lease.json');
const target=http.createServer((req,res)=>{assert.equal(req.headers['cf-access-client-secret'],undefined);res.end('private desktop');});
let now=Date.now();
writeFileSync(file,JSON.stringify({id,instanceId:123,expiresAt:new Date(now+60000).toISOString()}),{mode:0o600});
const relay=createRelay({stateFile:file,port:await start(target),publicHost:host,enabled:true,now:()=>now});
const port=await start(relay);
const get=(path,method='GET',hostname=host)=>new Promise((resolve,reject)=>{
  const req=http.request({port,host:'127.0.0.1',method,path,headers:{Host:hostname,'CF-Access-Client-Secret':'must-not-forward'}},res=>{
    let body='';res.on('data',b=>body+=b);res.on('end',()=>resolve({body,code:res.statusCode,headers:res.headers}));
  });req.on('error',reject);req.end();
});
try {
  assert.equal((await get('/desktop/healthz','HEAD')).headers['x-ajn-desktop-gateway'],'ready');
  const h=await get('/desktop/'+id+'/healthz','HEAD');
  assert.equal(h.code,204);assert.equal(h.headers['x-ajn-lease-id'],id);assert.equal(h.headers['x-ajn-instance-id'],'123');
  assert.equal((await get('/desktop/'+id+'/')).body,'private desktop');
  assert.equal((await get('/desktop/'+id+'/','GET','wrong.example')).code,421);
  assert.equal((await get('/desktop/bbbbbbbb-bbbb-4ccc-dddd-eeeeeeeeeeee/')).code,404);
  now+=61000;
  assert.equal((await get('/desktop/'+id+'/')).code,404);
  console.log('8 end-to-end assertions passed: readiness, identity, proxy, host/lease isolation, expiry, header strip');
} finally {relay.closeAllConnections();target.closeAllConnections();relay.close();target.close();rmSync(dir,{recursive:true,force:true});}
