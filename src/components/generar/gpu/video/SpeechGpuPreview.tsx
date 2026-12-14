import { useEffect, useRef, useState } from "react";
import type { FirebaseSession } from "../../../../lib/firebaseClient";
import { firebaseHeaders } from "../../../../lib/apiClient";

type IndicativeOffer = { gpuName: string; gpuRamGb: number; hourlyPrice: number; estimatedMaxCost: number };
type Estimate = {
  offers: IndicativeOffer[];
  checkedAt: string;
  maxRuntimeMinutes: number;
  bootGraceMinutes: number;
  executable: false;
};

const dollar = (value: number) => "$" + value.toFixed(3);

export default function SpeechGpuPreview({ session }: { session: FirebaseSession | null }) {
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  async function lookup() {
    if (!session || current.current) return;
    const request = new AbortController();
    current.current = request;
    setPending(true);
    setError("");
    setEstimate(null);
    try {
      const res = await fetch("/api/generar/gpu-video-preview?limit=3", {
        method: "GET", headers: firebaseHeaders(session), cache: "no-store", signal: request.signal,
      });
      const result = await res.json();
      if (!res.ok || result.executable !== false || !Array.isArray(result.offers))
        throw new Error(result.error || "No pude consultar las tarifas de Vast.ai.");
      setEstimate(result);
    } catch (err) {
      if (!request.signal.aborted)
        setError(err instanceof Error ? err.message : "No pude consultar las tarifas de Vast.ai.");
    } finally {
      current.current = null;
      if (!request.signal.aborted) setPending(false);
    }
  }
  return (
    <section className="gpu-video-audio" aria-label="Tarifas de referencia de Vast.ai">
      <p className="gpu-video-note">Consulta tarifas reales de Vast.ai mientras se valida el motor. Esta consulta no reserva una máquina.</p>
      <button type="button" className="generar-secondary-action glass-glow-button" disabled={!session || pending} onClick={() => void lookup()}>
        {pending ? "CONSULTANDO VAST.AI…" : "VER TARIFAS SIN ALQUILAR"}
      </button>
      {error && <p role="alert">{error}</p>}
      {estimate && <div aria-live="polite">
        {estimate.offers.length ? <ul>
          {estimate.offers.map((offer, i) => <li key={i}>
            <strong>{offer.gpuName}</strong> · {offer.gpuRamGb} GB · {dollar(offer.hourlyPrice)}/h · estimado hasta {dollar(offer.estimatedMaxCost)}
          </li>)}
        </ul> : <p>No se encontraron ofertas compatibles en este momento.</p>}
        <small>Estimación de {estimate.maxRuntimeMinutes} min de trabajo + {estimate.bootGraceMinutes} min de arranque. Precio variable, no es un tope de facturación ni una reserva.</small>
      </div>}
    </section>
  );
}
