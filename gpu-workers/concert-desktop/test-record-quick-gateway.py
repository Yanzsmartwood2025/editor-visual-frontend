import importlib.util
import unittest
from pathlib import Path
from aiohttp import ClientSession, web, WSMsgType
from aiohttp.test_utils import TestServer,TestClient
g=importlib.util.spec_from_file_location('gateway',Path(__file__).with_name('record-quick-gateway.py'))
m=importlib.util.module_from_spec(g);g.loader.exec_module(m)
class TestGateway(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.seen=[]
        async def desktop(req):
            self.seen.append((req.method,'desktop',dict(req.headers)))
            if req.path=='/ws':
                ws=web.WebSocketResponse(protocols=('sample',))
                await ws.prepare(req)
                async for msg in ws:
                    if msg.type is WSMsgType.BINARY:await ws.send_bytes(msg.data)
                return ws
            return web.Response(text='exact desktop fixture')
        async def recorder(req):
            self.seen.append((req.method,req.path,dict(req.headers)))
            return web.Response(body=b'fixture')
        async def server(handler):
            app=web.Application();app.router.add_route('*','/{p:.*}',handler)
            s=TestServer(app);await s.start_server();self.addAsyncCleanup(s.close)
            return str(s.make_url('/')).rstrip('/')
        self.client=TestClient(TestServer(m.Gateway(await server(desktop),await server(recorder)).app()))
        await self.client.start_server();self.addAsyncCleanup(self.client.close)
        self.site=str(self.client.make_url('/')).replace('http://','https://').rstrip('/')
    async def test_desktop_and_status_forward_only_fixed_origins_and_drop_tokens(self):
        r=await self.client.get('/',headers={'Cookie':'private=one','Authorization':'Bearer test','Cf-Access-Jwt-Assertion':'test'})
        self.assertEqual(await r.text(),'exact desktop fixture')
        for key in ('Cookie','Authorization','Cf-Access-Jwt-Assertion'):self.assertNotIn(key,self.seen[-1][2])
        r=await self.client.get('/ajn-control/status');self.assertEqual(await r.text(),'fixture')
        self.assertEqual(self.seen[-1][:2],('GET','/ajn-control/status'))
        r=await self.client.get('/ajn-control/alien');self.assertEqual(r.status,404)
    async def test_post_requires_same_origin_browser_context(self):
        for hdr in ({},{'Origin':self.site,'Sec-Fetch-Site':'cross-site'},{'Origin':'https://other.example','Sec-Fetch-Site':'same-origin'}):
            self.assertEqual((await self.client.post('/ajn-control/start',headers=hdr)).status,403)
        self.assertEqual(len(self.seen),0)
        valid={'Origin':self.site,'Sec-Fetch-Site':'same-origin'}
        self.assertEqual((await self.client.post('/ajn-control/start',headers=valid)).status,200)
        self.assertEqual(self.seen[-1][:2],('POST','/ajn-control/start'))
        self.assertEqual((await self.client.post('/arbitrary',headers=valid)).status,405)
    async def test_websocket_recovers_on_new_connection_and_keeps_binary_frame(self):
        for content in (b'before',b'after'):
            async with self.client.ws_connect('/ws',protocols=('sample',),headers={'Origin':self.site}) as ws:
                self.assertEqual(ws.protocol,'sample')
                await ws.send_bytes(content)
                recv=await ws.receive(timeout=3)
                self.assertEqual(recv.data,content)
if __name__=='__main__':unittest.main()
