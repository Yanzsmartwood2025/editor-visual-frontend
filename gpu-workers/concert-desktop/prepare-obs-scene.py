"""Private 9:16 OBS collection for one verified X11 window and one isolated sink."""
import argparse
import json
import re
import uuid
from pathlib import Path

def text_field(value):
    if not value.strip() or len(value) > 250 or any(ord(c) < 32 for c in value):
        raise ValueError("invalid X11 metadata")
    return value

def make_scene(name, wid, title, klass, monitor):
    if not (0 < wid < 2**32):
        raise ValueError("invalid X11 window ID")
    if monitor != "ajn_concert.monitor":
        raise ValueError("use only the isolated AJN monitor")
    window = "\r\n".join([str(wid), text_field(title), text_field(klass)])
    scene_name, video_name, audio_name = "Ensayo", "Ventana del concierto", "Audio del concierto"
    def source(kind, label, settings, flags=0):
        return {"id":kind,"versioned_id":kind,"name":label,"uuid":str(uuid.uuid4()),
                "settings":settings,"mixers":flags,"enabled":True,"muted":False,"volume":1.0}
    video=source("xcomposite_input",video_name,{"capture_window":window,"show_cursor":False,"include_border":False})
    audio=source("pulse_output_capture",audio_name,{"device_id":monitor},1)
    def item(ref, n):
        return {"name":ref["name"],"source_uuid":ref["uuid"],"id":n,"visible":True,
                "locked":True,"rot":0.0,"pos":{"x":0.0,"y":0.0},"scale":{"x":1.0,"y":1.0},
                "align":5,"bounds_type":2 if n==1 else 0,"bounds_align":0,
                "bounds":{"x":720.0,"y":1280.0} if n==1 else {"x":0.0,"y":0.0}}
    scene=source("scene",scene_name,{"id_counter":2,"items":[item(video,1),item(audio,2)]})
    return {"name":name,"sources":[video,audio,scene],
            "scene_order":[{"name":scene_name}],"current_scene":scene_name,"current_program_scene":scene_name}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--window-id", type=lambda v:int(v,0), required=True)
    p.add_argument("--window-title",required=True)
    p.add_argument("--window-class",required=True)
    p.add_argument("--monitor",required=True)
    p.add_argument("--directory",type=Path,required=True)
    a=p.parse_args()
    name=f"AJN Ensayo {uuid.uuid4().hex[:12]}"
    doc=make_scene(name,a.window_id,a.window_title,a.window_class,a.monitor)
    a.directory.mkdir(parents=True,exist_ok=True)
    with (a.directory/(name.replace(" ","_")+".json")).open("x",encoding="utf-8") as out:
        json.dump(doc,out,ensure_ascii=False)
    print(name)

if __name__ == "__main__":
    main()
