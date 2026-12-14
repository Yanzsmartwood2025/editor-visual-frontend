#!/usr/bin/env python
"""Nayla's adapter for the official Wan2.2-S2V-14B CLI."""
import datetime
import io
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request
import wave
from pathlib import Path

from PIL import Image, ImageOps

from wan_common import (
    PublicRedirects, alarm_handler, fetch_manifest, remaining, send_result,
    validate_options, validate_public_url,
)

MODEL = 'Wan-AI/Wan2.2-S2V-14B'
REVISION = 'dab4e9c55bbe4c8c4d03db1c2c98c7f0ac9c454b'
WAN_DIR = '/opt/Wan2.2'
FPS = 16
PHOTO_LIMIT = 20 * 1024 * 1024
AUDIO_LIMIT = 40 * 1024 * 1024
MIN_CUDA_MEMORY = 79 * 1024 ** 3  # physical 80 GB accelerator minus NVIDIA driver reserve


def download(url, limit, deadline):
    validate_public_url(url)
    req = urllib.request.Request(url, headers={'Accept-Encoding': 'identity'})
    with urllib.request.build_opener(PublicRedirects).open(
        req, timeout=min(60, remaining(deadline))
    ) as response:
        data = response.read(limit + 1)
    if not data or len(data) > limit:
        raise ValueError('Empty or oversized source media')
    return data


def run_tool(argv, deadline):
    return subprocess.run(argv, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          text=True, timeout=remaining(deadline)).stdout


def prepare_audio(source, conditioning, duration, deadline):
    # The same initial audio goes to the model (mono 16 kHz) and final mux
    # (original channels, AAC). No voice replacement or generation.
    run_tool(['ffmpeg', '-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file,pipe',
              '-f', 'mp3', '-i', str(source), '-map', '0:a:0', '-vn', '-t', str(duration),
              '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', str(conditioning)], deadline)
    with wave.open(str(conditioning), 'rb') as audio:
        if audio.getnframes() < duration * 16000 - 32:
            raise ValueError('The audio is shorter than the selected video duration')


def mux_and_verify(generated, source, destination, width, height, duration, deadline):
    run_tool(['ffmpeg', '-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file,pipe',
              '-i', str(generated), '-protocol_whitelist', 'file,pipe', '-f', 'mp3', '-i', str(source),
              '-map', '0:v:0', '-map', '1:a:0', '-t', str(duration),
              '-vf', f'scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1',
              '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p',
              '-af', 'asetpts=PTS-STARTPTS', '-c:a', 'aac', '-b:a', '160k',
              '-map_metadata', '-1', '-movflags', '+faststart', str(destination)], deadline)
    verify = json.loads(run_tool(['ffprobe', '-v', 'error', '-show_streams',
                                 '-of', 'json', str(destination)], deadline))
    video, audio = (next((s for s in verify['streams'] if s['codec_type'] == k), {})
                    for k in ('video', 'audio'))
    if (video.get('width'), video.get('height')) != (width, height) or not audio:
        raise RuntimeError('Invalid video or missing original audio')
    if any(abs(float(stream['duration']) - duration) > 1 / FPS for stream in (video, audio)):
        raise RuntimeError('Generated media does not match the requested duration')
    if abs(float(video.get('start_time', 0)) - float(audio.get('start_time', 0))) > 1 / FPS:
        raise RuntimeError('Generated audio and video start times do not match')


def wan_command(weights, reference, conditioning, generated, prompt, options, width, height):
    return [sys.executable, f'{WAN_DIR}/generate.py', '--task', 's2v-14B',
            '--size', f'{width}*{height}', '--ckpt_dir', str(weights),
            '--offload_model', 'True', '--convert_model_dtype', '--t5_cpu',
            '--start_from_ref', '--num_clip', '1', '--infer_frames', str(options['duration'] * FPS),
            '--sample_steps', str(options['steps']), '--sample_guide_scale', str(options['guidance']),
            '--base_seed', str(options['seed']), '--image', str(reference),
            '--audio', str(conditioning), '--save_file', str(generated), f'--prompt={prompt.strip()}']


def assert_gpu():
    import torch
    import flash_attn  # official S2V directly calls FlashAttention
    assert flash_attn.flash_attn_varlen_func
    if not torch.cuda.is_available() or torch.cuda.device_count() != 1:
        raise RuntimeError('Wan S2V requires exactly one CUDA GPU')
    properties = torch.cuda.get_device_properties(0)
    if (properties.major, properties.minor) not in ((8, 0), (9, 0)) or properties.total_memory < MIN_CUDA_MEMORY:
        raise RuntimeError('Wan S2V needs a compatible CUDA accelerator with at least 80 GB VRAM')


