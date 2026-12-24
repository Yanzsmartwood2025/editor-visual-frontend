from pathlib import Path
import subprocess,sys,time,json,urllib.request,urllib.error,os,signal
p=Path(__file__).parent
s=(p/'nayla-touch-pilot-v34.sh').read_text().split('cat > "$ROOT/control.py" <<\'PY\'\n',1)[1].split('\nPY\n',1)[0]
(p/'controller-under-test.py').write_text(s)
ORIGIN='https://gpu-steam-desktop.ajnliq128.com'; token='test-not-real'
def request(t,origin=ORIGIN):
 payload=json.dumps(dict(token=t,client='verify',seq=1,keys=[],buttons=[],dx=0,dy=0)).encode(); req=urllib.request.Request('http://127.0.0.1:6081/control',data=payload,headers={'Origin':origin,'Content-Type':'application/json'})
 try:return urllib.request.urlopen(req,timeout=2).status
 except urllib.error.HTTPError as e:return e.code
for mode,expected in [('concert',403),('game',200)]:
 proc=subprocess.Popen([sys.executable,str(p/'controller-under-test.py'),'gpu-steam-desktop.ajnliq128.com',token,str(int(time.time())+20),mode],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
 try:
  assert 'CONTROL_HTTP_READY' in proc.stdout.readline()
  assert request('invalid')==403
  assert request(token,'https://unknown.example')==403
  assert request(token)==expected,(mode,expected)
 finally:
  proc.terminate();proc.wait(3)
print('PASS: authenticated concert blocks controls; game permits; wrong token/origin blocked.')
