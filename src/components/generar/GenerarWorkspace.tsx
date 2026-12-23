import { Suspense, lazy, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FirebaseSession } from '../../lib/firebaseClient';
import EngineCarousel,{CategoryArt} from './EngineCarousel';
import StudioLaunch,{useStudioLaunch} from './StudioLaunch';
import StudioGroupLogo from './StudioGroupLogo';
import StudioTypography from './StudioTypography';
import StudioNaylaLogo from './StudioNaylaLogo';
import StudioControlStyles from './StudioControlStyles';
import StudioPreferences from './StudioPreferences';
import GenerarStyles from './GenerarStyles';
import { ModuleBreaker } from './ModuleBreaker';
import type {
  GenerarEngine,
  GenerarMediaItem,
  GenerarModule,
  GenerarModuleContext,
  Generar3DStudioContext,
} from './types';

const ApiWorkspace = lazy(() => import('./api/ApiWorkspace'));
const GpuWorkspace = lazy(() => import('./gpu/GpuWorkspace'));
const CpuWorkspace = lazy(() => import('./cpu/CpuWorkspace'));
type StudioEngine = GenerarEngine | 'cpu';

type Props = {
  onClose: () => void;
  onHome?:()=>void;
  initialGpuVideo?: boolean;
  session: FirebaseSession | null;
  projectId: string | null;
  threadId: string | null;
  onUseMedia?: (item: GenerarMediaItem) => void | Promise<void>;
  mediaLibrary?: GenerarMediaItem[];
  selectedMediaIds?: string[];
  threeDStudio?: Generar3DStudioContext;
};

export default function GenerarWorkspace({
  onClose,
  onHome,
  initialGpuVideo = false,
  session,
  projectId,
  threadId,
  onUseMedia,
  mediaLibrary,
  selectedMediaIds,
  threeDStudio,
}: Props) {
  const [engine, setEngine] = useState<StudioEngine | null>(initialGpuVideo ? 'gpu' : null);
  const [module, setModule] = useState<GenerarModule | null>(initialGpuVideo ? 'video' : null);
  const launch = useStudioLaunch();
  const openModule = (next:GenerarModule|null) => {if(!next){setModule(null);return;}launch.open({title:({imagen:'Imagen',video:'Video',audio:'Audio',musica:'Música','3d':'3D'})[next],subtitle:engine?.toUpperCase(),icon:<CategoryArt name={next}/>},()=>setModule(next));};

  const chooseEngine = (next: StudioEngine, initialModule?: GenerarModule) => {
    setModule(initialModule || null);
    setEngine(next);
  };

  const goBack = () => {
    if (module) {setModule(null);return;}
    if (engine) {
      setModule(null);
      setEngine(null);
      return;
    }
    onClose();
  };

  const videoStudio = engine === 'gpu' && module === 'video';
  const immersiveAudio = engine === 'api' && module === 'audio';

  const context: GenerarModuleContext = {
    session,
    projectId,
    threadId,
    onUseMedia,
    mediaLibrary,
    selectedMediaIds,
    threeDStudio,
    onReturnToNayla: onClose,
  };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="generar-workspace" data-nayla-isolate={videoStudio ? "" : undefined} data-no-edge-swipe role="dialog" aria-modal="true" aria-label={videoStudio ? "Nayla Video Studio" : "Generar"}>
      <GenerarStyles /><StudioControlStyles/>

      <header className="generar-header" style={immersiveAudio?{height:48,flexBasis:48}:undefined}>
        <button
          type="button"
          className="generar-icon-button glass-glow-button"
          onClick={goBack}
          aria-label="Volver"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <div className="generar-header-copy">
          <div style={{display:"flex",alignItems:"center",gap:8}}><StudioNaylaLogo width={72}/><StudioGroupLogo width={72}/></div>
          <strong>{videoStudio ? 'VIDEO STUDIO' : immersiveAudio ? 'NAYLA AUDIO' : engine ? (engine === 'api' ? 'NAYLA CLOUD' : engine === 'cpu' ? 'NAYLA CPU' : 'NAYLA COMPUTE') : 'MOTORES'}</strong>
        </div>

        {onHome&&<button className="generar-icon-button glass-glow-button" aria-label="Inicio" type="button" onClick={onHome}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="m3 10 9-7 9 7v11h-7v-7h-4v7H3z"/></svg></button>}
        <StudioPreferences accountEmail={session?.user?.email}/>
        <button
          type="button"
          className="generar-icon-button glass-glow-button"
          onClick={onClose}
          aria-label="Cerrar"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </header>

      {!engine ? (
        <EngineCarousel onSelect={chooseEngine} catalogMode="integrated" session={session} />
      ) : (
        <Suspense fallback={<div className="generar-loading">Cargando módulo…</div>}>
          <ModuleBreaker
            key={engine + ':' + (module || 'home')}
            moduleKey={engine + ':' + (module || 'home')}
            onReset={() => setModule(null)}
          >
            {engine === 'api' ? (
              <ApiWorkspace activeModule={module} onModule={openModule} context={context} />
            ) : engine === 'cpu' ? (
              <CpuWorkspace activeModule={module} onModule={openModule} context={context} />
            ) : (
              <GpuWorkspace activeModule={module} onModule={openModule} context={context} />
            )}
          </ModuleBreaker>
        </Suspense>
      )}
      <StudioLaunch info={launch.intro} onCancel={launch.cancel}/><StudioTypography/>
    </div>, document.body
  );
}
