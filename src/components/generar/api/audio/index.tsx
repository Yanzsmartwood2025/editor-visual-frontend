import AudioAppWorkbench from '../../audio-apps/AudioAppWorkbench';
import { useEffect, useMemo, useRef, useState } from 'react';
import { firebaseHeaders } from '../../../../lib/apiClient';
import { signOutFirebase } from '../../../../lib/firebaseClient';
import { uploadMediaFilesToBodega } from '../../../../lib/mediaUpload';
import type { GenerarMediaItem, GenerarModuleProps } from '../../types';

type AudioTool =
  | 'tts'
  | 'clone'
  | 'voice_change'
  | 'voice_isolation'
  | 'speech_to_text'
  | 'sound_effects'
  | 'dialogue'
  | 'voice_design'
  | 'dubbing';

type ExecutableMode =
  | 'tts'
  | 'voice_change'
  | 'voice_isolation'
  | 'speech_to_text'
  | 'sound_effects'
  | 'text_to_dialogue';

type JobState = {
  id: string;
  status: string;
  galleryItem?: GenerarMediaItem | null;
  outputUrl?: string | null;
  textOutput?: string | null;
  error?: string | null;
};

type VoiceItem = {
  id: string;
  name: string;
  category?: 'catalog' | 'cloned' | 'system' | null;
  description?: string | null;
  language?: string | null;
  previewUrl?: string | null;
  labels?: Record<string, string>;
  isOwner?: boolean;
  redundancy?: number;
  requiresVerification?: boolean;
};

type Phase = 'idle' | 'planning' | 'awaiting' | 'running' | 'completed' | 'failed';
type AudioToolAvailability = Partial<Record<AudioTool, boolean>>;
type AudioPage = 'home' | 'voices' | AudioTool;
type VoiceFilter = 'all' | 'automatic' | 'mine' | 'es' | 'en';

const terminal = new Set(['completed', 'failed', 'cancelled']);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const tools: Array<{
  id: AudioTool;
  label: string;
  description: string;
  glyph: string;
  ready: boolean;
}> = [
  { id: 'tts', label: 'VOZ', description: 'Texto → voz', glyph: 'VO', ready: true },
  { id: 'clone', label: 'CLONAR', description: 'Muestras → voz', glyph: 'CL', ready: true },
  { id: 'voice_change', label: 'CAMBIAR', description: 'Audio → otra voz', glyph: 'CV', ready: true },
  { id: 'voice_isolation', label: 'AISLAR', description: 'Limpiar voz', glyph: 'AI', ready: true },
  { id: 'speech_to_text', label: 'TEXTO', description: 'Audio → texto', glyph: 'TX', ready: true },
  { id: 'sound_effects', label: 'EFECTOS', description: 'Texto → sonido', glyph: 'FX', ready: true },
  { id: 'dialogue', label: 'DIÁLOGO', description: 'Texto → diálogo', glyph: 'DG', ready: true },
  { id: 'voice_design', label: 'DISEÑAR', description: 'Crear una voz', glyph: 'DV', ready: false },
  { id: 'dubbing', label: 'DOBLAJE', description: 'Audio/video → idioma', glyph: 'DB', ready: false },
];

const executableModeFor = (tool: AudioTool): ExecutableMode | null => {
  if (tool === 'tts') return 'tts';
  if (tool === 'voice_change') return 'voice_change';
  if (tool === 'voice_isolation') return 'voice_isolation';
  if (tool === 'speech_to_text') return 'speech_to_text';
  if (tool === 'sound_effects') return 'sound_effects';
  if (tool === 'dialogue') return 'text_to_dialogue';
  return null;
};

const toolNeedsVoice = (tool: AudioTool) =>
  tool === 'tts' || tool === 'voice_change' || tool === 'dialogue';

const toolNeedsInput = (tool: AudioTool) =>
  tool === 'voice_change' || tool === 'voice_isolation' || tool === 'speech_to_text';

const toolUsesText = (tool: AudioTool) => tool === 'tts' || tool === 'dialogue';

const uniqueMedia = (items: GenerarMediaItem[]) => {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item?.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
};

const formatAudioClock = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
};

const mediaFormatLabel = (item: GenerarMediaItem | null) => {
  const fileName = String(item?.nombre || '').toLowerCase();
  if (fileName.endsWith('.wav')) return 'WAV';
  if (fileName.endsWith('.ogg')) return 'OGG';
  if (fileName.endsWith('.flac')) return 'FLAC';
  if (fileName.endsWith('.m4a')) return 'M4A';
  const contentType = String(item?.metadata?.contentType || '').toLowerCase();
  if (contentType.includes('wav')) return 'WAV';
  if (contentType.includes('ogg')) return 'OGG';
  if (contentType.includes('flac')) return 'FLAC';
  if (contentType.includes('mp4')) return 'M4A';
  return 'MP3';
};

function NaylaAudioResultPlayer({
  src,
}: {
  src: string;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);

  const bars = useMemo(
    () =>
      Array.from({ length: 54 }, (_, index) => {
        const wave = Math.abs(
          Math.sin(index * 0.73) * 0.52 +
          Math.cos(index * 0.31) * 0.28 +
          Math.sin(index * 1.17) * 0.2
        );
        return 24 + Math.round(wave * 70);
      }),
    []
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = muted;
  }, [volume, muted]);

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      await audio.play();
    } else {
      audio.pause();
    }
  };

  const seekToRatio = (ratio: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const next = Math.max(0, Math.min(1, ratio)) * audio.duration;
    audio.currentTime = next;
    setCurrent(next);
  };

  const progress = duration > 0 ? Math.max(0, Math.min(1, current / duration)) : 0;

  return (
    <div className="generar-nayla-player">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration;
          setDuration(Number.isFinite(value) ? value : 0);
        }}
        onDurationChange={(event) => {
          const value = event.currentTarget.duration;
          if (Number.isFinite(value)) setDuration(value);
        }}
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime || 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />

      <button
        type="button"
        className="generar-nayla-wave"
        aria-label="Mover posición del audio"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          seekToRatio((event.clientX - rect.left) / Math.max(1, rect.width));
        }}
      >
        {bars.map((height, index) => (
          <i
            key={index}
            className={index / bars.length <= progress ? 'played' : ''}
            style={{ height: `${height}%` }}
          />
        ))}
        <span className="generar-nayla-wave-cursor" style={{ left: `${progress * 100}%` }} />
      </button>

      <div className="generar-nayla-player-controls">
        <button
          type="button"
          className="generar-nayla-play"
          aria-label={playing ? 'Pausar audio' : 'Reproducir audio'}
          onClick={() => void togglePlayback()}
        >
          {playing ? 'Ⅱ' : '▶'}
        </button>

        <span className="generar-nayla-time">
          {formatAudioClock(current)} <em>/</em> {formatAudioClock(duration)}
        </span>

        <input
          className="generar-nayla-seek"
          type="range"
          min={0}
          max={duration || 1}
          step={0.01}
          value={Math.min(current, duration || 1)}
          onChange={(event) => {
            const audio = audioRef.current;
            if (!audio) return;
            const value = Number(event.target.value);
            audio.currentTime = value;
            setCurrent(value);
          }}
          aria-label="Posición del audio"
        />

        <button
          type="button"
          className="generar-nayla-volume-button"
          aria-label={muted ? 'Activar sonido' : 'Silenciar'}
          onClick={() => setMuted((value) => !value)}
        >
          {muted || volume === 0 ? '×)' : '◖))'}
        </button>

        <input
          className="generar-nayla-volume"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          onChange={(event) => {
            const next = Number(event.target.value);
            setVolume(next);
            if (next > 0) setMuted(false);
          }}
          aria-label="Volumen"
        />
      </div>
    </div>
  );
}

