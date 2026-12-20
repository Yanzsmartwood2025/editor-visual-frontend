"""Reverse only two fixed loopback origins, behind the email-gated Quick Tunnel."""
import asyncio
import re
from aiohttp import ClientError, ClientSession, ClientTimeout, DummyCookieJar, WSMsgType, web

DESKTOP="http://127.0.0.1:16100"
RECORDER="http://127.0.0.1:18763"
LIMIT=8*1024*1024
ROUTES={"/ajn-control/status":"GET","/ajn-control/recording.mp4":"GET","/ajn-control/start":"POST"}
PAGE="""<!doctype html><html lang=es><meta charset=utf-8><title>Grabación privada AJN</title>
<h1>Grabación privada de un minuto</h1><p>Verifica que el concierto esté abierto y sonando. Grabar no inicia una transmisión.</p>
<form action=/ajn-control/start method=post><button>Grabar 60 segundos</button></form>
<p><a href=/ajn-control/status>Estado de la grabación</a> ·
<a href=/ajn-control/recording.mp4>Descargar el video</a> · <a href=/>Abrir escritorio</a></p></html>"""
SAFE={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer"}
class Gateway:
    def __init__(self,desktop=DESKTOP,recorder=RECORDER):
        self.desktop=desktop
        self.recorder=recorder
    async def open(self,app):
        app["upstream"]=ClientSession(cookie_jar=DummyCookieJar(),auto_decompress=False)
        yield
        await app["upstream"].close()
    async def ws(self,request,client,origin):
        # Do not proxy arbitrary route/auth headers or cookie values.
        same="https://"+request.host
        if request.headers.get("Origin")!=same:
            return web.Response(text="Origen no autorizado",status=403,headers=SAFE)
        protocols=tuple(x.strip() for x in request.headers.get("Sec-WebSocket-Protocol","").split(",") if x.strip())
        if len(protocols)>5 or any(not re.fullmatch(r"[A-Za-z0-9_.+-]{1,60}",x) for x in protocols):
            return web.Response(status=400)
        async with client.ws_connect(origin,protocols=protocols,max_msg_size=LIMIT) as remote:
            local=web.WebSocketResponse(protocols=(remote.protocol,) if remote.protocol else (),max_msg_size=LIMIT,heartbeat=20)
            await local.prepare(request)
            async def pump(a,b):
                async for msg in a:
                    if msg.type is WSMsgType.BINARY:await b.send_bytes(msg.data)
                    elif msg.type is WSMsgType.TEXT:await b.send_str(msg.data)
                    elif msg.type in (WSMsgType.CLOSE, WSMsgType.ERROR):return
            ops=[asyncio.create_task(pump(local,remote)),asyncio.create_task(pump(remote,local))]
            try: await asyncio.wait(ops,return_when=asyncio.FIRST_COMPLETED)
            finally:
                for op in ops:op.cancel()
                await asyncio.gather(*ops,return_exceptions=True)
                await local.close()
            return local
    async def serve(self,request):
        path=request.path
        client=request.app["upstream"]
        if path=="/ajn-control" and request.method=="GET" and not request.query:
            return web.Response(text=PAGE,content_type="text/html",headers={
                **SAFE,"Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"})
        rec=path=="/ajn-control" or path.startswith("/ajn-control/")
        socket=request.headers.get("Upgrade","").lower()=="websocket"
        if rec:
            if ROUTES.get(path)!=request.method or request.query or socket:return web.Response(status=404,headers=SAFE)
            if request.method=="POST" and (request.headers.get("Sec-Fetch-Site")!="same-origin" or request.headers.get("Origin")!="https://"+request.host):
                return web.Response(status=403,headers=SAFE)
        elif request.method not in ("GET","HEAD"):
            return web.Response(status=405,headers=SAFE)
        # Never concatenate user-controlled authority into the fixed origin.
        raw=request.raw_path
        if not raw.startswith("/") or raw.startswith("//") or "\\" in raw:return web.Response(status=400,headers=SAFE)
        origin=(self.recorder if rec else self.desktop)+raw
        try:
            if socket:return await self.ws(request,client,origin)
            keys=("Accept","Range","If-Modified-Since","If-None-Match","Accept-Encoding")
            incoming={k:request.headers[k] for k in keys if k in request.headers}
            async with client.request(request.method,origin,headers=incoming,allow_redirects=False,
                                      timeout=ClientTimeout(total=95,connect=4)) as remote:
                if 300<=remote.status<400 and remote.status!=304:return web.Response(status=502,headers=SAFE)
                keys=("Content-Type","Content-Encoding","Content-Range","Accept-Ranges","Content-Disposition","ETag","Last-Modified")
                h={**SAFE,**{k:remote.headers[k] for k in keys if k in remote.headers}}
                res=web.StreamResponse(status=remote.status,headers=h)
                await res.prepare(request)
                if request.method!="HEAD":
                    async for chunk in remote.content.iter_chunked(65536):await res.write(chunk)
                await res.write_eof()
                return res
        except (ClientError,OSError,TimeoutError):return web.Response(text="Servidor todavía no disponible",status=503,headers=SAFE)
    def app(self):
        app=web.Application(client_max_size=4096)
        app.cleanup_ctx.append(self.open)
        app.router.add_route("*","/{path:.*}",self.serve)
        return app

if __name__=="__main__":
    web.run_app(Gateway().app(),host="127.0.0.1",port=16415,access_log=None)
