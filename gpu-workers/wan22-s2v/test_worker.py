"""CPU tests of real audio/mux behavior and command generation, not model inference."""
import importlib.util
import json
import tempfile
import time
import unittest
from pathlib import Path

worker_spec = importlib.util.spec_from_file_location('s2v', Path(__file__).with_name('run-job.py'))
worker = importlib.util.module_from_spec(worker_spec)
worker_spec.loader.exec_module(worker)


class WorkerTest(unittest.TestCase):
    def test_real_ffmpeg_preserves_source_and_requested_length(self):
        deadline = time.time() + 30
        with tempfile.TemporaryDirectory() as folder:
            source, conditioning, generated, result = (
                Path(folder) / name for name in ('original.mp3', 'model.wav', 'silent.mp4', 'result.mp4')
            )
            worker.run_tool(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                             'sine=frequency=440:duration=6', '-y', str(source)], deadline)
            worker.run_tool(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                             'color=c=green:size=480x832:rate=16:duration=3',
                             '-c:v', 'libx264', '-threads', '2', '-y', str(generated)], deadline)
            worker.prepare_audio(source, conditioning, 3, deadline)
            worker.mux_and_verify(generated, source, result, 480, 832, 3, deadline)
            # No untrimmed output, missing audio, or mix from the silent video.
            probe = json.loads(worker.run_tool(['ffprobe', '-v', 'error', '-show_format',
                                                '-of', 'json', str(result)], deadline))
            self.assertAlmostEqual(float(probe['format']['duration']), 3.0, delta=0.0625)
            with self.assertRaises(ValueError):
                worker.prepare_audio(source, conditioning, 8, deadline)
            with self.assertRaises(RuntimeError):
                worker.mux_and_verify(generated, source, result, 480, 832, 5, deadline)

    def test_official_cli_contract_passes_real_full_body_prompt_as_one_argument(self):
        opts = dict(duration=5, steps=50, guidance=4.5, seed=555)
        prompt = 'Fixed wide shot, full body on a seamless green cyclorama'
        args = worker.wan_command('weights', 'still.png', 'input.wav', 'out.mp4', prompt, opts, 832, 480)
        self.assertIn(f'--prompt={prompt}', args)
        for param, value in (('--task', 's2v-14B'), ('--num_clip', '1'), ('--infer_frames', '80'),
                             ('--sample_steps', '50'), ('--size', '832*480')):
            self.assertEqual(args[args.index(param) + 1], value)
        self.assertIn('--start_from_ref', args)
        self.assertNotIn('--enable_tts', args)


if __name__ == '__main__':
    unittest.main()