export default function ApiAudioModule({ context }: GenerarModuleProps) {
  const { session, projectId, threadId, onUseMedia, mediaLibrary = [] } = context;
  const [activeTool, setActiveTool] = useState<AudioTool>('tts');
  const [page, setPage] = useState<AudioPage>('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [voiceSearch, setVoiceSearch] = useState('');
  const [voiceFilter, setVoiceFilter] = useState<VoiceFilter>('all');
  const [text, setText] = useState('');
  const [language, setLanguage] = useState<'es' | 'en'>('es');
  const [phase, setPhase] = useState<Phase>('idle');
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<JobState | null>(null);
  const [message, setMessage] = useState('');
  const [voices, setVoices] = useState<VoiceItem[]>([]);
  const [voicesLoading, setVoicesLoading] = useState(false);
  const [toolAvailability, setToolAvailability] = useState<AudioToolAvailability>({});
  const [selectedVoiceId, setSelectedVoiceId] = useState('');
  const [localAudioItems, setLocalAudioItems] = useState<GenerarMediaItem[]>([]);
  const [selectedInputId, setSelectedInputId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [cloneName, setCloneName] = useState('');
  const [cloneDescription, setCloneDescription] = useState('');
  const [cloneSampleIds, setCloneSampleIds] = useState<string[]>([]);
  const [removeNoise, setRemoveNoise] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [cloneReady, setCloneReady] = useState(false);
  const [effectDurationSeconds, setEffectDurationSeconds] = useState<number | null>(null);
  const [effectLoop, setEffectLoop] = useState(false);
  const [effectPromptInfluence, setEffectPromptInfluence] = useState(0.3);
  const [processProgress, setProcessProgress] = useState(0);
  const [downloadingResult, setDownloadingResult] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const audioItems = useMemo(
    () =>
      uniqueMedia([
        ...mediaLibrary.filter((item) => item.tipo === 'audio'),
        ...localAudioItems.filter((item) => item.tipo === 'audio'),
      ]),
    [mediaLibrary, localAudioItems]
  );

  const voiceGroups = useMemo(() => {
    const automaticas = voices.filter((voice) => voice.category === 'system');
    const propias = voices.filter((voice) => voice.category === 'cloned' || voice.isOwner);
    const catalogo = voices.filter(
      (voice) => voice.category !== 'system' && voice.category !== 'cloned' && !voice.isOwner
    );
    return [
      { id: 'auto', label: 'NAYLA AUTOMÁTICAS', voices: automaticas },
      { id: 'mine', label: 'MIS VOCES', voices: propias },
      { id: 'catalog', label: 'CATÁLOGO', voices: catalogo },
    ].filter((group) => group.voices.length > 0);
  }, [voices]);

  const filteredVoiceGroups = useMemo(() => {
    const query = voiceSearch.trim().toLowerCase();
    return voiceGroups
      .map((group) => ({
        ...group,
        voices: group.voices.filter((voice) => {
          if (voiceFilter === 'automatic' && voice.category !== 'system') return false;
          if (voiceFilter === 'mine' && voice.category !== 'cloned' && !voice.isOwner) return false;
          if (voiceFilter === 'es' && !String(voice.language || '').toLowerCase().startsWith('es')) return false;
          if (voiceFilter === 'en' && !String(voice.language || '').toLowerCase().startsWith('en')) return false;
          if (!query) return true;
          const haystack = [
            voice.name,
            voice.description || '',
            voice.language || '',
            ...Object.values(voice.labels || {}),
          ].join(' ').toLowerCase();
          return haystack.includes(query);
        }),
      }))
      .filter((group) => group.voices.length > 0);
  }, [voiceGroups, voiceSearch, voiceFilter]);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (phase === 'completed') {
      setProcessProgress(100);
      return;
    }
    if (phase !== 'running' && phase !== 'planning') {
      if (phase === 'idle' || phase === 'failed') setProcessProgress(0);
      return;
    }

    setProcessProgress((current) => Math.max(current, phase === 'planning' ? 6 : 18));
    const timer = window.setInterval(() => {
      setProcessProgress((current) => {
        const ceiling = phase === 'planning' ? 24 : 92;
        if (current >= ceiling) return current;
        const step = Math.max(1, Math.ceil((ceiling - current) * 0.08));
        return Math.min(ceiling, current + step);
      });
    }, 700);
    return () => window.clearInterval(timer);
  }, [phase]);

  const resetExecution = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setJobId(null);
    setJob(null);
    setMessage('');
    setCloneReady(false);
    setProcessProgress(0);
    setPhase('idle');
  };

  const refreshVoices = async (preferredVoiceId?: string) => {
    if (!session) return;
    setVoicesLoading(true);
    try {
      const response = await fetch('/api/generar/audio-voices', {
        method: 'GET',
        headers: firebaseHeaders(session),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'No se pudo leer la biblioteca de voces.');

      const nextVoices = Array.isArray(payload?.voices) ? payload.voices : [];
      setToolAvailability(
        payload?.tools && typeof payload.tools === 'object'
          ? {
              tts: Boolean(payload.tools.tts),
              clone: Boolean(payload.tools.clone),
              voice_change: Boolean(payload.tools.voice_change),
              voice_isolation: Boolean(payload.tools.voice_isolation),
              speech_to_text: Boolean(payload.tools.speech_to_text),
              sound_effects: Boolean(payload.tools.sound_effects),
              dialogue: Boolean(payload.tools.dialogue),
              voice_design: false,
              dubbing: false,
            }
          : {}
      );
      setVoices(nextVoices);
      setSelectedVoiceId((current) => {
        if (preferredVoiceId && nextVoices.some((voice: VoiceItem) => voice.id === preferredVoiceId)) {
          return preferredVoiceId;
        }
        if (current && nextVoices.some((voice: VoiceItem) => voice.id === current)) return current;
        return nextVoices[0]?.id || '';
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setToolAvailability({});
      setMessage(error instanceof Error ? error.message : 'No se pudo leer la biblioteca de voces.');
    } finally {
      if (mountedRef.current) setVoicesLoading(false);
    }
  };

  useEffect(() => {
    void refreshVoices();
  }, [session]);

  const chooseTool = (tool: AudioTool) => {
    if (phase === 'running' || phase === 'planning') return;
    setActiveTool(tool);
    setPage(tool);
    setMenuOpen(false);
    setText('');
    setSelectedInputId('');
    setCloneReady(false);
    setMessage('');
    setJobId(null);
    setJob(null);
    setPhase('idle');
  };

  const choosePage = (next: AudioPage) => {
    if (phase === 'running' || phase === 'planning') return;
    if (next === 'voices') {
      setPage('voices');
      setMenuOpen(false);
      return;
    }
    if (next === 'home') {
      setPage('home');
      setMenuOpen(false);
      return;
    }
    chooseTool(next);
  };

  const handleReturnToNayla = () => {
    setAccountMenuOpen(false);
    setMenuOpen(false);
    context.onReturnToNayla?.();
  };

  const handleAudioSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutFirebase();
      setAccountMenuOpen(false);
      setMenuOpen(false);
      context.onReturnToNayla?.();
    } catch (error) {
      console.error('No se pudo cerrar la sesión de Nayla Audio.', error);
      setMessage('No se pudo cerrar la sesión. Intenta nuevamente.');
    } finally {
      setSigningOut(false);
    }
  };

  const handleUpload = async (files: FileList | null) => {
    if (!session || !files?.length) return;
    const selected = Array.from(files)
      .filter((file) => file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(file.name))
      .slice(0, 10);
    if (!selected.length) {
      setMessage('Selecciona archivos de audio compatibles.');
      setPhase('failed');
      return;
    }

    setUploading(true);
    setMessage('Subiendo audio a tu Bóveda privada…');
    try {
      const saved = await uploadMediaFilesToBodega({
        session,
        files: selected,
        existingItems: audioItems as any,
        forcedTipo: 'audio',
        fuente: 'generar-audio',
        projectId: projectId || undefined,
        threadId: threadId || undefined,
      });
      const normalized = saved as unknown as GenerarMediaItem[];
      setLocalAudioItems((current) => uniqueMedia([...current, ...normalized]));
      if (!selectedInputId && normalized[0]?.id) setSelectedInputId(normalized[0].id);
      setMessage(`${normalized.length} audio${normalized.length === 1 ? '' : 's'} guardado${normalized.length === 1 ? '' : 's'} en la Bóveda.`);
      setPhase('idle');
    } catch (error) {
      setPhase('failed');
      setMessage(error instanceof Error ? error.message : 'No se pudo subir el audio.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const applyJob = (next: JobState) => {
    if (!mountedRef.current) return;
    setJob(next);
    if (next.status === 'completed') {
      setProcessProgress(100);
      setPhase('completed');
      setMessage(
        next.textOutput
          ? 'Transcripción terminada.'
          : 'Resultado listo y guardado en la Bóveda.'
      );
    } else if (next.status === 'failed' || next.status === 'cancelled') {
      setProcessProgress(0);
      setPhase('failed');
      setMessage(next.error || 'La herramienta de audio no pudo completarse.');
    } else {
      setProcessProgress((current) => Math.max(current, next.status === 'queued' ? 38 : 62));
      setPhase('running');
      setMessage(next.status === 'queued' ? 'Trabajo en cola…' : 'Nayla Cloud está procesando el audio…');
    }
  };

  const poll = async (id: string, controller: AbortController) => {
    const startedAt = Date.now();
    const maxMs = 12 * 60 * 1000;

    while (!controller.signal.aborted && Date.now() - startedAt < maxMs) {
      await wait(1900);
      if (controller.signal.aborted) return;

      const response = await fetch('/api/media/jobs?id=' + encodeURIComponent(id), {
        headers: firebaseHeaders(session!),
        signal: controller.signal,
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'No se pudo consultar el trabajo.');

      const next = payload?.job as JobState | undefined;
      if (!next) throw new Error('Nayla no devolvió el estado del audio.');
      applyJob(next);
      if (terminal.has(next.status)) return;
    }

    if (!controller.signal.aborted) {
      setPhase('failed');
      setMessage('El proceso sigue tardando más de lo esperado. El trabajo puede continuar en segundo plano.');
    }
  };

  const prepareTool = async () => {
    if (!session) return;
    const mode = executableModeFor(activeTool);
    if (!mode) {
      setPhase('failed');
      setMessage('Esta herramienta todavía está en preparación.');
      return;
    }

    if (toolUsesText(activeTool) && !text.trim()) {
      setPhase('failed');
      setMessage('Escribe el texto que quieres trabajar.');
      return;
    }
    if (activeTool === 'sound_effects' && !text.trim()) {
      setPhase('failed');
      setMessage('Describe el sonido que quieres crear.');
      return;
    }
    if (toolNeedsInput(activeTool) && !selectedInputId) {
      setPhase('failed');
      setMessage('Selecciona o sube un audio de entrada.');
      return;
    }

    setProcessProgress(6);
    setPhase('planning');
    setJob(null);
    setMessage('Preparando herramienta…');

    try {
      const response = await fetch('/api/generar/audio-tool-plan', {
        method: 'POST',
        headers: firebaseHeaders(session, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          mode,
          ...(toolUsesText(activeTool) ? { text: text.trim() } : {}),
          ...(activeTool === 'sound_effects'
            ? {
                prompt: text.trim(),
                durationSeconds: effectDurationSeconds,
                loop: effectLoop,
                promptInfluence: effectPromptInfluence,
              }
            : {}),
          inputMediaId: toolNeedsInput(activeTool) ? selectedInputId : null,
          voiceId: toolNeedsVoice(activeTool) ? selectedVoiceId || null : null,
          language,
          projectId,
          threadId,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'No se pudo preparar la herramienta.');

      if (!payload?.ready || !payload?.jobId) {
        setJobId(null);
        setPhase('failed');
        setMessage(payload?.message || 'Esta herramienta todavía no está disponible.');
        return;
      }

      setJobId(payload.jobId);
      setPhase('awaiting');
      setMessage(payload.message || 'Lista para ejecutar.');
    } catch (error) {
      setPhase('failed');
      setMessage(error instanceof Error ? error.message : 'No se pudo preparar la herramienta.');
    }
  };

  const executePrepared = async () => {
    if (!session || !jobId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setProcessProgress(18);
    setPhase('running');
    setMessage('Iniciando Nayla Cloud…');

    try {
      const response = await fetch('/api/media/jobs', {
        method: 'POST',
        headers: firebaseHeaders(session, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ id: jobId }),
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok && response.status !== 422) {
        throw new Error(payload?.error || 'No se pudo iniciar la herramienta.');
      }

      const next = payload?.job as JobState | undefined;
      if (!next) throw new Error('Nayla no devolvió el estado inicial.');
      applyJob(next);
      if (!terminal.has(next.status)) await poll(jobId, controller);
    } catch (error) {
      if (controller.signal.aborted) return;
      setPhase('failed');
      setMessage(error instanceof Error ? error.message : 'El proceso de audio se interrumpió.');
    }
  };

  const prepareClone = () => {
    if (!cloneName.trim()) {
      setPhase('failed');
      setMessage('Ponle un nombre a la voz.');
      return;
    }
    if (!cloneSampleIds.length) {
      setPhase('failed');
      setMessage('Selecciona al menos una muestra de audio.');
      return;
    }
    if (!rightsConfirmed) {
      setPhase('failed');
      setMessage('Confirma que tienes permiso para usar esas grabaciones.');
      return;
    }
    setCloneReady(true);
    setPhase('awaiting');
    setMessage(`Clon preparado con ${cloneSampleIds.length} muestra${cloneSampleIds.length === 1 ? '' : 's'}. Confirma para crear la voz.`);
  };

  const executeClone = async () => {
    if (!session || !cloneReady) return;
    setPhase('running');
    setMessage('Creando la voz privada…');
    try {
      const response = await fetch('/api/generar/audio-voices', {
        method: 'POST',
        headers: firebaseHeaders(session, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name: cloneName.trim(),
          description: cloneDescription.trim(),
          sampleIds: cloneSampleIds,
          removeBackgroundNoise: removeNoise,
          rightsConfirmed: true,
          language,
          projectId,
          threadId,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'No se pudo crear la voz.');

      const created = payload?.voice as VoiceItem | undefined;
      setPhase('completed');
      setCloneReady(false);
      setMessage(payload?.message || 'Voz clonada y añadida a tu biblioteca.');
      if (created?.id) {
        setVoices((current) => [created, ...current.filter((voice) => voice.id !== created.id)]);
        setSelectedVoiceId(created.id);
        await refreshVoices(created.id);
      }
    } catch (error) {
      setPhase('failed');
      setMessage(error instanceof Error ? error.message : 'No se pudo crear la voz clonada.');
    }
  };

  const toggleCloneSample = (id: string) => {
    if (phase === 'running' || phase === 'planning') return;
    setCloneSampleIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id].slice(0, 10)
    );
    setCloneReady(false);
    if (phase !== 'completed') setPhase('idle');
  };

  const result = job?.galleryItem || null;

  const downloadResult = async () => {
    if (!session || !result?.id || downloadingResult) return;
    setDownloadingResult(true);
    try {
      const response = await fetch('/api/media/download?id=' + encodeURIComponent(result.id), {
        method: 'GET',
        headers: firebaseHeaders(session),
        cache: 'no-store',
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload?.error || 'No se pudo descargar el audio.');
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = result.nombre || `nayla-audio.${mediaFormatLabel(result).toLowerCase()}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo descargar el audio.');
    } finally {
      setDownloadingResult(false);
    }
  };

  const busy = phase === 'planning' || phase === 'running';
  const currentMeta = tools.find((item) => item.id === activeTool)!;
  const showAudioTray =
    (toolNeedsInput(activeTool) || activeTool === 'clone') &&
    toolAvailability[activeTool] === true;

  const pageTitle =
    page === 'home'
      ? 'Estudio'
      : page === 'voices'
        ? 'Voces'
        : tools.find((item) => item.id === page)?.label || 'Audio';

  const currentToolMeta = page !== 'home' && page !== 'voices'
    ? tools.find((item) => item.id === page) || currentMeta
    : currentMeta;

  const selectedVoice = voices.find((voice) => voice.id === selectedVoiceId) || null;
  const currentToolReady =
    page !== 'home' &&
    page !== 'voices' &&
    currentToolMeta.ready &&
    toolAvailability[currentToolMeta.id] === true;

  const menuSections = [
    {
      title: 'BIBLIOTECA',
      items: [
        { page: 'voices' as AudioPage, label: 'Voces', hint: 'Explorar y elegir', glyph: 'VC' },
      ],
    },
    {
      title: 'CREAR',
      items: [
        { page: 'tts' as AudioPage, label: 'Texto a voz', hint: 'Escribir y generar', glyph: 'VO' },
        { page: 'clone' as AudioPage, label: 'Clonar voz', hint: 'Crear voz propia', glyph: 'CL' },
        { page: 'sound_effects' as AudioPage, label: 'Sonidos', hint: 'Texto a efecto', glyph: 'FX' },
        { page: 'dialogue' as AudioPage, label: 'Diálogo', hint: 'Voces y conversación', glyph: 'DG' },
      ],
    },
    {
      title: 'TRANSFORMAR',
      items: [
        { page: 'voice_change' as AudioPage, label: 'Cambiar voz', hint: 'Audio a otra voz', glyph: 'CV' },
        { page: 'voice_isolation' as AudioPage, label: 'Aislar voz', hint: 'Limpiar audio', glyph: 'AI' },
        { page: 'speech_to_text' as AudioPage, label: 'Transcribir', hint: 'Audio a texto', glyph: 'TX' },
        { page: 'voice_design' as AudioPage, label: 'Diseñar voz', hint: 'Próximamente', glyph: 'DV' },
        { page: 'dubbing' as AudioPage, label: 'Doblaje', hint: 'Próximamente', glyph: 'DB' },
      ],
    },
  ];

  const renderVoiceLibrary = () => (
    <div className="generar-audio-voices-page">
      <div className="generar-audio-page-intro">
        <span className="generar-eyebrow">BIBLIOTECA</span>
        <h2>Voces</h2>
        <p>Explora todas las voces de Nayla en una sola biblioteca. Las rutas internas se gestionan automáticamente.</p>
      </div>

      <div className="generar-voice-search-row">
        <label className="generar-voice-search">
          <span aria-hidden="true">⌕</span>
          <input
            value={voiceSearch}
            onChange={(event) => setVoiceSearch(event.target.value)}
            placeholder="Buscar voz, idioma o estilo…"
          />
        </label>
      </div>

      <div className="generar-voice-filters" aria-label="Filtros de voces">
        {([
          ['all', 'TODAS'],
          ['automatic', 'AUTOMÁTICAS'],
          ['mine', 'MIS VOCES'],
          ['es', 'ESPAÑOL'],
          ['en', 'INGLÉS'],
        ] as Array<[VoiceFilter, string]>).map(([id, label]) => (
          <button
            type="button"
            key={id}
            className={`generar-voice-filter ${voiceFilter === id ? 'active' : ''}`}
            onClick={() => setVoiceFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="generar-voice-groups generar-voice-groups-page">
        {filteredVoiceGroups.map((group) => (
          <section key={group.id} className="generar-voice-group">
            <div className="generar-voice-group-heading">
              <div>
                <span>{group.label}</span>
                <small>{group.voices.length} voz{group.voices.length === 1 ? '' : 'es'}</small>
              </div>
            </div>
            <div className="generar-voice-library generar-voice-library-page">
              {group.voices.map((voice) => (
                <article
                  key={voice.id}
                  className={`generar-voice-card generar-voice-card-page ${selectedVoiceId === voice.id ? 'active' : ''}`}
                >
                  <button
                    type="button"
                    className="generar-voice-select-area"
                    onClick={() => setSelectedVoiceId(voice.id)}
                  >
                    <span className="generar-voice-avatar">{voice.name.slice(0, 2).toUpperCase()}</span>
                    <span className="generar-voice-copy">
                      <strong>{voice.name}</strong>
                      <small>
                        {voice.language ? voice.language.toUpperCase() : 'VOZ NAYLA'}
                        {voice.redundancy && voice.redundancy > 1 ? ' · RESPALDO AUTO' : ''}
                      </small>
                      {voice.description ? <em>{voice.description}</em> : null}
                    </span>
                    <span className="generar-audio-check">{selectedVoiceId === voice.id ? '✓' : '○'}</span>
                  </button>
                  {voice.previewUrl ? (
                    <audio src={voice.previewUrl} controls preload="none" />
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        ))}

        {!voicesLoading && !filteredVoiceGroups.length ? (
          <div className="generar-audio-empty generar-audio-empty-large">
            <strong>No encontramos voces con ese filtro</strong>
            <span>Prueba otro idioma, categoría o término de búsqueda.</span>
          </div>
        ) : null}
      </div>

      {selectedVoice ? (
        <div className="generar-selected-voice-bar">
          <div>
            <span>VOZ SELECCIONADA</span>
            <strong>{selectedVoice.name}</strong>
          </div>
          <button
            type="button"
            className="generar-primary-action glass-glow-button"
            onClick={() => chooseTool('tts')}
          >
            USAR EN TEXTO A VOZ
          </button>
        </div>
      ) : null}
    </div>
  );

  const renderCompactVoicePicker = () => {
    if (!toolNeedsVoice(activeTool)) return null;

    return (
      <div className="generar-compact-voice">
        <div className="generar-compact-voice-main">
          <span className="generar-voice-avatar">
            {selectedVoice ? selectedVoice.name.slice(0, 2).toUpperCase() : 'VO'}
          </span>
          <div>
            <small>VOZ</small>
            <strong>{selectedVoice?.name || 'Selecciona una voz'}</strong>
            <span>
              {selectedVoice?.language
                ? selectedVoice.language.toUpperCase()
                : 'Biblioteca Nayla'}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="generar-secondary-action glass-glow-button"
          onClick={() => choosePage('voices')}
          disabled={busy}
        >
          CAMBIAR VOZ
        </button>
      </div>
    );
  };

  const renderToolPage = () => (
    <div className="generar-audio-tool-page">
      <div className="generar-audio-page-intro generar-audio-tool-intro">
        <span className="generar-eyebrow">HERRAMIENTA</span>
        <h2>{currentToolMeta.label}</h2>
        <p>{currentToolMeta.description}</p>
        <span className={currentToolReady ? 'generar-audio-live' : 'generar-audio-pending'}>
          {currentToolReady
            ? 'DISPONIBLE'
            : currentToolMeta.ready
              ? 'RUTA PENDIENTE'
              : 'PRÓXIMAMENTE'}
        </span>
      </div>

      {!currentToolReady ? (
        <div className="generar-status-card generar-audio-centered-state">
          <strong>{currentToolMeta.ready ? 'RUTA NO DISPONIBLE' : 'PRÓXIMA ACTIVACIÓN'}</strong>
          <p>
            {currentToolMeta.ready
              ? 'La herramienta está implementada, pero ahora mismo no hay una ruta compatible configurada.'
              : 'Esta herramienta ya tiene su espacio reservado dentro de Nayla Audio.'}
          </p>
        </div>
      ) : null}

      {currentToolReady ? (
        <div className="generar-glass-panel generar-audio-workbench generar-audio-single-workbench">
          {renderCompactVoicePicker()}

          {activeTool === 'clone' ? (
            <>
              <div className="generar-audio-section-title">
                <strong>1 · IDENTIDAD DE LA VOZ</strong>
                <span>La voz creada quedará disponible en Mis voces.</span>
              </div>
              <div className="generar-audio-two-col">
                <label className="generar-field">
                  <span>NOMBRE</span>
                  <input
                    value={cloneName}
                    onChange={(event) => {
                      setCloneName(event.target.value);
                      setCloneReady(false);
                    }}
                    placeholder="Ejemplo: Narradora Aria"
                    maxLength={80}
                    disabled={busy}
                  />
                </label>
                <label className="generar-field">
                  <span>DESCRIPCIÓN</span>
                  <input
                    value={cloneDescription}
                    onChange={(event) => setCloneDescription(event.target.value)}
                    placeholder="Cálida, clara, español neutro…"
                    maxLength={500}
                    disabled={busy}
                  />
                </label>
              </div>
              <div className="generar-input-meta generar-clone-language">
                <span>IDIOMA DE LA VOZ</span>
                <div className="generar-segmented">
                  <button
                    type="button"
                    className={`generar-segment-button glass-glow-button ${language === 'es' ? 'active' : ''}`}
                    onClick={() => {
                      setLanguage('es');
                      setCloneReady(false);
                    }}
                    disabled={busy}
                  >
                    ES
                  </button>
                  <button
                    type="button"
                    className={`generar-segment-button glass-glow-button ${language === 'en' ? 'active' : ''}`}
                    onClick={() => {
                      setLanguage('en');
                      setCloneReady(false);
                    }}
                    disabled={busy}
                  >
                    EN
                  </button>
                </div>
              </div>
            </>
          ) : null}

          {showAudioTray && activeTool !== 'clone' ? (
            <>
              <div className="generar-audio-section-title">
                <strong>AUDIO DE ENTRADA</strong>
                <span>Selecciona un audio existente o sube uno nuevo.</span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac"
                hidden
                onChange={(event) => void handleUpload(event.target.files)}
              />
              <div className="generar-audio-tray-actions">
                <button
                  type="button"
                  className="generar-secondary-action glass-glow-button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!session || uploading || busy}
                >
                  {uploading ? 'SUBIENDO…' : '+ SUBIR AUDIO'}
                </button>
                <span>{audioItems.length} en Bóveda</span>
              </div>
              <div className="generar-audio-source-list">
                {audioItems.length ? (
                  audioItems.map((item) => {
                    const selected = selectedInputId === item.id;
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className={`generar-audio-source-card ${selected ? 'active' : ''}`}
                        onClick={() => setSelectedInputId(item.id)}
                        disabled={busy}
                      >
                        <span className="generar-audio-source-wave" aria-hidden="true">
                          <i /><i /><i /><i />
                        </span>
                        <span className="generar-audio-source-copy">
                          <strong>{item.nombre || item.etiqueta || 'Audio'}</strong>
                          <small>{item.etiqueta || 'AUDIO PRIVADO'}</small>
                        </span>
                        <span className="generar-audio-check">{selected ? '✓' : '+'}</span>
                      </button>
                    );
                  })
                ) : (
                  <div className="generar-audio-empty">
                    <strong>Sin audio todavía</strong>
                    <span>Sube un archivo para comenzar.</span>
                  </div>
                )}
              </div>
            </>
          ) : null}

          {activeTool === 'clone' ? (
            <>
              <div className="generar-audio-section-title">
                <strong>2 · MUESTRAS</strong>
                <span>Selecciona varias muestras limpias para mejorar el clon.</span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac"
                multiple
                hidden
                onChange={(event) => void handleUpload(event.target.files)}
              />
              <div className="generar-audio-tray-actions">
                <button
                  type="button"
                  className="generar-secondary-action glass-glow-button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!session || uploading || busy}
                >
                  {uploading ? 'SUBIENDO…' : '+ SUBIR MUESTRAS'}
                </button>
                <span>{cloneSampleIds.length} seleccionada{cloneSampleIds.length === 1 ? '' : 's'}</span>
              </div>
              <div className="generar-audio-source-list">
                {audioItems.length ? (
                  audioItems.map((item) => {
                    const selected = cloneSampleIds.includes(item.id);
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className={`generar-audio-source-card ${selected ? 'active' : ''}`}
                        onClick={() => toggleCloneSample(item.id)}
                        disabled={busy}
                      >
                        <span className="generar-audio-source-wave" aria-hidden="true">
                          <i /><i /><i /><i />
                        </span>
                        <span className="generar-audio-source-copy">
                          <strong>{item.nombre || item.etiqueta || 'Audio'}</strong>
                          <small>{item.etiqueta || 'AUDIO PRIVADO'}</small>
                        </span>
                        <span className="generar-audio-check">{selected ? '✓' : '+'}</span>
                      </button>
                    );
                  })
                ) : (
                  <div className="generar-audio-empty">
                    <strong>Sin muestras todavía</strong>
                    <span>Sube MP3, WAV, M4A, AAC, OGG, OPUS o FLAC.</span>
                  </div>
                )}
              </div>

              <div className="generar-audio-clone-options">
                <label>
                  <input
                    type="checkbox"
                    checked={removeNoise}
                    onChange={(event) => setRemoveNoise(event.target.checked)}
                    disabled={busy}
                  />
                  <span>Limpiar ruido de las muestras</span>
                </label>
                <label className="generar-rights-confirm">
                  <input
                    type="checkbox"
                    checked={rightsConfirmed}
                    onChange={(event) => {
                      setRightsConfirmed(event.target.checked);
                      setCloneReady(false);
                    }}
                    disabled={busy}
                  />
                  <span>Confirmo que tengo permiso para usar estas grabaciones y crear esta voz.</span>
                </label>
              </div>
            </>
          ) : null}

          {activeTool === 'sound_effects' ? (
            <div className="generar-sfx-settings">
              <div className="generar-audio-section-title">
                <strong>AJUSTES DEL EFECTO</strong>
                <span>Controla duración, bucle e intensidad de la descripción.</span>
              </div>

              <div className="generar-sfx-duration-row">
                <div className="generar-sfx-setting-copy">
                  <strong>DURACIÓN</strong>
                  <small>
                    {effectDurationSeconds === null
                      ? 'Automática · Nayla limita la ruta de respaldo'
                      : `${effectDurationSeconds.toFixed(effectDurationSeconds % 1 ? 1 : 0)} segundos`}
                  </small>
                </div>
                <div className="generar-sfx-presets">
                  {([
                    [null, 'AUTO'],
                    [2, '2 s'],
                    [5, '5 s'],
                    [10, '10 s'],
                    [15, '15 s'],
                    [30, '30 s'],
                  ] as Array<[number | null, string]>).map(([value, label]) => (
                    <button
                      type="button"
                      key={label}
                      className={`generar-sfx-preset ${effectDurationSeconds === value ? 'active' : ''}`}
                      onClick={() => setEffectDurationSeconds(value)}
                      disabled={busy}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {effectDurationSeconds !== null ? (
                <label className="generar-sfx-slider">
                  <span>
                    <strong>TIEMPO EXACTO</strong>
                    <em>{effectDurationSeconds.toFixed(1)} s</em>
                  </span>
                  <input
                    type="range"
                    min={0.5}
                    max={30}
                    step={0.5}
                    value={effectDurationSeconds}
                    onChange={(event) => setEffectDurationSeconds(Number(event.target.value))}
                    disabled={busy}
                  />
                </label>
              ) : null}

              <div className="generar-sfx-options">
                <button
                  type="button"
                  className={`generar-sfx-toggle ${effectLoop ? 'active' : ''}`}
                  onClick={() => setEffectLoop((value) => !value)}
                  disabled={busy}
                  aria-pressed={effectLoop}
                >
                  <span className="generar-sfx-switch"><i /></span>
                  <span>
                    <strong>LOOP CONTINUO</strong>
                    <small>Unir final e inicio sin corte perceptible</small>
                  </span>
                </button>

                <label className="generar-sfx-slider generar-sfx-influence">
                  <span>
                    <strong>FIDELIDAD AL PROMPT</strong>
                    <em>{Math.round(effectPromptInfluence * 100)}%</em>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={effectPromptInfluence}
                    onChange={(event) => setEffectPromptInfluence(Number(event.target.value))}
                    disabled={busy}
                  />
                </label>
              </div>
            </div>
          ) : null}

          {(toolUsesText(activeTool) || activeTool === 'sound_effects') ? (
            <>
              <div className="generar-audio-section-title">
                <strong>{activeTool === 'sound_effects' ? 'DESCRIPCIÓN DEL SONIDO' : 'TEXTO'}</strong>
                <span>
                  {activeTool === 'sound_effects'
                    ? 'Describe ambiente, intensidad, material y acción.'
                    : 'Escribe el contenido que debe interpretar la voz.'}
                </span>
              </div>
              <textarea
                className="generar-textarea generar-audio-main-textarea"
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  if (phase !== 'running' && phase !== 'planning') resetExecution();
                }}
                disabled={busy}
                maxLength={activeTool === 'sound_effects' ? 450 : 10000}
                placeholder={
                  activeTool === 'sound_effects'
                    ? 'Ejemplo: puerta metálica pesada cerrándose en un hangar, golpe seco y reverberación corta…'
                    : activeTool === 'dialogue'
                      ? 'Escribe el diálogo que quieres convertir en voz…'
                      : 'Escribe lo que debe decir la voz…'
                }
              />
              <div className="generar-input-meta">
                <span>{text.length.toLocaleString('es-EC')} caracteres</span>
                {activeTool !== 'sound_effects' ? (
                  <div className="generar-segmented">
                    <button
                      type="button"
                      className={`generar-segment-button glass-glow-button ${language === 'es' ? 'active' : ''}`}
                      onClick={() => setLanguage('es')}
                      disabled={busy}
                    >
                      ES
                    </button>
                    <button
                      type="button"
                      className={`generar-segment-button glass-glow-button ${language === 'en' ? 'active' : ''}`}
                      onClick={() => setLanguage('en')}
                      disabled={busy}
                    >
                      EN
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          <div className="generar-action-row generar-audio-primary-actions">
            {activeTool === 'clone' ? (
              phase === 'awaiting' && cloneReady ? (
                <>
                  <button
                    type="button"
                    className="generar-primary-action glass-glow-button"
                    onClick={() => void executeClone()}
                  >
                    CONFIRMAR Y CLONAR
                  </button>
                  <button
                    type="button"
                    className="generar-secondary-action glass-glow-button"
                    onClick={resetExecution}
                  >
                    CAMBIAR
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="generar-primary-action glass-glow-button"
                  onClick={prepareClone}
                  disabled={busy || !session}
                >
                  {busy ? 'PREPARANDO…' : 'PREPARAR CLON'}
                </button>
              )
            ) : (
              <>
                {phase !== 'awaiting' && phase !== 'completed' ? (
                  <button
                    type="button"
                    className="generar-primary-action glass-glow-button"
                    disabled={!session || busy}
                    onClick={() => void prepareTool()}
                  >
                    {phase === 'planning' ? 'PREPARANDO…' : 'PREPARAR'}
                  </button>
                ) : null}
                {phase === 'awaiting' ? (
                  <>
                    <button
                      type="button"
                      className="generar-primary-action glass-glow-button"
                      onClick={() => void executePrepared()}
                    >
                      CONFIRMAR Y EJECUTAR
                    </button>
                    <button
                      type="button"
                      className="generar-secondary-action glass-glow-button"
                      onClick={resetExecution}
                    >
                      CAMBIAR
                    </button>
                  </>
                ) : null}
              </>
            )}

            {(phase === 'completed' || phase === 'failed') ? (
              <button
                type="button"
                className="generar-secondary-action glass-glow-button"
                onClick={resetExecution}
              >
                NUEVO PROCESO
              </button>
            ) : null}
          </div>

          {(phase === 'planning' || phase === 'running') ? (
            <div className="generar-audio-progress-card">
              <div className="generar-audio-progress-head">
                <span>
                  <strong>{phase === 'planning' ? 'PREPARANDO' : activeTool === 'sound_effects' ? 'GENERANDO SONIDO' : 'PROCESANDO AUDIO'}</strong>
                  <small>{phase === 'planning' ? 'Organizando la solicitud…' : 'Nayla está trabajando en tu resultado…'}</small>
                </span>
                <em>~{Math.round(processProgress)}%</em>
              </div>
              <div className="generar-audio-progress-track" aria-label="Progreso estimado">
                <i style={{ width: `${processProgress}%` }} />
              </div>
            </div>
          ) : null}

          {message ? (
            <div className={`generar-status-card ${phase === 'failed' ? 'error' : ''}`}>
              <strong>
                {phase === 'awaiting'
                  ? 'CONFIRMACIÓN'
                  : phase === 'running'
                    ? 'PROCESANDO'
                    : phase === 'completed'
                      ? 'LISTO'
                      : phase === 'failed'
                        ? 'ESTADO'
                        : 'NAYLA CLOUD'}
              </strong>
              <p>{message}</p>
            </div>
          ) : null}

          {job?.textOutput ? (
            <div className="generar-audio-transcript">
              <div>
                <strong>TRANSCRIPCIÓN</strong>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(job.textOutput || '')}
                >
                  COPIAR
                </button>
              </div>
              <p>{job.textOutput}</p>
            </div>
          ) : null}

          {result?.url ? (
            <div className="generar-result generar-audio-result">
              <div className="generar-audio-result-head">
                <div>
                  <span>RESULTADO</span>
                  <strong>{activeTool === 'sound_effects' ? 'EFECTO GENERADO' : 'AUDIO GENERADO'}</strong>
                </div>
                <button
                  type="button"
                  className="generar-audio-download glass-glow-button"
                  onClick={() => void downloadResult()}
                  disabled={downloadingResult}
                >
                  <span aria-hidden="true">↓</span>
                  {downloadingResult ? 'DESCARGANDO…' : `DESCARGAR ${mediaFormatLabel(result)}`}
                </button>
              </div>

              <NaylaAudioResultPlayer src={result.url} />

              <div className="generar-result-meta">
                <span>{result.etiqueta || 'AUDIO'}</span>
                <span>{mediaFormatLabel(result)} · BÓVEDA PRIVADA</span>
              </div>
              <div className="generar-action-row">
                <button
                  type="button"
                  className="generar-primary-action glass-glow-button"
                  onClick={() => void onUseMedia?.(result)}
                >
                  USAR EN EDITOR
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  return (
    <section
      data-generar-module="audio"
      className="generar-module-stage generar-audio-studio generar-audio-immersive"
    >
      <div className="generar-audio-app">
        <header className="generar-audio-app-header">
          <button
            type="button"
            className="generar-audio-menu-button glass-glow-button"
            aria-label="Abrir menú de audio"
            onClick={() => setMenuOpen(true)}
          >
            <span />
            <span />
            <span />
          </button>

          <div className="generar-audio-app-title">
            <small>NAYLA AUDIO</small>
            <strong>{pageTitle}</strong>
          </div>

          <div className="generar-audio-app-status">
            <span className="dot" />
            <span>Cloud</span>
          </div>
        </header>

        {menuOpen ? (
          <div
            className="generar-audio-drawer-layer"
            role="presentation"
            onClick={() => {
              setAccountMenuOpen(false);
              setMenuOpen(false);
            }}
          >
            <aside
              className="generar-audio-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Menú de Nayla Audio"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="generar-audio-drawer-head">
                <div>
                  <small>NAYLA</small>
                  <strong>AUDIO</strong>
                </div>
                <button
                  type="button"
                  className="generar-audio-drawer-close"
                  aria-label="Cerrar menú"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setMenuOpen(false);
                  }}
                >
                  ‹
                </button>
              </div>

              <nav className="generar-audio-nav">
                <button
                  type="button"
                  className={`generar-audio-nav-item ${page === 'home' ? 'active' : ''}`}
                  onClick={() => choosePage('home')}
                >
                  <span className="generar-audio-nav-glyph">⌂</span>
                  <span><strong>Inicio</strong><small>Estudio de audio</small></span>
                </button>

                {menuSections.map((section) => (
                  <div key={section.title} className="generar-audio-nav-section">
                    <div className="generar-audio-nav-section-title">{section.title}</div>
                    {section.items.map((item) => {
                      const toolMeta = item.page !== 'voices'
                        ? tools.find((tool) => tool.id === item.page)
                        : null;
                      const ready = item.page === 'voices'
                        ? voices.length > 0 || voicesLoading
                        : toolMeta?.ready && toolAvailability[toolMeta.id] === true;
                      return (
                        <button
                          type="button"
                          key={item.page}
                          className={`generar-audio-nav-item ${page === item.page ? 'active' : ''}`}
                          onClick={() => choosePage(item.page)}
                        >
                          <span className="generar-audio-nav-glyph">{item.glyph}</span>
                          <span>
                            <strong>{item.label}</strong>
                            <small>{item.hint}</small>
                          </span>
                          <em className={ready ? 'ready' : ''}>
                            {ready ? '•' : toolMeta?.ready === false ? 'PRÓX.' : ''}
                          </em>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </nav>

              <div className="generar-audio-account">
                {accountMenuOpen ? (
                  <div className="generar-audio-account-menu" id="nayla-audio-account-menu">
                    <button
                      type="button"
                      className="generar-audio-account-action"
                      onClick={handleReturnToNayla}
                    >
                      <span aria-hidden="true">←</span>
                      <span>
                        <strong>REGRESAR A NAYLA</strong>
                        <small>Volver al editor principal</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="generar-audio-account-action danger"
                      onClick={() => void handleAudioSignOut()}
                      disabled={signingOut}
                    >
                      <span aria-hidden="true">↪</span>
                      <span>
                        <strong>{signingOut ? 'CERRANDO SESIÓN…' : 'CERRAR SESIÓN'}</strong>
                        <small>Salir de esta cuenta</small>
                      </span>
                    </button>
                  </div>
                ) : null}

                <button
                  type="button"
                  className={`generar-audio-account-button ${accountMenuOpen ? 'active' : ''}`}
                  aria-label="Cuenta Nayla"
                  aria-expanded={accountMenuOpen}
                  aria-controls="nayla-audio-account-menu"
                  onClick={() => setAccountMenuOpen((value) => !value)}
                >
                  {session?.user?.photoURL ? (
                    <img
                      src={session.user.photoURL}
                      alt=""
                      className="generar-audio-account-avatar"
                    />
                  ) : (
                    <span className="generar-audio-account-avatar generar-audio-account-initial">
                      {(session?.user?.email || 'N').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="generar-audio-account-copy">
                    <strong>{session?.user?.email || 'Cuenta Nayla'}</strong>
                    <small>CUENTA CONECTADA</small>
                  </span>
                  <span className="generar-audio-account-chevron" aria-hidden="true">
                    {accountMenuOpen ? '⌃' : '⌄'}
                  </span>
                </button>
              </div>
            </aside>
          </div>
        ) : null}

        <main className="generar-audio-app-content">
          {page === 'home' ? (
            <div className="generar-audio-home">
              <div className="generar-audio-home-hero">
                <span className="generar-eyebrow">ESTUDIO</span>
                <h1>Nayla Audio</h1>
                <p>Crea, transforma y organiza voz, sonido y transcripción desde un solo módulo.</p>
              </div>

              <div className="generar-audio-home-grid">
                <button type="button" className="generar-audio-home-card featured" onClick={() => choosePage('voices')}>
                  <span className="generar-audio-home-glyph">VC</span>
                  <strong>VOCES</strong>
                  <small>Biblioteca completa · automáticas · clonadas · catálogo</small>
                </button>
                {tools.map((tool) => {
                  const ready = tool.ready && toolAvailability[tool.id] === true;
                  return (
                    <button
                      type="button"
                      key={tool.id}
                      className="generar-audio-home-card"
                      onClick={() => chooseTool(tool.id)}
                    >
                      <span className="generar-audio-home-glyph">{tool.glyph}</span>
                      <strong>{tool.label}</strong>
                      <small>{tool.description}</small>
                      <em className={ready ? 'ready' : ''}>
                        {ready ? 'DISPONIBLE' : tool.ready ? 'PENDIENTE' : 'PRÓXIMAMENTE'}
                      </em>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {page === 'home' ? <details className="generar-glass-panel"><summary>APLICACIONES DE AUDIO · PREPARACIÓN</summary><AudioAppWorkbench context={context} kind="api"/></details> : null}
          {page === 'voices' ? renderVoiceLibrary() : null}
          {page !== 'home' && page !== 'voices' ? renderToolPage() : null}
        </main>

      </div>
    </section>
  );
}
