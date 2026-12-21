import http from 'node:http';
import {readFileSync, statSync} from 'node:fs';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function createRelay({stateFile, port, publicHost, enabled=false, now=Date.now}) {
  if(!Number.isInteger(port)||port<1024||port>65535) throw Error('Invalid loopback port');
  function state(){
    try {
      if(!enabled || !statSync(stateFile).isFile() || (statSync(stateFile).mode & 0o022))return null;
      const x=JSON.parse(readFileSync(stateFile,'utf8')), end=Date.parse(x.expiresAt);
      if(!uuid.test(x.id)||!Number.isSafeInteger(x.instanceId)||x.instanceId<1||!(end>now())||end-now()>45*60000)return null;
      return {...x,end};
    } catch{return null;}
  }
  function target(req) {
    if(!enabled || req.headers.host!==publicHost)return null;
    const matched=(req.url||'').match(/^\/desktop\/([a-f0-9-]{36})(\/[^?#]*)?(\?[^#]*)?$/i);
    const x=state();
    if(!matched||!x||matched[1]!==x.id)return null;
    return {x,path:(matched[2]||'/')+(matched[3]||'')};
  }
  const upstream=(method,path,headers={})=>http.request({host:'127.0.0.1',port,method,path,headers});
  const scopedHeaders=(req)=>Object.fromEntries(Object.entries(req.headers).filter(([k])=>
    ['accept','accept-encoding','accept-language','content-length','content-type','user-agent','connection','upgrade','sec-websocket-key','sec-websocket-version','sec-websocket-protocol','sec-websocket-extensions'].includes(k)));
  function expiry(x,close) {
    const timer=setInterval(()=>{
      const current=state();
      if(!current||current.id!==x.id||current.instanceId!==x.instanceId){clearInterval(timer);close();}
    },500);
    timer.unref();
    return timer;
  }
  const server=http.createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(req.headers.host!==publicHost)return res.writeHead(421).end();
    if(req.method==='HEAD'&&req.url==='/desktop/healthz')
      return enabled?res.writeHead(204,{'X-AJN-Desktop-Gateway':'ready'}).end():res.writeHead(503).end();
    const t=target(req);
    if(!t)return res.writeHead(404).end();
    if(req.method==='HEAD'&&t.path==='/healthz'){
      const ping=upstream('GET','/');
      ping.setTimeout(1500,()=>ping.destroy());
      ping.on('response',r=>{
        r.resume();
        const current=state();
        if(r.statusCode>=200&&r.statusCode<300&&current?.id===t.x.id&&current?.instanceId===t.x.instanceId)
          res.writeHead(204,{'X-AJN-Lease-Id':t.x.id,'X-AJN-Instance-Id':String(t.x.instanceId)}).end();
        else res.writeHead(503).end();
      });
      ping.on('error',()=>res.writeHead(503).end());
      return ping.end();
    }
    const proxy=upstream(req.method,t.path,scopedHeaders(req));
    const timer=expiry(t.x,()=>{proxy.destroy();res.destroy();});
    res.on('close',()=>{clearInterval(timer);proxy.destroy();});
    proxy.on('response',r=>{
      const keep={};for(const k of ['content-type','content-length','content-encoding'])if(r.headers[k])keep[k]=r.headers[k];
      res.writeHead(r.statusCode,keep);r.pipe(res);
    });
    proxy.on('error',()=>{if(!res.headersSent)res.writeHead(502).end();else res.destroy();});
    req.pipe(proxy);
  });
  server.on('upgrade',(req,socket,head)=>{
    const t=target(req);
    if(!t||req.headers.origin!=='https://'+publicHost||req.headers.upgrade?.toLowerCase()!=='websocket')return socket.destroy();
    const proxy=upstream('GET',t.path,scopedHeaders(req));
    const timer=expiry(t.x,()=>{proxy.destroy();socket.destroy();});
    proxy.setTimeout(10000,()=>{proxy.destroy();socket.destroy();});
    socket.on('error',()=>proxy.destroy());
    socket.on('close',()=>{clearInterval(timer);proxy.destroy();});
    proxy.on('error',()=>socket.destroy());
    proxy.on('response',r=>{r.resume();socket.destroy();});
    proxy.on('upgrade',(response,up,first)=>{
      up.setTimeout(0);
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n');
      for(const name of ['sec-websocket-accept','sec-websocket-protocol','sec-websocket-extensions']){
        const val=response.headers[name]; if(typeof val==='string')socket.write(name+': '+val+'\r\n');
      }
      socket.write('\r\n');
      if(head.length)up.write(head);
      if(first.length)socket.write(first);
      socket.pipe(up).pipe(socket);
      socket.on('close',()=>up.destroy());up.on('error',()=>socket.destroy());up.on('close',()=>socket.destroy());
    });
    proxy.end();
  });
  return server;
}
