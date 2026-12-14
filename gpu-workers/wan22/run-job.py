#!/usr/bin/env python
"""One disposable Wan 2.2 job. No cloud account credentials, no shell prompt execution."""
import datetime
import io
import ipaddress
import json
import os
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

MODEL = 'Wan-AI/Wan2.2-TI2V-5B-Diffusers'
REVISION = 'b8fff7315c768468a5333511427288870b2e9635'
LIMIT = 20 * 1024 * 1024

def remaining(deadline):
    seconds = int(deadline - time.time())
    if seconds <= 0:
        raise TimeoutError('GPU deadline reached')
    return seconds

def validate_options(value):
    defaults = dict(orientation='portrait', duration=3, steps=30, guidance=5, seed=42,
                    negativePrompt='blurry, distorted, low quality, text, watermark', fit='contain')
    if not isinstance(value, dict) or set(value) - set(defaults):
        raise ValueError('Unsupported video options')
    options = {**defaults, **value}
    if options['orientation'] not in ('portrait', 'landscape') or options['fit'] not in ('contain', 'cover'):
        raise ValueError('Invalid frame format')
    if type(options['duration']) is not int or options['duration'] not in (3, 5):
        raise ValueError('Invalid duration')
    if type(options['steps']) is not int or options['steps'] not in (30, 50):
        raise ValueError('Invalid steps')
    if type(options['seed']) is not int or not 0 <= options['seed'] <= 2147483647:
        raise ValueError('Invalid seed')
    if type(options['guidance']) not in (int, float) or not 1 <= options['guidance'] <= 7:
        raise ValueError('Invalid guidance')
    if not isinstance(options['negativePrompt'], str) or len(options['negativePrompt']) > 1000:
        raise ValueError('Invalid negative prompt')
    return options

def validate_public_url(url):
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError('An HTTPS image URL is required')
    addresses = socket.getaddrinfo(parsed.hostname, parsed.port or 443, type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(item[4][0]).is_global for item in addresses):
        raise ValueError('Non-public image address rejected')

class PublicRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        validate_public_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def alarm_handler(*_):
    raise TimeoutError('GPU deadline reached')

def fetch_manifest(manifest_url):
    request = urllib.request.Request(manifest_url, headers={
        'Authorization': 'Bearer ' + os.environ['NAYLA_GPU_CALLBACK_TOKEN']})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read(1024 * 1024))

def callback(manifest, fields, attempts=3, timeout=30):
    payload = json.dumps({'jobId': manifest['jobId'], **fields}).encode()
    for attempt in range(attempts):
        try:
            request = urllib.request.Request(os.environ['NAYLA_GPU_CALLBACK_URL'], data=payload,
                headers={'Authorization': 'Bearer ' + os.environ['NAYLA_GPU_CALLBACK_TOKEN'],
                         'Content-Type': 'application/json'}, method='POST')
            with urllib.request.urlopen(request, timeout=timeout) as response:
                response.read()
            return
        except Exception:
            if attempt == attempts - 1:
                raise
            time.sleep(2)

def send_result(manifest, status, error=None):
    callback(manifest, {'status': status, 'error': error,
                        'metadata': {'generationId': manifest['generationId']}})

class Progress:
    def __init__(self, manifest):
        self.manifest = manifest
        self.stage = 'inicio'

    def set(self, stage, percent):
        self.stage = stage
        print(f'{percent}% {stage}', flush=True)
        try:
            callback(self.manifest, {'progress': {'stage': stage, 'percent': percent}},
                     attempts=1, timeout=3)
        except (OSError, ValueError):
            # Progress is best-effort; a missed heartbeat does not fail a valid render.
            print('Progress callback unavailable', flush=True)

