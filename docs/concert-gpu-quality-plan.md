# Concert GPU: quality-first evaluation (not enabled)
 
The current Wan TI2V 5B worker is silent and accepts one image. Do not change its recipe in place. No paid GPU is authorized by this plan. Model downloads and production activation remain pending.
 
## Candidates
- Wan-AI/Wan2.2-S2V-14B: primary downloadable audio-to-video candidate, official 480p/720p and single 80 GB VRAM guidance. https://github.com/Wan-Video/Wan2.2
- MeiGen-AI/InfiniteTalk: long audio-driven performance and video dubbing candidate. https://github.com/MeiGen-AI/InfiniteTalk
- MuseTalk 1.5: repair lip sync of existing performance footage; not a full-body renderer. https://github.com/TMElyralab/MuseTalk
- Demucs htdemucs_ft (four stems) and htdemucs_6s (six stems, experimental piano/guitar): https://github.com/facebookresearch/demucs
- Managed comparison: OmniHuman 2.0 (Hedra), fal OmniHuman, and fal LTX audio-to-video. Use identical licensed inputs. Model quality is not yet measured.
 
## Worker preparation
Build and test a separate immutable image for each workload; pin upstream source, dependencies and model weight revisions, verify model licenses and checksums. Do not download all weights onto every rental. Keep images/caches outside ephemeral instances only if explicitly approved. Benchmark first with one 10-second vocal excerpt and full-body reference, constant framing, guitar, clean green background. Use 80 GB VRAM and initially estimate >=128 GB host RAM and >=150 GB disk, verify actual model footprint before quoting. Record boot/download/inference/upload times, billed cost, identity, lips, hands, temporal consistency and chroma edge quality. Compare against managed API on the same excerpt. No automatic fallback to a higher-priced provider.
 
## Production gates
- Existing caps ($0.40/job, $0.60/h defaults) remain unchanged. A larger budget requires explicit approval, quote including boot and storage. If the cap cannot fit a job, reject before renting.
- Use owned project input references and signed HTTPS R2 links. Never give the worker cloud credentials. Verify exact output length, codec, size, and R2 registration before reporting success.
- The current worker contract accepts one output artifact: stems require a separately designed multi-artifact manifest or verified archive ingestion. Do not label the current silent worker as lip-sync capable.
- Use one rental for a confirmed batch only, with fixed hard deadline, then DELETE/terminate. Do not leave an idle session for a completed batch. Keep retryable provider ID on cleanup failure. Verify deletion with provider and retain billing receipt. No persistent provider volumes. Preserve R2 outputs. Deletion does not certify physical forensic erasure.
- Tests: creation failure after provider assigns ID, DB failure, price changes, cancellation, provider deletion failure, cron retry, duplicate callback, R2 failure, actual provider reconciliation for orphan resources and atomic concurrency reservation.
- Preserve existing UI and live concert; gate new routes until runtime smoke test and license checks. Do not treat this document as implemented audio-to-video.
