import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildVideoPrompt, videoStudioModes } from '../lib/gpu/videoStudio';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
describe('GPU Video Studio', () => {
  it('does not advertise photo with audio, text, or any unavailable workflow as executable', () => {
    expect(videoStudioModes.filter((mode) => mode.enabled).map((mode) => mode.id)).toEqual(['image']);
    expect(videoStudioModes.find((mode) => mode.id === 'sing')?.enabled).toBe(false);
  });
  it('gates singing quotes on the server capability and requires a complete MP3 selection', () => {
    const studio = source('../components/generar/gpu/video/index.tsx');
    const hook = source('../components/generar/gpu/video/useGpuVideo.ts');
    expect(studio).toContain('!work.photoAudioReady || !soundtrack || audioTooShort');
    expect(studio).toContain('mode: "photo-audio" as const, audioMediaId: soundtrack!.id');
    expect(hook).toContain('result.capabilities?.photoAudio === true');
  });
  it('adds one camera direction without changing the input or exceeding the worker prompt limit', () => {
    expect(buildVideoPrompt('  Canta con el micrófono  ', 'free')).toBe('Canta con el micrófono');
    expect(buildVideoPrompt('  ', 'fixed')).toBe('');
    expect(buildVideoPrompt('x'.repeat(1500), 'fixed')).toHaveLength(1500);
    expect(buildVideoPrompt('Mantén proporciones.', 'lateral')).toBe('La cámara se desplaza suavemente de lado. Mantén proporciones.');
  });
  it('isolates Video Studio and the dashboard from the editor without removing editor features', () => {
    expect(source('../components/generar/GenerarWorkspace.tsx')).toContain("engine === 'gpu' && module === 'video'");
    expect(source('../components/generar/GenerarStyles.tsx')).toContain('body:has(> [data-nayla-isolate]) > #__next');
    expect(source('../components/GpuCenter.tsx')).toContain('data-nayla-isolate');
  });
  it('places a single execution control outside the cards and requires the selected card to be available', () => {
    const panel = source('../components/generar/gpu/GpuQuotePanel.tsx');
    expect(panel.match(/onClick=\{confirmCurrent\}/g)).toHaveLength(1);
    expect(panel).toContain('quote.cards?.length ? selected?.available');
    expect(panel).toContain('deadline > Date.now()');
    expect(panel).toContain('!expired && selected?.available');
    expect(panel).toContain('outline:3px solid white');
  });
});
