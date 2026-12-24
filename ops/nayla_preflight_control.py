"""NAYLA private control protocol: exact game approval, no arbitrary execution.
Staging only; bind the HTTP adapter to loopback behind separate service authentication.
The trusted broker must originate the observed diagnostic evidence.
"""
import hashlib,hmac,json,re,time
from pathlib import Path
from tempfile import NamedTemporaryFile
import os

def signature(key,method,path,at,nonce,body):
    msg=f"{method}\n{path}\n{at}\n{nonce}\n{hashlib.sha256(body).hexdigest()}".encode()
    return hmac.new(key,msg,hashlib.sha256).hexdigest()

class Gate:
    def __init__(self,key,lease,appid,gate,deadline,clock=time.time):
        if len(key)<32 or not re.fullmatch(r"[A-Za-z0-9_-]{8,128}",lease) or not 1<=appid<=4294967295:
            raise ValueError("invalid configuration")
        self.key,self.lease,self.appid,self.gate,self.deadline,self.clock=key,lease,appid,Path(gate),deadline,clock
        self.nonces={}
    def verified(self,method,path,at,nonce,body,mac):
        now=self.clock()
        if type(at) is not int or abs(at-now)>30 or not re.fullmatch(r"[A-Za-z0-9_-]{16,128}",nonce or "") or len(body)>8192:
            return False
        if not hmac.compare_digest(signature(self.key,method,path,at,nonce,body),mac or ""):
            return False
        self.nonces={k:t for k,t in self.nonces.items() if t>=now-60}
        if nonce in self.nonces or len(self.nonces)>=1024:
            return False
        self.nonces[nonce]=now
        return True
    def approve(self,body):
        p=json.loads(body)
        if not isinstance(p,dict) or set(p)!={"lease","appId","checkedAt","evidence"}:
            return False
        e=p["evidence"]; now=self.clock()
        if p["lease"]!=self.lease or type(p["appId"]) is not int or p["appId"]!=self.appid or type(p["checkedAt"]) not in (int,float) or not 0<=now-p["checkedAt"]<=120 or now>=self.deadline:
            return False
        if not isinstance(e,dict) or any(e.get(k) is not True for k in ("gpu","nvenc","frames","audio","touch","controller","isolated")):
            return False
        # The production caller runs as root and gate parent is root-owned mode 0755.
        # File is atomically published; no client path or command is accepted.
        if self.gate.exists() or self.gate.is_symlink():
            return False
        with NamedTemporaryFile(mode="w",dir=self.gate.parent,prefix=".approval-",delete=False) as tmp:
            tmp.write(str(self.appid)+"\n"); tmp.flush(); os.fsync(tmp.fileno()); os.fchmod(tmp.fileno(),0o644); source=tmp.name
        try:
            os.link(source,self.gate) # refuses overwrite
        except FileExistsError:
            return False
        finally:
            os.unlink(source)
        return True

def build_server(gate,port=18081):
    from http.server import BaseHTTPRequestHandler,HTTPServer
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup(); self.connection.settimeout(5)
        def log_message(self,*args):
            pass  # do not log signatures or payloads
        def reply(self,code,payload):
            data=json.dumps(payload,separators=(',',':')).encode()
            self.send_response(code); self.send_header('Content-Type','application/json'); self.send_header('X-AJN-Diagnostic-Origin','gate-v1')
            self.send_header('Cache-Control','no-store'); self.send_header('Content-Length',str(len(data)))
            self.end_headers(); self.wfile.write(data)
        def dispatch(self):
            try:
                if (self.command,self.path) not in (('GET','/status'),('POST','/approve')):
                    return self.reply(404,{'ok':False})
                length=int(self.headers.get('Content-Length','0'))
                if not 0<=length<=8192 or (self.command=='GET' and length): return self.reply(400,{'ok':False})
                body=self.rfile.read(length)
                at=int(self.headers.get('X-AJN-Time','0'))
                nonce=self.headers.get('X-AJN-Nonce','')
                mac=self.headers.get('X-AJN-Signature','')
                if not gate.verified(self.command,self.path,at,nonce,body,mac):
                    return self.reply(401,{'ok':False})
                if self.command=='GET':
                    return self.reply(200,{'ok':True,'lease':gate.lease,'appId':gate.appid,'approved':gate.gate.exists(),'deadline':gate.deadline})
                if not gate.approve(body): return self.reply(409,{'ok':False})
                self.reply(200,{'ok':True,'appId':gate.appid})
            except (ValueError,TypeError,KeyError,OSError):
                self.reply(400,{'ok':False})
        do_GET=do_POST=dispatch
    return HTTPServer(('127.0.0.1',port),Handler)

if __name__=='__main__':
    # The template/broker must provision these per-lease files and set a separate
    # authenticated Cloudflare service route. No defaults or public listener.
    import stat
    def root_file(path):
        p=Path(path); st=p.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_uid!=0 or stat.S_IMODE(st.st_mode)!=0o600:
            raise RuntimeError('unsafe control configuration')
        return p.read_text().strip()
    if os.geteuid()!=0: raise SystemExit('root required')
    root=Path('/run/ajn-lease')
    key=bytes.fromhex(root_file(root/'diagnostic-hmac'))
    lease=root_file(root/'diagnostic-lease-id')
    appid=int(root_file(root/'steam-app-id'))
    end=int(root_file(root/'hard-deadline'))
    parent=Path('/run/ajn-preflight')
    st=parent.lstat()
    if not stat.S_ISDIR(st.st_mode) or st.st_uid!=0 or stat.S_IMODE(st.st_mode)!=0o755:
        raise SystemExit('unsafe gate parent')
    build_server(Gate(key,lease,appid,parent/'approved-app-id',end)).serve_forever()
