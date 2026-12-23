import AudioAppWorkbench from '../../audio-apps/AudioAppWorkbench';
import type {GenerarModuleProps} from '../../types';
export default function GpuAudioModule({context}:GenerarModuleProps){return <AudioAppWorkbench context={context} kind="gpu"/>;}
