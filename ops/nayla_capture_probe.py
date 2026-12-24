import asyncio,base64,json,pathlib,struct,time,secrets,collections,urllib.request
import websockets
D=pathlib.Path(__file__).parent
CLIENT_USER_AGENT='AJNLIQ128-Nayla-StreamProbe/1.2 (authenticated service client)'
auth=json.loads((D/'access.json').read_text())
password=(D/'session.password').read_text().strip()
headers={'CF-Access-Client-Id':auth['client_id'],'CF-Access-Client-Secret':auth['client_secret'],'Authorization':'Basic '+base64.b64encode(('nayla-pilot:'+password).encode()).decode()}
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs): return None
def probe_http():
 with urllib.request.build_opener(NoRedirect).open(urllib.request.Request('https://view-piloto.ajnliq128.com/',headers={**headers,'User-Agent':CLIENT_USER_AGENT}),timeout=10) as r:
  b=r.read(500000); print('HTTP',r.status,'Selkies asset',b'main-DY3vM3yW.js' in b,flush=True)
  if r.status!=200 or b'main-DY3vM3yW.js' not in b: raise RuntimeError('unexpected view')
async def capture():
 probe_http()
 counts=collections.Counter(); flags=collections.Counter(); dims=collections.Counter(); frames=set(); audio_nonempty=0
 async with websockets.connect('wss://view-piloto.ajnliq128.com/api/websockets',origin='https://view-piloto.ajnliq128.com',additional_headers=headers,user_agent_header=CLIENT_USER_AGENT,open_timeout=10,close_timeout=3,max_size=8*1024*1024,compression=None) as ws:
  settings={'manual_resolution':True,'manual_width':1280,'manual_height':720,'initialClientWidth':1280,'initialClientHeight':720,'framerate':30,'video_bitrate':3000,'encoder':'h264enc','video_fullcolor':False,'video_10bit':False,'video_streaming_mode':True,'displayId':'primary','tabId':secrets.token_hex(8),'displayScale':1,'scaling_dpi':96,'audioRedundancy':False}
  await ws.send('SETTINGS,'+json.dumps(settings,separators=(',',':')))
  await ws.send('START_VIDEO'); await ws.send('START_AUDIO'); await ws.send('REQUEST_KEYFRAME')
  start=time.monotonic(); end=start+16
  with (D/'probe.h264').open('wb') as video:
   while time.monotonic()<end:
    try: data=await asyncio.wait_for(ws.recv(),timeout=1)
    except asyncio.TimeoutError: continue
    if isinstance(data,str):
     counts['text']+=1
     if data.startswith('MODE '): flags[data[:40]]+=1
     elif data.startswith('KILL '): print('STREAM_TERMINATED',flush=True);break
     continue
    if not data:continue
    counts[data[0]]+=1
    if data[0]==1 and len(data)>2: audio_nonempty+=1
    if data[0]==4 and len(data)>12:
     num,y,w,h,seq=struct.unpack('>HHHHH',data[2:12])
     dims[(y,w,h)]+=1
     if y==0 and w>0 and h>0:
      payload=data[12:]
      if payload.startswith((b'\x00\x00\x00\x01',b'\x00\x00\x01')):
       video.write(payload);frames.add(num)
     await ws.send(f'CLIENT_FRAME_ACK {num} 0 {time.time()*1000:.1f}')
  elapsed=time.monotonic()-start
  print('FRAME_CHUNKS',len(frames),'SECONDS',round(elapsed,2),'TYPES',dict(counts),'DIMS',dict(dims),'AUDIO_NONEMPTY',audio_nonempty,'MODE',dict(flags),flush=True)
  (D/'capture-summary.json').write_text(json.dumps({'frames':len(frames),'seconds':elapsed,'audio_nonempty':audio_nonempty,'dims':[list(k)+[v] for k,v in dims.items()]}))
if __name__=='__main__': asyncio.run(capture())
