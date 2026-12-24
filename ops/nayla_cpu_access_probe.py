"""One request against isolated CPU fixture; never against a GPU or actual customer."""
from pathlib import Path
from urllib.request import Request,build_opener,HTTPRedirectHandler
from urllib.error import HTTPError
import json,secrets,time,sys
from nayla_preflight_control import signature
from nayla_preflight_client import CLIENT_USER_AGENT, DiagnosticHTTPError
URL='https://diag-prueba-cpu.ajnliq128.com/status'
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
def probe(directory, authorized=True):
    root=Path(directory);a=json.loads((root/'access.json').read_text())
    key=bytes.fromhex((root/'hmac.key').read_text())
    at=int(time.time());nonce=secrets.token_urlsafe(24)
    headers={'User-Agent':CLIENT_USER_AGENT,'X-AJN-Time':str(at),'X-AJN-Nonce':nonce,'X-AJN-Signature':signature(key,'GET','/status',at,nonce,b'')}
    if authorized:
        headers.update({'CF-Access-Client-Id':a['client_id'],'CF-Access-Client-Secret':a['client_secret']})
    try:
        with build_opener(NoRedirect).open(Request(URL,headers=headers),timeout=10) as res:
            payload=json.loads(res.read(4096))
            if not authorized or res.status!=200 or res.headers.get('X-AJN-Diagnostic-Origin')!='cpu-probe-v1' or payload!={'ok':True,'lease':'ajn-cpu-probe-20261224','approved':False,'fixture':'synthetic','gpu':False}:
                raise RuntimeError('Unexpected fixture response')
            return {'status':200,'origin':'cpu-probe-v1','synthetic':True,'approved':False}
    except HTTPError as e:
        try:
            return {'status':e.code,'ray':DiagnosticHTTPError(e.code,e.headers.get('CF-Ray')).ray,'expected_denial':not authorized and e.code in (302,401,403)}
        finally:e.close()
if __name__=='__main__':
    if len(sys.argv)!=3 or sys.argv[2] not in ('auth','no-auth'):raise SystemExit('usage: directory auth|no-auth')
    print(json.dumps(probe(sys.argv[1],sys.argv[2]=='auth')))