def load_weights(deadline):
    # Download only model components from the pinned official revision.
    cache = Path('/opt/nayla/model-cache') / REVISION
    marker = cache / '.nayla-complete'
    if marker.is_file():
        return cache
    download_script = (
        'from huggingface_hub import snapshot_download; import sys; '
        'snapshot_download(repo_id=sys.argv[1], revision=sys.argv[2], local_dir=sys.argv[3], '
        'ignore_patterns=["assets/*", "*.md", ".gitattributes"], max_workers=4)'
    )
    run_tool([sys.executable, '-c', download_script, MODEL, REVISION, str(cache)], deadline)
    marker.touch()
    return cache


def upload(path, url, deadline):
    for attempt in range(3):
        try:
            with path.open('rb') as data:
                req = urllib.request.Request(url, data=data, method='PUT', headers={
                    'Content-Type': 'video/mp4', 'Content-Length': str(path.stat().st_size),
                })
                with urllib.request.urlopen(req, timeout=min(120, remaining(deadline))) as response:
                    response.read()
            return
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2)


def generate_clip(manifest, weights, deadline):
    if manifest.get('recipe') != 'wan22-speech-to-video' or manifest.get('workload') != 'video':
        raise ValueError('Invalid S2V recipe')
    options = validate_options(manifest.get('options', {}))
    if options['negativePrompt'] != 'blurry, distorted, low quality, text, watermark':
        raise ValueError('Wan CLI uses its built-in negative prompt')
    urls, prompt = manifest.get('inputUrls', []), manifest.get('prompt', '')
    if len(urls) != 2 or not isinstance(prompt, str) or not 3 <= len(prompt.strip()) <= 1500:
        raise ValueError('An image, audio and a prompt are required')
    if manifest['output']['contentType'] != 'video/mp4':
        raise ValueError('MP4 output required')
    width, height = (480, 832) if options['orientation'] == 'portrait' else (832, 480)
    with tempfile.TemporaryDirectory(prefix='nayla-s2v-') as folder:
        root = Path(folder)
        photo, source, conditioning, generated, output = (
            root / name for name in ('photo.png', 'source.mp3', 'conditioning.wav', 'generated.mp4', 'output.mp4')
        )
        Image.MAX_IMAGE_PIXELS = 30_000_000
        with Image.open(io.BytesIO(download(urls[0], PHOTO_LIMIT, deadline))) as image:
            if image.width * image.height > Image.MAX_IMAGE_PIXELS:
                raise ValueError('Image exceeds 30 megapixels')
            image = ImageOps.exif_transpose(image).convert('RGB')
        if options['fit'] == 'cover':
            image = ImageOps.fit(image, (width, height))
        else:
            # Retain a solid edge color for full-body green-screen references.
            image = ImageOps.pad(image, (width, height), color=image.getpixel((0, 0)))
        image.save(photo)
        source.write_bytes(download(urls[1], AUDIO_LIMIT, deadline))
        prepare_audio(source, conditioning, options['duration'], deadline)
        # Use argv, no shell. Do not print user text or URLs into provider logs.
        run_tool(wan_command(weights, photo, conditioning, generated, prompt, options, width, height), deadline)
        mux_and_verify(generated, source, output, width, height, options['duration'], deadline)
        upload(output, manifest['output']['uploadUrl'], deadline)


def main(manifest_url):
    weights = None
    last_generation = None
    while True:
        manifest = fetch_manifest(manifest_url)
        action = manifest.get('action', 'generate')
        if action == 'stop':
            return
        if action == 'wait' or manifest.get('generationId') == last_generation:
            signal.alarm(0)
            time.sleep(3)
            continue
        deadline = datetime.datetime.fromisoformat(manifest['deadline'].replace('Z', '+00:00')).timestamp() - 30
        signal.signal(signal.SIGALRM, alarm_handler)
        try:
            signal.alarm(remaining(deadline))
            if weights is None:
                assert_gpu()
                weights = load_weights(deadline)
            generate_clip(manifest, weights, deadline)
            send_result(manifest, 'completed')
            last_generation = manifest['generationId']
        except Exception as exc:
            signal.alarm(0)
            send_result(manifest, 'failed', 'El motor Wan S2V no completó el clip: ' + type(exc).__name__)
            raise
        finally:
            signal.alarm(0)


if __name__ == '__main__':
    try:
        main(sys.argv[1])
    except Exception as exc:
        print('Nayla Wan S2V failed: ' + type(exc).__name__, file=sys.stderr)
        sys.exit(1)