def safe_reason(exc):
    # Fixed whitelisted diagnoses only: exception strings can contain signed input URLs.
    message = str(exc).lower()
    if isinstance(exc, TypeError) and 'scaled_dot_product_attention' in message and 'enable_gqa' in message:
        return 'PyTorch incompatible con la atención de Wan (enable_gqa)'
    if 'out of memory' in message or type(exc).__name__ == 'OutOfMemoryError':
        return 'memoria GPU insuficiente'
    if 'no space left' in message:
        return 'espacio temporal insuficiente'
    if 'size of tensor' in message or 'shapes cannot be multiplied' in message:
        return 'dimensiones incompatibles entre tensores'
    if 'no kernel image' in message or 'unsupported gpu architecture' in message:
        return 'kernel CUDA incompatible'
    if isinstance(exc, TimeoutError) or isinstance(exc, subprocess.TimeoutExpired):
        return 'se agotó el tiempo autorizado'
    if isinstance(exc, urllib.error.HTTPError):
        return f'error HTTP {exc.code}'
    return type(exc).__name__

def check_torch_attention(torch):
    # Diffusers 0.35.2's native attention passes enable_gqa even when false.
    # Prove the installed runtime understands it before downloading Wan.
    q = torch.ones((1, 2, 4, 8), dtype=torch.float32)
    torch.nn.functional.scaled_dot_product_attention(q, q, q, enable_gqa=False)

def load_pipeline(deadline, progress):
    progress.set('Instalando dependencias de video', 8)
    # Pinned runtime libraries. The base image supplies CUDA 12.4 and PyTorch 2.5.1.
    subprocess.run([sys.executable, '-m', 'pip', 'install', '--disable-pip-version-check',
                    'diffusers==0.35.2', 'transformers==4.51.3', 'accelerate==1.10.1',
                    'huggingface-hub==0.34.4', 'sentencepiece==0.2.0', 'ftfy==6.3.1',
                    'imageio==2.37.0', 'imageio-ffmpeg==0.6.0', 'Pillow==11.3.0', 'numpy==1.26.4'],
                   check=True, timeout=remaining(deadline))
    progress.set('Verificando CUDA y BF16', 16)
    import torch
    from diffusers import AutoencoderKLWan, WanImageToVideoPipeline
    check_torch_attention(torch)
    if not torch.cuda.is_available() or not torch.cuda.is_bf16_supported():
        raise RuntimeError('No supported CUDA BF16 device')
    progress.set('Descargando y cargando pesos de Wan', 24)
    vae = AutoencoderKLWan.from_pretrained(MODEL, revision=REVISION, subfolder='vae', torch_dtype=torch.float32)
    pipeline = WanImageToVideoPipeline.from_pretrained(MODEL, revision=REVISION, vae=vae,
                 torch_dtype=torch.bfloat16, image_encoder=None, image_processor=None, expand_timesteps=True)
    pipeline.enable_model_cpu_offload()
    # diffusers 0.35.2 has a Wan TI2V tiled VAE tensor mismatch (#12529).
    # Keep VAE untiled on this version; the low-cost profile limits frame area.
    return pipeline

def frame_size(orientation, pilot):
    width, height = (480, 864) if pilot else (704, 1280)
    return (width, height) if orientation == 'portrait' else (height, width)

