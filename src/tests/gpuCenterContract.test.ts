import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('GPU center contract', () => {
  it('mounts the real GPU center from its own Studio home card, not the editor toolbar', () => {
    const tools = read('src/config/editorTools.tsx');
    const home = read('src/components/generar/StudioHome.tsx');
    const page = read('src/pages/index.tsx');
    expect(tools).toContain("id: 'gpu', nombre: 'CENTRO GPU'");
    expect(home).toContain("'Centro GPU'");
    expect(page).toContain("studioModule==='gpu'");
    expect(page).toContain('createPortal(<GpuCenter');
    expect(page).toContain('contextualEditorTools.map');
    expect(page).not.toContain('visibleMainTools.map');
    expect(read('src/pages/_app.tsx')).not.toContain('<GpuCenterLauncher');
  });

  it('loads active and historical jobs for the signed-in user', () => {
    const source = read('src/pages/api/gpu/overview.ts');
    expect(source).toContain('requireFirebaseUser');
    expect(source).toContain('listGpuJobsForUser');
    expect(source).toContain('activeCount');
    expect(source).toContain('historyCost');
    expect(source).toContain('currentCostEstimate');
  });

  it('keeps destructive actions behind the existing confirmed cancel endpoint', () => {
    const source = read('src/components/GpuCenter.tsx');
    expect(source).toContain("'/api/gpu/jobs/cancel'");
    expect(source).toContain('confirmDestroy: true');
    expect(source).toContain('window.confirm');
  });
});

describe('TripoSR full-body quality defaults', () => {
  it('adds extra subject margin and increases mesh resolution without requiring a stronger GPU', () => {
    const worker = read('gpu-workers/triposr/run-job.sh');
    expect(worker).toContain('QUALITY_MODE');
    expect(worker).toContain('FOREGROUND_RATIO="0.72"');
    expect(worker).toContain('MC_RESOLUTION="384"');
    expect(worker).toContain('--foreground-ratio "$FOREGROUND_RATIO"');
    expect(worker).toContain('--mc-resolution "$MC_RESOLUTION"');
    expect(worker).toContain('Preparando cuerpo completo');
  });
});


describe('GPU mobile overlay', () => {
  it('renders the modal outside the editor toolbar and links directly to GPU video', () => {
    const page = read('src/pages/index.tsx');
    expect(page).toContain('createPortal(<GpuCenter');
    expect(page).toContain('document.body');
    expect(page).toContain('nayla:open-gpu-video');
    expect(page).toContain('initialGpuVideo={directGpuVideo > 0}');
    expect(read('src/components/generar/GenerarWorkspace.tsx')).toContain("initialGpuVideo ? 'video' : null");
  });
  it('uses a scrollable full-viewport surface and isolates editor gestures', () => {
    const center = read('src/components/GpuCenter.tsx');
    expect(center).toContain('data-no-edge-swipe');
    expect(center).toContain('overflow-y:auto');
    expect(center).toContain('GENERAR VIDEO · SUBIR FOTO');
    expect(read('src/components/generar/GenerarStyles.tsx')).toContain('height: 100dvh');
  });
});
