"""Controller client for one private preflight lease; no browser credentials."""
import json, secrets, time, urllib.request
from urllib.parse import urlsplit
from nayla_preflight_control import signature

def request(base,lease,key,client_id,client_secret,path,payload=None,timeout=10):
    u=urlsplit(base)
    if u.scheme!='https' or u.hostname!='diag-piloto.ajnliq128.com' or u.port not in (None,443) or u.username or u.password or u.path not in ('','/') or u.query or u.fragment:
        raise ValueError('invalid diagnostic origin')
    if path not in ('/status','/approve'): raise ValueError('invalid endpoint')
    if (path=='/status') != (payload is None): raise ValueError('invalid request')
    if payload is not None and payload.get('lease')!=lease: raise ValueError('incorrect lease')
    method='GET' if payload is None else 'POST'
    body=b'' if payload is None else json.dumps(payload,separators=(',',':'),allow_nan=False).encode()
    at=int(time.time()); nonce=secrets.token_urlsafe(24)
    headers={'X-AJN-Time':str(at),'X-AJN-Nonce':nonce,'X-AJN-Signature':signature(key,method,path,at,nonce,body),
             'CF-Access-Client-Id':client_id,'CF-Access-Client-Secret':client_secret,'Content-Type':'application/json'}
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs): return None
    req=urllib.request.Request('https://diag-piloto.ajnliq128.com'+path,headers=headers,method=method,data=body if payload is not None else None)
    with urllib.request.build_opener(NoRedirect).open(req,timeout=timeout) as response:
        if response.status!=200: raise RuntimeError('diagnostic not ready')
        data=json.loads(response.read(8193))
    if data.get('ok') is not True: raise RuntimeError('control refused')
    if path=='/status' and data.get('lease')!=lease: raise RuntimeError('wrong instance')
    if path=='/approve' and data.get('appId')!=payload['appId']: raise RuntimeError('wrong app')
    return data