def generate_clip(manifest, pipeline, deadline, progress):
    import torch
    from PIL import Image, ImageOps
    from diffusers.utils import export_to_video
    if manifest.get('recipe') != 'wan22-image-to-video' or manifest.get('workload') != 'video':
        raise ValueError('Unsupported recipe')
    options = validate_options(manifest.get('options', {}))
    urls = manifest.get('inputUrls', [])
    prompt = manifest.get('prompt', '')
    if len(urls) != 1 or not isinstance(prompt, str) or not 3 <= len(prompt.strip()) <= 1500:
        raise ValueError('One image and a prompt are required')
    output = manifest['output']
    if output['contentType'] != 'video/mp4':
        raise ValueError('MP4 output required')
    progress.set('Preparando la fotografía', 39)
    Image.MAX_IMAGE_PIXELS = 30_000_000
    validate_public_url(urls[0])
    with urllib.request.build_opener(PublicRedirects).open(urls[0], timeout=min(60, remaining(deadline))) as response:
        image_bytes = response.read(LIMIT + 1)
    if len(image_bytes) > LIMIT:
        raise ValueError('Image exceeds 20 MB')
    image = Image.open(io.BytesIO(image_bytes))
    if image.width * image.height > 30_000_000:
        raise ValueError('Image exceeds 30 megapixels')
    image = ImageOps.exif_transpose(image).convert('RGB')
    pilot = manifest.get('budgetPilot') is True
    width, height = frame_size(options['orientation'], pilot)
    steps = options['steps']
    guidance = 1.0 if pilot else options['guidance']
    image = (ImageOps.fit(image, (width, height)) if options['fit'] == 'cover'
             else ImageOps.pad(image, (width, height), color='black'))
    progress.set('Codificando foto e iniciando inferencia CUDA', 45)
    # A sparse heartbeat makes the denoising and VAE stages distinguishable.
    def step_end(_pipe, step, _timestep, callback_kwargs):
        remaining(deadline)
        if step + 1 == steps:
            progress.set('Decodificando cuadros con VAE', 85)
        elif step == 0 or (step + 1) % 10 == 0:
            progress.set(f'Generando cuadros · paso {step + 1}/{steps}',
                         46 + int(38 * (step + 1) / steps))
        return callback_kwargs
    frames = pipeline(image=image, prompt=prompt.strip(), negative_prompt=options['negativePrompt'],
                      width=width, height=height, num_frames=options['duration'] * 24 + 1,
                      num_inference_steps=steps, guidance_scale=guidance,
                      generator=torch.Generator(device='cpu').manual_seed(options['seed']),
                      callback_on_step_end=step_end).frames[0]
    progress.set('Codificando el MP4', 90)
    path = Path('/tmp/nayla-video.mp4')
    # The model requires 4n+1 frames; remove the last to export exactly 3 or 5 seconds.
    export_to_video(frames[:options['duration'] * 24], str(path), fps=24, macro_block_size=1)
    if not path.is_file() or path.stat().st_size <= 0:
        raise RuntimeError('Empty output')
    progress.set('Guardando video en R2', 96)
    for attempt in range(3):
        try:
            with path.open('rb') as data:
                upload = urllib.request.Request(output['uploadUrl'], data=data, method='PUT', headers={
                    'Content-Type': 'video/mp4', 'Content-Length': str(path.stat().st_size)})
                with urllib.request.urlopen(upload, timeout=min(120, remaining(deadline))) as response:
                    response.read()
            break
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2)
    print('Video uploaded', flush=True)
    path.unlink(missing_ok=True)

def main(manifest_url):
    pipeline = None
    last_generation = None
    while True:
        manifest = fetch_manifest(manifest_url)
        action = manifest.get('action', 'generate')
        if action == 'stop':
            return
        if action == 'wait' or manifest.get('generationId') == last_generation:
            time.sleep(3)
            continue
        deadline = datetime.datetime.fromisoformat(manifest['deadline'].replace('Z', '+00:00')).timestamp() - 30
        signal.signal(signal.SIGALRM, alarm_handler)
        signal.alarm(remaining(deadline))
        progress = Progress(manifest)
        try:
            if pipeline is None:
                pipeline = load_pipeline(deadline, progress)
            generate_clip(manifest, pipeline, deadline, progress)
            send_result(manifest, 'completed')
            last_generation = manifest['generationId']
        except Exception as exc:
            reason = safe_reason(exc)
            send_result(manifest, 'failed', f'{progress.stage}: {reason}')
            raise
        finally:
            signal.alarm(0)

if __name__ == '__main__':
    try:
        main(sys.argv[1])
    except Exception as exc:
        print('Video worker failed: ' + type(exc).__name__, file=sys.stderr)
        sys.exit(1)
