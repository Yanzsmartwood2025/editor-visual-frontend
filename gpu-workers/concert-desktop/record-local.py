"""Private recording control inside the dedicated container. No streaming allowed."""
import asyncio, base64, hashlib, json, os, subprocess, threading, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from websockets import connect

root=Path(os.environ["AJN_RECORD_DIR"]).resolve()
secret=os.environ.pop("AJN_OBS_LOCAL_PASSWORD")
lock=threading.Lock()
file=root/"concierto-1-minuto.mp4"
state=({"state":"complete", "message":"Grabación completa."} if file.is_file()
       else {"state":"idle"})

async def capture():
    # OBS authentication protocol v5. The random credential remains on this host.
    async with connect("ws://127.0.0.1:4455",open_timeout=3) as conn:
        hello=json.loads(await conn.recv())["d"]["authentication"]
        digest=lambda s:base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()
        auth=digest(digest(secret+hello["salt"])+hello["challenge"])
        await conn.send(json.dumps({"op":1,"d":{"rpcVersion":1,"authentication":auth,"eventSubscriptions":0}}))
        if json.loads(await conn.recv())["op"]!=2: raise RuntimeError("OBS no autorizó el control local")
        async def call(name):
            tag=str(uuid.uuid4())
            await conn.send(json.dumps({"op":6,"d":{"requestType":name,"requestId":tag}}))
            while True:
                reply=json.loads(await asyncio.wait_for(conn.recv(),8))
                if reply.get("op")!=7 or reply["d"].get("requestId")!=tag: continue
                data=reply["d"]
                if not data["requestStatus"]["result"]:raise RuntimeError("OBS no aceptó "+name)
                return data.get("responseData",{})
        if (await call("GetStreamStatus")).get("outputActive"): raise RuntimeError("Ya hay una transmisión activa")
        if (await call("GetRecordStatus")).get("outputActive"): raise RuntimeError("Ya hay otra grabación activa")
        await call("StartRecord")
        try: await asyncio.sleep(61)
        finally: raw=Path((await call("StopRecord"))["outputPath"]).resolve()
        if not raw.is_relative_to(root) or not raw.is_file(): raise RuntimeError("Ruta inesperada de grabación")
    partial=root/"pending.mp4"
    subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-y","-i",str(raw),"-t","60",
        "-map","0:v:0","-map","0:a:0","-c:v","libx264","-preset","veryfast","-crf","24",
        "-c:a","aac","-b:a","160k","-movflags","+faststart",str(partial)],check=True,timeout=55)
    volume=subprocess.run(["ffmpeg","-hide_banner","-i",str(partial),"-vn","-af","volumedetect","-f","null","-"],
                         capture_output=True,text=True,timeout=15)
    import re
    peak=re.search(r"max_volume: (-?\d+(?:\.\d+)?) dB",volume.stderr)
    if not peak or float(peak.group(1))<-45:raise RuntimeError("El video quedó sin música audible")
    partial.replace(file)

def run():
    try:
        asyncio.run(capture())
        state.update(state="complete",message="Grabación completa.")
    except Exception as e:
        state.update(state="failed",message=str(e)[:160])

class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path!="/ajn-control/start":return self.send_error(404)
        with lock:
            if state["state"]=="recording":return self.send_error(409)
            if file.exists():return self.send_error(409)
            state.update(state="recording",message="Grabando 60 segundos…")
            threading.Thread(target=run,daemon=True).start()
        self.do_status()
    def do_status(self):
        payload=(state.get("message","Listo para grabar.")+"\n").encode()
        self.send_response(200);self.send_header("Content-Type","text/plain; charset=utf-8")
        self.send_header("Content-Length",str(len(payload)));self.end_headers();self.wfile.write(payload)
    def do_GET(self):
        if self.path=="/ajn-control/status":return self.do_status()
        if self.path!="/ajn-control/recording.mp4" or not file.is_file() or state["state"]!="complete":return self.send_error(404)
        self.send_response(200);self.send_header("Content-Type","video/mp4")
        self.send_header("Content-Disposition",'attachment; filename="AJN-concierto-1-minuto.mp4"')
        self.send_header("Content-Length",str(file.stat().st_size));self.end_headers()
        import shutil
        with file.open("rb") as stream:shutil.copyfileobj(stream,self.wfile)
    def log_message(self,format,*args): pass

ThreadingHTTPServer(("127.0.0.1",18763),Handler).serve_forever()
