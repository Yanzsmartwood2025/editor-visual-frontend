import json,tempfile,unittest,threading,urllib.request,urllib.error
from pathlib import Path
from nayla_preflight_control import Gate,signature,build_server
class Tests(unittest.TestCase):
    def setUp(self):
        self.d=tempfile.TemporaryDirectory(); self.addCleanup(self.d.cleanup)
        self.g=Gate(b'a'*32,'lease1234',2050650,Path(self.d.name)/'gate',1000,lambda:900)
        self.p={'lease':'lease1234','appId':2050650,'checkedAt':890,'evidence':dict.fromkeys(('gpu','nvenc','frames','audio','touch','controller','isolated'),True)}
    def test_signed_and_replay(self):
        b=json.dumps(self.p).encode(); n='abcdefghijklmnop'; mac=signature(b'a'*32,'POST','/approve',900,n,b)
        self.assertTrue(self.g.verified('POST','/approve',900,n,b,mac)); self.assertFalse(self.g.verified('POST','/approve',900,n,b,mac))
        self.assertFalse(self.g.verified('POST','/other',900,'qrstuvwxyz123456',b,mac))
    def test_exact_gate(self):
        self.assertTrue(self.g.approve(json.dumps(self.p).encode()))
        self.assertEqual(self.g.gate.read_text(),'2050650\n')
        self.assertFalse(self.g.approve(json.dumps(self.p).encode()))
    def test_http_loopback(self):
        server=build_server(self.g,0); thread=threading.Thread(target=server.serve_forever,daemon=True); thread.start()
        self.addCleanup(server.server_close); self.addCleanup(server.shutdown)
        u=f'http://127.0.0.1:{server.server_port}/approve'
        b=json.dumps(self.p).encode(); nonce='abcdefghijklmno2'
        headers={'X-AJN-Time':'900','X-AJN-Nonce':nonce,'X-AJN-Signature':signature(b'a'*32,'POST','/approve',900,nonce,b)}
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(urllib.request.Request(u,data=b,method='POST'),timeout=3)
        self.assertEqual(e.exception.code,401)
        with urllib.request.urlopen(urllib.request.Request(u,data=b,method='POST',headers=headers),timeout=3) as response:
            self.assertEqual(response.status,200)
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(urllib.request.Request(u,data=b,method='POST',headers=headers),timeout=3)
        self.assertEqual(e.exception.code,401)
    def test_wrong_id(self):
        self.p['appId']=123
        self.assertFalse(self.g.approve(json.dumps(self.p).encode()))
    def test_missing_audio(self):
        self.p['evidence']['audio']=False
        self.assertFalse(self.g.approve(json.dumps(self.p).encode()))
    def test_stale(self):
        self.p['checkedAt']=700
        self.assertFalse(self.g.approve(json.dumps(self.p).encode()))
    def test_expired(self):
        self.g.deadline=899
        self.assertFalse(self.g.approve(json.dumps(self.p).encode()))
if __name__=='__main__': unittest.main()
