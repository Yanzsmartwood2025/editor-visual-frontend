# CUDA, PyTorch, and the compiled FlashAttention wheel must share the same ABI.
FROM pytorch/pytorch:2.4.0-cuda12.4-cudnn9-devel
ARG WAN_COMMIT=1ea34ff48f87168174e12956e200b1d908b1c5ff
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/opt/nayla PATH=/usr/local/bin:/opt/conda/bin:/usr/bin:/bin
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ffmpeg git ca-certificates libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/* \
    && git init /opt/Wan2.2 && git -C /opt/Wan2.2 fetch --depth=1 https://github.com/Wan-Video/Wan2.2.git "$WAN_COMMIT" \
    && git -C /opt/Wan2.2 checkout --detach FETCH_HEAD && rm -rf /opt/Wan2.2/.git
RUN pip install --no-cache-dir \
      'numpy==1.26.4' 'torchaudio==2.4.0' 'opencv-python-headless==4.11.0.86' 'diffusers==0.35.2' \
      'transformers==4.53.3' 'accelerate==1.10.1' 'huggingface-hub==0.34.4' 'peft==0.17.1' \
      'Pillow==11.3.0' 'sentencepiece==0.2.0' 'easydict==1.13' 'ftfy==6.3.1' \
      'dashscope==1.24.2' 'imageio==2.37.0' 'imageio-ffmpeg==0.6.0' 'decord==0.6.0' \
      'librosa==0.11.0' 'einops==0.8.1' 'ninja==1.11.1.4' 'packaging==24.2' \
    && MAX_JOBS=2 pip install --no-cache-dir --no-build-isolation 'flash-attn==2.7.4.post1'
COPY gpu-workers/wan22/run-job.py /opt/nayla/wan_common.py
COPY --chmod=755 gpu-workers/wan22-s2v/run-job.py /opt/nayla/run-job.py
# Upstream initializes CUDA at import even for --help. CPU CI verifies imports
# that do not require a driver, CLI syntax, and real FFmpeg encoders instead.
RUN ln -sf /usr/bin/ffmpeg /usr/local/bin/ffmpeg && ln -sf /usr/bin/ffprobe /usr/local/bin/ffprobe \\
    && ln -s /opt/nayla/run-job.py /opt/nayla/run-job \\
    && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q libx264 \\
    && python -c 'import torch, torchaudio, torchvision, diffusers, peft, transformers, flash_attn' \\
    && python -m py_compile /opt/Wan2.2/generate.py /opt/nayla/run-job.py
