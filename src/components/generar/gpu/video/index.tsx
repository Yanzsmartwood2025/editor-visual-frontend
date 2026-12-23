import StudioSelect from '../../StudioSelect';
import VisualAppDraft from '../../VisualAppDraft';
import GpuSessionClock from "./GpuSessionClock";
import { useMemo, useRef, useState } from "react";
import type { GenerarMediaItem, GenerarModuleProps } from "../../types";
import { uploadMediaFilesToBodega } from "../../../../lib/mediaUpload";
import {
  gpuVideoOptionsSchema,
  type GpuVideoOptions,
} from "../../../../lib/gpu/videoContract";
import GpuQuotePanel from "../GpuQuotePanel";
import useGpuVideo from "./useGpuVideo";
import SpeechGpuPreview from "./SpeechGpuPreview";
import VideoStyles from "./VideoStyles";
import { buildVideoPrompt, cameraDirections, videoStudioModes } from "../../../../lib/gpu/videoStudio";
const imagePrompt = "Movimiento corporal natural. Conservar el rostro, el cabello, la ropa y el fondo de la fotografía.";
const concertPrompt = "Aria canta siguiendo el audio. Plano fijo, alejado y de cuerpo entero, de la cabeza a las botas. Mantener el rostro, la trenza, el vestuario y el fondo verde uniforme. Gestos naturales, sin cortes ni zoom.";
type StudioMode = "image" | "sing";
const singingRecipe = "wan22-speech-to-video";
const preflightLabels: Record<string, string> = {
  rows: "Ofertas recibidas", eligibleRows: "Ofertas elegibles", sameOfferId: "Misma oferta",
  sameHardware: "Mismo hardware", askAliasOnly: "Referencia alternativa",
  sameHardwareDifferentId: "Hardware coincidente con otra oferta", providerError: "Error del proveedor",
};
const stages: Record<string, string> = {
  renting: "Reservando GPU",
  booting: "Preparando el motor",
  processing: "Preparando el modelo y generando video",
  running: "GPU trabajando",
  cleanup_pending: "Cerrando GPU",
  completed: "Video terminado",
  expired: "Se alcanzó el tiempo límite",
  failed: "Trabajo detenido",
};
export default function GpuVideoModule({ context }: GenerarModuleProps) {
  const {
    session,
    projectId,
    threadId,
    mediaLibrary = [],
    selectedMediaIds = [],
    onUseMedia,
  } = context;
  const [uploads, setUploads] = useState<GenerarMediaItem[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [requestedMode, setRequestedMode] = useState<StudioMode>("image");
  const [prompts, setPrompts] = useState({ image: imagePrompt, sing: concertPrompt });
  const [audioId, setAudioId] = useState("");
  const [camera, setCamera] = useState<keyof typeof cameraDirections>("fixed");
  const [rentalReviewId, setRentalReviewId] = useState("");
  const [pilotBudget, setPilotBudget] = useState("0.40");
  const [pilotReview, setPilotReview] = useState(false);
  const pilotIdRef = useRef<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [options, setOptions] = useState<GpuVideoOptions>(() =>
    gpuVideoOptionsSchema.parse({ steps: 50 }),
  );
  const [uploading, setUploading] = useState<"foto" | "audio" | null>(null);
  const [progress, setProgress] = useState(0);
  const [localError, setLocalError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const uploadLock = useRef(false);
  const work = useGpuVideo(context);
  const mode = work.running || work.idle
    ? (work.job?.recipe === singingRecipe ? "sing" : "image")
    : requestedMode;
  const isSinging = mode === "sing";
  const prompt = prompts[mode];
  const sources = useMemo(
    () =>
      [
        ...uploads,
        ...mediaLibrary
          .filter(
            (item) =>
              (item.tipo === "foto" || item.tipo === "audio") &&
              (!item.project_id || item.project_id === projectId),
          )
          .slice()
          .reverse(),
      ].filter(
        (item, index, items) =>
          items.findIndex((other) => other.id === item.id) === index,
      ),
    [uploads, mediaLibrary, projectId],
  );
  const photos = sources.filter((item) => item.tipo === "foto");
  const audioFiles = sources.filter((item) => item.tipo === "audio" &&
    (typeof item.metadata?.mimeType === "string" ? item.metadata.mimeType === "audio/mpeg" : /\.mp3(?:$|[?#])/i.test(item.nombre) || /\.mp3(?:$|[?#])/i.test(item.url)));
  const soundtrack = audioFiles.find((item) => item.id === audioId);
  const audioDuration = Number(soundtrack?.metadata?.durationInSeconds);
  const audioTooShort = isSinging && Number.isFinite(audioDuration) && audioDuration > 0 &&
    audioDuration + 0.03 < options.duration;
  const source =
    photos.find((item) => item.id === sourceId) ||
    photos.find((item) => selectedMediaIds.includes(item.id)) ||
    photos[0];
  const frozen = !!uploading || work.busy || work.running || !!work.quote;
  const change = (patch: Partial<GpuVideoOptions>) => {
    setOptions((old) => ({ ...old, ...patch }));
    work.clearQuote();
  };
  const chooseMode = (next: StudioMode) => {
    setRequestedMode(next);
    setLocalError("");
    work.clearQuote();
  };
  const upload = async (file: File | undefined, kind: "foto" | "audio") => {
    if (!file || !session || !projectId || !threadId || uploadLock.current)
      return;
    const validType = kind === "foto"
      ? ["image/jpeg", "image/png", "image/webp"].includes(file.type)
      : /\.mp3$/i.test(file.name) && ["", "audio/mpeg", "audio/mp3", "application/octet-stream"].includes(file.type);
    if (!validType || file.size <= 0 || file.size > 20 * 1024 * 1024) {
      setLocalError(kind === "foto" ? "Usa una imagen JPG, PNG o WebP de hasta 20 MB." : "Usa un archivo MP3 no vacío de hasta 20 MB.");
      return;
    }
    uploadLock.current = true;
    setUploading(kind);
    setProgress(0);
    setLocalError("");
    try {
      const result = await uploadMediaFilesToBodega({
        session,
        files: [kind === "audio" && file.type !== "audio/mpeg"
          ? new File([file], file.name, { type: "audio/mpeg", lastModified: file.lastModified })
          : file],
        projectId,
        threadId,
        fuente: "gpu-video",
        existingItems: sources as any,
        forcedTipo: kind,
        onProgress: (value) => setProgress(value.percent),
      });
      setUploads((old) => [...result, ...old]);
      if (kind === "foto") setSourceId(result[0].id);
      else setAudioId(result[0].id);
      work.clearQuote();
    } catch (e: any) {
      setLocalError(e.message || (kind === "foto" ? "No se pudo subir la foto." : "No se pudo subir el MP3."));
    } finally {
      uploadLock.current = false;
      setUploading(null);
    }
  };
  const confirmRental = () => {
    const deadline = rentalReview?.expiresAt || work.quote?.expiresAt;
    if (!work.quote || !rentalReview || (deadline && Date.parse(deadline) <= Date.now())) {
      setRentalReviewId("");
      return;
    }
    setRentalReviewId("");
    void work.confirm();
  };
  const rentalReview = work.quote?.cards?.find((card) => card.available &&
    card.selectionId === rentalReviewId && card.selectionId === work.selectedId);
  const result = work.job?.galleryItem;
  const resultUrl = result?.url || work.job?.outputUrl;
  return (
    <section data-generar-module="video" className="generar-module-stage">
      <VideoStyles />
      <div className="generar-stage-inner gpu-video-layout">
        <div className="generar-stage-heading">
          <span className="generar-eyebrow">NAYLA COMPUTE</span>
          <h2>Nayla Video Studio</h2>
          <p>
            Sube una foto, describe el movimiento y elige la calidad. Nayla te muestra GPUs compatibles antes de cobrarte nada.
          </p>
        </div>
        <div className="gpu-video-mode" role="group" aria-label="Modo de video">
          <button type="button" aria-pressed={!isSinging} disabled={!!frozen || work.idle} onClick={() => chooseMode("image")}>
            <strong>Fotografía a video</strong><span>Wan 2.2 TI2V 5B · sin audio</span>
          </button>
          <button type="button" aria-pressed={isSinging} disabled={!!frozen || work.idle} onClick={() => chooseMode("sing")}>
            <strong>Fotografía + MP3</strong><span>Canto o diálogo · Wan 2.2 S2V 14B</span>
          </button>
        </div>
        <div className="gpu-video-columns">
          <div className="generar-glass-panel gpu-video-source">
            <span className="generar-form-label">IMAGEN INICIAL</span>
            {source ? (
              <img
                className="gpu-video-reference"
                src={source.url}
                alt={source.nombre || "Imagen inicial"}
              />
            ) : (
              <div className="gpu-video-empty">Tu foto aparecerá aquí</div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => {
                void upload(e.target.files?.[0], "foto");
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="generar-secondary-action glass-glow-button"
              disabled={!!frozen || !session || !projectId || !threadId}
              onClick={() => fileRef.current?.click()}
            >
              {uploading === "foto" ? `SUBIENDO ${Math.round(progress)}%` : "SUBIR FOTO"}
            </button>
            <small>JPG, PNG o WebP · hasta 20 MB</small>
            {!!photos.length && (
              <>
                <label
                  className="generar-form-label"
                  htmlFor="gpu-video-source"
                >
                  O ELEGIR DE LA BÓVEDA
                </label>
                <StudioSelect
                  id="gpu-video-source"
                  disabled={frozen}
                  value={source?.id || ""}
                  onChange={(e) => {
                    setSourceId(e.target.value);
                    work.clearQuote();
                  }}
                >
                  {photos.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.etiqueta} · {item.nombre}
                    </option>
                  ))}
                </StudioSelect>
              </>
            )}
            {isSinging && <div className="gpu-video-audio">
              <span className="generar-form-label">AUDIO DE CANTO O DIÁLOGO</span>
              <input type="file" ref={audioRef} accept=".mp3,audio/mpeg" hidden onChange={(event) => {
                void upload(event.target.files?.[0], "audio");
                event.target.value = "";
              }} />
              <button type="button" className="generar-secondary-action glass-glow-button"
                disabled={!!frozen || !session || !projectId || !threadId}
                onClick={() => audioRef.current?.click()}>
                {uploading === "audio" ? `SUBIENDO ${Math.round(progress)}%` : "SUBIR MP3"}
              </button>
              {!!audioFiles.length && <label>O elegir MP3 de la Bóveda
                <StudioSelect value={soundtrack?.id || ""} disabled={frozen} onChange={(event) => {
                  setAudioId(event.target.value);
                  work.clearQuote();
                }}>
                  <option value="">Selecciona el MP3</option>
                  {audioFiles.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                </StudioSelect>
              </label>}
              {soundtrack && <audio controls preload="none" src={soundtrack.url} aria-label="Escuchar MP3 seleccionado" />}
              <small>MP3 hasta 20 MB. Se utiliza desde el inicio; elige un archivo con voz desde el primer segundo.</small>
              {audioTooShort && <p role="status">El MP3 dura {audioDuration.toFixed(1)} s. Elige uno de al menos {options.duration} s o reduce la duración.</p>}
            </div>}
          </div>
          <div className="generar-glass-panel gpu-video-form">
            <label className="generar-form-label" htmlFor="gpu-video-prompt">
              ¿QUÉ DEBE SUCEDER?
            </label>
            <textarea
              id="gpu-video-prompt"
              className="generar-textarea"
              disabled={frozen}
              value={prompt}
              maxLength={1500}
              onChange={(e) => setPrompts((current) => ({ ...current, [mode]: e.target.value }))}
              placeholder="La cámara se acerca lentamente. La protagonista mira hacia la luz y su cabello se mueve con una brisa suave…"
            />
            <div className="gpu-video-fields">
              <label>
                Formato
                <StudioSelect
                  disabled={frozen}
                  value={options.orientation}
                  onChange={(e) =>
                    change({
                      orientation: e.target
                        .value as GpuVideoOptions["orientation"],
                    })
                  }
                >
                  <option value="portrait">Vertical · {isSinging ? "480 × 832" : "704 × 1280"}</option>
                  <option value="landscape">Horizontal · {isSinging ? "832 × 480" : "1280 × 704"}</option>
                </StudioSelect>
              </label>
              <label>
                Duración
                <StudioSelect
                  disabled={frozen}
                  value={options.duration}
                  onChange={(e) =>
                    change({ duration: Number(e.target.value) as 3 | 5 })
                  }
                >
                  <option value={3}>3 segundos</option>
                  <option value={5}>5 segundos</option>
                </StudioSelect>
              </label>
              <label>
                Calidad
                <StudioSelect
                  disabled={frozen}
                  value={options.steps}
                  onChange={(e) =>
                    change({ steps: Number(e.target.value) as 30 | 50 })
                  }
                >
                  <option value={30}>Rápida</option>
                  <option value={50}>Alta</option>
                </StudioSelect>
              </label>
              {!isSinging && <label>
                Movimiento de cámara
                <StudioSelect disabled={frozen} value={camera} onChange={(event) => {
                  setCamera(event.target.value as keyof typeof cameraDirections);
                  work.clearQuote();
                }}>
                  <option value="fixed">Cámara fija</option>
                  <option value="push">Acercamiento lento</option>
                  <option value="lateral">Desplazamiento lateral</option>
                  <option value="free">Según el prompt</option>
                </StudioSelect>
              </label>}
            </div>
            <small>{isSinging
              ? "1 resultado por generación. Para el concierto, pide cámara fija y encuadre de cuerpo entero en el prompt."
              : "1 resultado por generación. El movimiento de cámara es una indicación para el modelo."}</small>
            <details className="gpu-video-advanced">
              <summary>Opciones avanzadas</summary>
              <label>
                Encuadre
                <StudioSelect
                  disabled={frozen}
                  value={options.fit}
                  onChange={(e) =>
                    change({ fit: e.target.value as "contain" | "cover" })
                  }
                >
                  <option value="contain">
                    Foto completa · bordes si hace falta
                  </option>
                  <option value="cover">
                    Llenar pantalla · recorte central
                  </option>
                </StudioSelect>
              </label>

              {!isSinging && <label>
                Evitar en el video
                <textarea
                  className="generar-textarea"
                  disabled={frozen}
                  maxLength={1000}
                  value={options.negativePrompt}
                  onChange={(e) => change({ negativePrompt: e.target.value })}
                />
              </label>}
              <div className="gpu-video-fields">
                <label>
                  Semilla · repetir configuración
                  <input
                    type="number"
                    min={0}
                    max={2147483647}
                    disabled={frozen}
                    value={options.seed}
                    onChange={(e) => change({ seed: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Fuerza del prompt · {options.guidance}
                  <input
                    type="range"
                    min={1}
                    max={7}
                    step={0.5}
                    disabled={frozen}
                    value={options.guidance}
                    onChange={(e) =>
                      change({ guidance: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
            </details>
            <p className="gpu-video-note">
              {isSinging ? "Wan 2.2 S2V 14B · sincronización guiada por el audio. La cámara y el verde son indicaciones, no garantías." : "Wan 2.2 TI2V 5B · 24 fps · sin sincronización de canto."} La calidad alta aumenta los pasos, no la resolución. La primera
              preparación descarga el modelo y puede tardar varios minutos. El
              tiempo de preparación también consume alquiler. Al terminar
              tendrás hasta dos minutos para enviar otro video o cerrar la GPU;
              la espera también consume alquiler.
            </p>
            {isSinging && !work.photoAudioReady && <>
              <p role="status" className="gpu-video-note">
                El motor de canto aún no está habilitado para generar. No se puede alquilar una máquina en este modo hasta validar el entorno de ejecución.
              </p>
              <SpeechGpuPreview session={session} />
            </>}
            {!work.quote && (
              <button
                type="button"
                className="generar-primary-action glass-glow-button"
                disabled={
                  frozen ||
                  work.recoveryFailed ||
                  (!!work.idle && !work.job?.videoSession?.canContinue) ||
                  !session ||
                  !projectId ||
                  !threadId ||
                  !source ||
                  (isSinging && (!work.photoAudioReady || !soundtrack || audioTooShort)) ||
                  prompt.trim().length < 3 ||
                  !gpuVideoOptionsSchema.safeParse(options).success
                }
                onClick={() =>
                  void (work.idle ? work.continueWork : work.prepare)({
                    mediaId: source!.id,
                    prompt: buildVideoPrompt(prompt, isSinging ? "fixed" : camera),
                    ...(isSinging ? { mode: "photo-audio" as const, audioMediaId: soundtrack!.id } : {}),
                    options,
                  })
                }
              >
                {work.busy
                  ? "ENVIANDO…"
                  : work.idle
                    ? "GENERAR EN GPU ACTIVA"
                    : "BUSCAR GPU AUTOMÁTICAMENTE"}
              </button>
            )}
            {!isSinging && !work.quote && !work.running && !work.idle && options.duration === 3 && options.steps === 30 && (
              <details className="gpu-video-advanced" open={pilotReview || undefined}>
                <summary>Prueba económica con selección inmediata de Vast</summary>
                <p className="gpu-video-note">Solo para un clip de 3 segundos sin audio, en 480 × 864 vertical u 864 × 480 horizontal. Vast busca y revalida una RTX compatible en la misma operación. No hay reintentos ni cambio automático después de iniciar una reserva. El presupuesto es estimado, no una garantía de facturación.</p>
                <label>Presupuesto estimado máximo (USD)
                  <input type="number" min="0.05" max="1" step="0.01" value={pilotBudget} disabled={frozen}
                    onChange={(event) => { setPilotBudget(event.target.value); setPilotReview(false); }} />
                </label>
                <div className="generar-action-row">
                  <button type="button" className="generar-secondary-action glass-glow-button"
                    disabled={frozen || work.recoveryFailed || !source || !projectId || !threadId || !session || prompt.trim().length < 3 || !Number.isFinite(Number(pilotBudget)) || Number(pilotBudget) < 0.05 || Number(pilotBudget) > 1}
                    onClick={() => setPilotReview(true)}>REVISAR PRESUPUESTO DE PRUEBA</button>
                  {pilotReview && <button type="button" className="generar-primary-action glass-glow-button"
                    disabled={frozen || work.recoveryFailed || !source}
                    onClick={() => {
                      setPilotReview(false);
                      if (!source) return;
                      pilotIdRef.current ||= crypto.randomUUID();
                      void work.budgetPilot({mode:"photo",mediaId:source.id,prompt:buildVideoPrompt(prompt,camera),options},Number(pilotBudget),pilotIdRef.current);
                    }}>AUTORIZAR UNA PRUEBA HASTA US${Number(pilotBudget).toFixed(2)}</button>}
                </div>
              </details>
            )}
            {work.quote && (
              <GpuQuotePanel
                quote={work.quote}
                selectedId={work.selectedId}
                onSelect={(id) => { setRentalReviewId(""); work.setSelectedId(id); }}
                onCancel={() => { setRentalReviewId(""); work.clearQuote(); }}
                onConfirm={() => {
                  if (isSinging) setRentalReviewId(work.selectedId);
                  else void work.confirm();
                }}
                onRefresh={() => { setRentalReviewId(""); void work.refreshQuote(); }}
                confirming={work.busy}
              />
            )}
            {work.quote && work.selectedId && (
              <section className="gpu-video-audio" aria-label="Verificación de disponibilidad">
                <button type="button" className="generar-secondary-action glass-glow-button" disabled={work.busy}
                  onClick={() => void work.preflight()}>COMPROBAR SIN ALQUILAR</button>
                {work.preflightResult && <div role="status">
                  <p>{work.preflightResult.canRent ? "Vast confirmó la oferta en esta consulta; aún no se alquiló." :
                    (typeof work.preflightResult.reason === "string" ? work.preflightResult.reason : "Vast no pudo confirmar la oferta; no se alquiló.")}</p>
                  {typeof work.preflightResult.code === "string" && <small>Diagnóstico de Vast: {work.preflightResult.code}</small>}
                  {(["direct", "market"] as const).map((kind) => {
                    const result = work.preflightResult?.[kind];
                    if (!result || typeof result !== "object") return null;
                    return <details key={kind}><summary>{kind === "direct" ? "Búsqueda exacta" : "Búsqueda general"}</summary>
                      <dl>{Object.entries(result).filter(([key, value]) => preflightLabels[key] &&
                        (typeof value === "boolean" || typeof value === "number")).map(([key, value]) =>
                        <div key={key}><dt>{preflightLabels[key]}</dt><dd>{typeof value === "boolean" ? (value ? "Sí" : "No") : value}</dd></div>)}</dl>
                    </details>;
                  })}
                </div>}
              </section>
            )}
            {rentalReview && work.quote && (
              <section className="generar-status-card gpu-video-rental-review" aria-labelledby="gpu-video-rental-heading" aria-live="polite">
                <strong id="gpu-video-rental-heading">Confirma el alquiler de esta GPU</strong>
                <p>{rentalReview.gpuName} · {rentalReview.providerName} · ${rentalReview.hourlyPrice.toFixed(3)}/h</p>
                <p>Máximo estimado ${rentalReview.estimatedMaxCost.toFixed(3)} para hasta {work.quote.maxRuntimeMinutes} min. La preparación y la espera se cobran. No cambiaremos de máquina automáticamente.</p>
                <div className="generar-action-row">
                  <button type="button" className="generar-primary-action glass-glow-button" disabled={work.busy || !work.photoAudioReady}
                    onClick={confirmRental}>CONFIRMAR ALQUILER</button>
                  <button type="button" className="generar-secondary-action glass-glow-button" disabled={work.busy}
                    onClick={() => setRentalReviewId("")}>VOLVER SIN ALQUILAR</button>
                </div>
              </section>
            )}
            {(!projectId || !threadId) && (
              <p>Abre un proyecto y un chat para guardar tu video.</p>
            )}
          </div>
        </div>
        <details className="generar-glass-panel gpu-video-modes">
          <summary>Otras formas de generar video</summary>
          <ul>
            {videoStudioModes.filter((mode) => !mode.enabled && mode.id !== "sing").map((mode) => (
              <li key={mode.id}>
                <strong>{mode.label}</strong>
                <span>{mode.detail}</span>
                <small>NO DISPONIBLE</small>
              </li>
            ))}
          </ul>
        </details>
        {(work.error || localError) && (
          <div className="generar-status-card error" role="alert">
            {localError || work.error}
            <button
              type="button"
              className="generar-secondary-action glass-glow-button"
              disabled={work.busy}
              onClick={work.refresh}
            >
              CONSULTAR ESTADO
            </button>
          </div>
        )}
        {work.job && (
          <div
            className="generar-glass-panel gpu-video-result"
            aria-live="polite"
          >
            <strong>
              {work.idle
                ? "Video guardado · ¿Quieres eliminar la máquina?"
                : stages[work.job.status] || work.job.status}
            </strong>
            {work.running && work.job.progress && (
              <p> {work.job.progress.stage} </p>
            )}
            <GpuSessionClock job={work.job} />
            {work.idle && (
              <div className="generar-action-row">
                <button
                  type="button"
                  className="generar-primary-action glass-glow-button"
                  disabled={work.busy || !work.job.videoSession?.canContinue}
                  onClick={() =>
                    document.getElementById("gpu-video-prompt")?.focus()
                  }
                >
                  NO, GENERAR OTRO VIDEO
                </button>
                <p>
                  {work.job.videoSession?.canContinue
                    ? "El modelo sigue cargado. Ajusta la foto y el prompt y pulsa GENERAR EN GPU ACTIVA."
                    : "Queda poco tiempo en esta sesión. Cierra la GPU y cotiza otra para continuar."}
                </p>
                <button
                  type="button"
                  className="generar-secondary-action glass-glow-button"
                  disabled={work.busy}
                  onClick={() => setConfirmDelete(true)}
                >
                  SÍ, ELIMINAR MÁQUINA
                </button>
              </div>
            )}
            {work.running && !result && work.job.status !== "cleanup_pending" && (
              <>
                <p>
                  Puedes salir de esta pantalla y volver. El trabajo continúa;
                  el control de tiempo sigue activo.
                </p>
                <button
                  type="button"
                  className="generar-secondary-action glass-glow-button"
                  disabled={work.busy}
                  onClick={() => setConfirmDelete(true)}
                >
                  CANCELAR TRABAJO Y ELIMINAR GPU
                </button>
              </>
            )}
            {confirmDelete && !work.job.destroyedAt && work.job.status !== "cleanup_pending" && (
              <div className="generar-status-card" role="alert">
                <strong>¿Quieres eliminar la máquina?</strong>
                <p>Se detendrá el trabajo y se solicitará la eliminación de la instancia y su disco temporal. Los videos guardados en la Bóveda permanecen. Si no respondes, la sesión se cerrará automáticamente al vencer su plazo.</p>
                <div className="generar-action-row">
                  <button type="button" className="generar-primary-action glass-glow-button"
                    disabled={work.busy}
                    onClick={() => { setConfirmDelete(false); void work.cancel(); }}>
                    CONFIRMAR ELIMINACIÓN
                  </button>
                  <button type="button" className="generar-secondary-action glass-glow-button"
                    disabled={work.busy} onClick={() => setConfirmDelete(false)}>
                    VOLVER
                  </button>
                </div>
              </div>
            )}
            {work.job.status === "cleanup_pending" && !work.job.destroyedAt && (
              <div role="status">
                <p>Eliminación pendiente de confirmación. El alquiler podría continuar hasta que el proveedor confirme el cierre. Nayla reintentará automáticamente.</p>
                <button type="button" className="generar-secondary-action glass-glow-button"
                  disabled={work.busy} onClick={() => void work.cancel()}>
                  REINTENTAR ELIMINACIÓN
                </button>
              </div>
            )}
            {work.job.destroyedAt && <p role="status">Máquina eliminada según el proveedor. Los archivos guardados en la Bóveda se conservan.</p>}
            {work.job.error && <p>{work.job.error}</p>}
            {resultUrl && result && (
              <>
                <video
                  src={resultUrl}
                  controls
                  playsInline
                  preload="metadata"
                />
                <div className="generar-action-row">
                  <a
                    className="generar-secondary-action glass-glow-button"
                    href={resultUrl}
                    target="_blank"
                    rel="noreferrer"
                    download
                  >
                    DESCARGAR / ABRIR
                  </a>
                  {onUseMedia && (
                    <button
                      type="button"
                      className="generar-primary-action glass-glow-button"
                      onClick={() =>
                        void Promise.resolve(onUseMedia(result)).catch((e) =>
                          setLocalError(e.message),
                        )
                      }
                    >
                      USAR EN EL EDITOR
                    </button>
                  )}
                </div>
                <small>
                  Guardado en tu Bóveda
                  {work.job.destroyedAt
                    ? " · GPU cerrada"
                    : work.idle
                      ? " · GPU disponible para otro video"
                      : " · comprobando cierre de GPU"}
                </small>
              </>
            )}
          </div>
        )}
        <details className="generar-glass-panel" style={{gridColumn:"1 / -1"}}><summary>SkyReels V3 · Aplicaciones experimentales</summary><VisualAppDraft mode="gpu-video"/></details>
      </div>
    </section>
  );
}
