# Foto + audio: Wan2.2 S2V 14B

This recipe uses the [official Wan2.2 CLI](https://github.com/Wan-Video/Wan2.2#run-speech-to-video-generation)
pinned to `1ea34ff48f87168174e12956e200b1d908b1c5ff` and the
[official Apache-2.0 weights](https://huggingface.co/Wan-AI/Wan2.2-S2V-14B/tree/dab4e9c55bbe4c8c4d03db1c2c98c7f0ac9c454b)
(49.1 GB in the Hub tree). The authenticated studio endpoint receives an owned
photo and MP3 (private R2). It supports 3 or 5 seconds from the start of the
input, one result, 480-level portrait (480×832) or landscape (832×480) at
16 fps, 30/50 denoising steps, guidance and seed. S2V uses its original negative
prompt. It does not use TTS. The result remuxes the original uploaded MP3
(from time zero, encoded AAC), not a synthetic voice. The worker validates
the video and audio durations/starting timestamps before R2 upload. Correct
visual lip sync, wardrobe and framing are separate QA criteria, not promises.

## Activate without accidentally renting hardware

1. The main-branch push runs **Wan S2V worker (CPU validation)** with publication off; you can also run it manually with publish off.
   This builds the Docker image, compiles the pinned CLI source, checks core imports and the H.264 encoder, and runs real FFmpeg preparation and mux tests. Upstream imports CUDA even for --help, so loading Wan and the inference step are verified separately on a GPU.
   The workflow does not download weights or use paid GPU runners.
2. When the checks pass, run it on `main` with publication on. Copy the emitted
   OCI digest, not the mutable tag. If GHCR makes a new package private by default,
   the package owner must allow public pulls of this code-only worker before Vast
   can fetch it. The package contains no user files, account keys or model weights.
   Do not store a registry token in job manifests or expose another package.
3. Verify that the cleanup scheduler can call the production endpoint and that it is authenticated before enabling S2V. Do not flip the flag if the current scheduler is still unauthenticated; migrate scheduler and endpoint together to preserve the running I2V cleanup. See [GPU contract](gpu-worker-contract.md). In Vercel set
   `NAYLA_WAN_S2V_WORKER_IMAGE` to the verified `ghcr.io/...@sha256:...`,
   `NAYLA_WAN_S2V_MAX_HOURLY_USD` and `NAYLA_WAN_S2V_MAX_JOB_USD` to
   the separately approved S2V ceilings, and `NAYLA_WAN_S2V_ENABLED=true`.
   The capability stays unavailable without all parameters and `CRON_SECRET`.
4. With an owned photo and MP3, request a live quote. Quote does not reserve.
   Eligibility is one full amd64 NVIDIA A100/H100/H200 with at least 80 GB VRAM
   and CUDA 12.4, 96 GB RAM and 120 GB available disk. Inference can use up to
   a 45-minute generation lease plus configured boot grace; cost shown is an
   estimate, and the API will not automatically switch cards or raise limits.
   Slow cold downloads and network charges can affect actual billing.
5. On separate approval of the specific provider/card, maximum spend and runtime,
   run one 3-second demonstration. Verify rendering, actual synchronization and
   full-body framing visually, then remove the instance through the studio and
   confirm by provider API that it is gone. If the model cannot finish within
   budget, do not expand limits or pick another machine without approval.

The application gate does not establish the scheduler is live or the publisher
enabled OCI pulls. Verify both before setting the activation flag.
