import { describe, expect, it } from 'vitest';
import {
  buildRecipeBootstrap,
  getGpuRecipePlan,
  validateRecipeInputs,
} from '../lib/gpu/recipes';
import { resolveGpuExecutionPlan } from '../lib/gpu/planner';

describe('GPU recipes', () => {
  it('enables TripoSR only for the explicit image-to-3D recipe', () => {
    const plan = getGpuRecipePlan('3d', 'triposr-image-to-3d');

    expect(plan).not.toBeNull();
    expect(plan?.profile.minGpuRamGb).toBe(8);
    expect(plan?.profile.outputExtension).toBe('glb');
    expect(plan?.workerImage).toContain('pytorch/pytorch');
    expect(buildRecipeBootstrap(plan!)).toContain('/opt/nayla/run-job');

    expect(getGpuRecipePlan('3d', 'unknown-recipe')).toBeNull();
    expect(getGpuRecipePlan('video', 'triposr-image-to-3d')).toBeNull();
  });

  it('enables ACE-Step music with a pinned official worker image', () => {
    const plan = getGpuRecipePlan('audio', 'ace-step-music');

    expect(plan).not.toBeNull();
    expect(plan?.workerImage).toBe('ghcr.io/ace-step/ace-step-1.5:0.1.8');
    expect(plan?.profile.minGpuRamGb).toBe(8);
    expect(plan?.profile.diskGb).toBe(35);
    expect(plan?.profile.outputExtension).toBe('wav');
    expect(plan?.profile.outputContentType).toBe('audio/wav');
    expect(plan?.minInputs).toBe(0);
    expect(plan?.maxInputs).toBe(0);
    expect(buildRecipeBootstrap(plan!)).toContain('/opt/nayla/run-job');

    expect(() => validateRecipeInputs(plan!, [])).not.toThrow();
    expect(() =>
      validateRecipeInputs(plan!, ['https://cdn.example/input.wav'])
    ).toThrow('no acepta archivos');
  });

  it('uses the CUDA 12.4 Wan runtime with native GQA keyword support', () => {
    const plan = getGpuRecipePlan('video', 'wan22-image-to-video')!;
    expect(plan.workerImage).toBe('pytorch/pytorch:2.5.1-cuda12.4-cudnn9-runtime');
    expect(plan.profile.workerImage).toBe(plan.workerImage);
    expect(plan.profile.cudaWorker?.minCuda).toBe(12.4);
  });

  it('bounds the Wan bootstrap and reports installation failure before the worker runs', () => {
    const script = buildRecipeBootstrap(getGpuRecipePlan('video', 'wan22-image-to-video')!);
    expect(script).toContain('for attempt in range(3)');
    expect(script).toContain('timeout=15');
    expect(script).toContain('NAYLA_GPU_CALLBACK_URL');
    expect(script).toContain('"status": "failed"');
    expect(script).toContain('raise SystemExit(1)');
  });

  it('never lets a recipe relax the global hourly price cap', () => {
    const original = process.env.VAST_MAX_HOURLY_USD;
    process.env.VAST_MAX_HOURLY_USD = '0.20';

    try {
      const plan = resolveGpuExecutionPlan({
        workload: '3d',
        recipe: 'triposr-image-to-3d',
        inputUrls: ['https://cdn.example/model-input.png'],
      });

      expect(plan.profile.maxHourlyUsd).toBe(0.20);
      expect(plan.workerImage).toContain('pytorch/pytorch');
    } finally {
      if (original === undefined) delete process.env.VAST_MAX_HOURLY_USD;
      else process.env.VAST_MAX_HOURLY_USD = original;
    }
  });

  it('requires exactly one public HTTPS input for TripoSR', () => {
    const plan = getGpuRecipePlan('3d', 'triposr-image-to-3d')!;

    expect(() =>
      validateRecipeInputs(plan, ['https://cdn.example/model-input.png'])
    ).not.toThrow();

    expect(() => validateRecipeInputs(plan, [])).toThrow('requiere exactamente');
    expect(() =>
      validateRecipeInputs(plan, [
        'https://cdn.example/a.png',
        'https://cdn.example/b.png',
      ])
    ).toThrow('requiere exactamente');

    expect(() =>
      validateRecipeInputs(plan, ['http://cdn.example/input.png'])
    ).toThrow('HTTPS');

    expect(() =>
      validateRecipeInputs(plan, ['https://127.0.0.1/private.png'])
    ).toThrow('pública');
  });
});
