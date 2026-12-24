"""Controller client for one private preflight lease; no browser credentials."""
import json, re, secrets, time, urllib.request, urllib.error
from urllib.parse import urlsplit
from nayla_preflight_control import signature

# Accurate application identity for our own authenticated API; never imitate a browser.
CLIENT_USER_AGENT = 'AJNLIQ128-Nayla-Diagnostic/1.2 (authenticated service client)'

class DiagnosticHTTPError(RuntimeError):
    """Safe classification; never log headers, body, token or signed request."""
    def __init__(self, status, ray=None, origin_marker=False):
        self.status=status
        self.ray=ray if isinstance(ray,str) and re.fullmatch(r'[0-9a-fA-F]{8,32}(?:-[A-Z]{3})?',ray) else None
        self.origin_marker=origin_marker
        self.retryable=status in (502,503,504)  # never retry auth failure automatically
        self.stage='guest' if origin_marker else 'upstream_unconfirmed'
        super().__init__(f'diagnostic HTTP {status}; stage={self.stage}; ray={self.ray or "unavailable"}; retryable={self.retryable}')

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
             'CF-Access-Client-Id':client_id,'CF-Access-Client-Secret':client_secret,'Content-Type':'application/json','User-Agent':CLIENT_USER_AGENT}
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs): return None
    req=urllib.request.Request('https://diag-piloto.ajnliq128.com'+path,headers=headers,method=method,data=body if payload is not None else None)
    try:
        with urllib.request.build_opener(NoRedirect).open(req,timeout=timeout) as response:
            if response.status!=200: raise RuntimeError('diagnostic not ready')
            data=json.loads(response.read(8193))
    except urllib.error.HTTPError as exc:
        try:
            raise DiagnosticHTTPError(exc.code,exc.headers.get('CF-Ray'),exc.headers.get('X-AJN-Diagnostic-Origin')=='gate-v1') from None
        finally:
            exc.close()
    if data.get('ok') is not True: raise RuntimeError('control refused')
    if path=='/status' and data.get('lease')!=lease: raise RuntimeError('wrong instance')
    if path=='/approve' and data.get('appId')!=payload['appId']: raise RuntimeError('wrong app')
    return data
