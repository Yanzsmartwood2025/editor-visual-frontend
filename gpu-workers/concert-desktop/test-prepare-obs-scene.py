import unittest
import runpy
from pathlib import Path
make_scene=runpy.run_path(str(Path(__file__).with_name("prepare-obs-scene.py")))["make_scene"]

class PresetTest(unittest.TestCase):
    def test_window_only_and_isolated_audio(self):
        d=make_scene("Private",0x460005,"Ensayo de Aria","chrome","ajn_concert.monitor")
        v,a,s=d["sources"]
        self.assertEqual(v["id"],"xcomposite_input")
        self.assertEqual(v["settings"]["capture_window"],"4587525\r\nEnsayo de Aria\r\nchrome")
        self.assertEqual(a["id"],"pulse_output_capture")
        self.assertEqual(a["settings"]["device_id"],"ajn_concert.monitor")
        self.assertEqual(s["settings"]["items"][0]["bounds"],{"x":720.0,"y":1280.0})
        self.assertEqual(s["settings"]["items"][0]["source_uuid"],v["uuid"])
        self.assertFalse(any("stream" in k.lower() for k in d))
    def test_reject_default_audio_and_ambiguous_titles(self):
        for wid,title,cls,sink in [(0,"Aria","chrome","ajn_concert.monitor"),(10,"Aria\n","chrome","ajn_concert.monitor"),(10,"Aria","chrome","default")]:
            with self.assertRaises(ValueError):
                make_scene("Private",wid,title,cls,sink)

if __name__=="__main__":
    unittest.main()
