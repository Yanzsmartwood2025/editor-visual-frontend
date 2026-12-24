import { useRef, useState } from 'react';
import { firebaseHeaders } from '../lib/apiClient';
import type { FirebaseSession } from '../lib/firebaseClient';

type Props = {
  session: FirebaseSession | null;
  media?: { id: string; nombre?: string | null; tipo?: string | null };
  title: string;
  caption: string;
};

const control = {
  border: '1px solid #42454f',
  borderRadius: 8,
  color: '#f0f2fc',
  background: '#252832',
  padding: '7px 9px',
  fontSize: 11,
};

export default function MetricoolHandoff({ session, media, title, caption }: Props) {
  const pendingDownload = useRef(false);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState('');

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value.trim());
      setNotice(label + ' copiado.');
    } catch {
      setNotice('No se pudo copiar. Selecciona el texto en su campo y cópialo manualmente.');
    }
  };

  const download = async () => {
    if (!session || !media || pendingDownload.current) return;
    pendingDownload.current = true;
    setDownloading(true);
    setNotice('');
    try {
      const response = await fetch('/api/media/download?id=' + encodeURIComponent(media.id), {
        headers: firebaseHeaders(session),
        cache: 'no-store',
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(detail.error || 'No se pudo obtener el archivo.');
      }
      const file = await response.blob();
      if (file.size === 0) throw new Error('El archivo llegó vacío.');
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = media.nombre || (media.tipo === 'foto' ? 'nayla-foto' : 'nayla-video');
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setNotice('Descarga iniciada. Adjunta el archivo en Metricool.');
    } catch (error) {
      setNotice((error instanceof Error ? error.message : 'Falló la descarga.') + ' También puedes exportar el original desde la Bóveda.');
    } finally {
      setDownloading(false);
      pendingDownload.current = false;
    }
  };

  return (
    <section aria-label="Preparar para Metricool" style={{ border: '1px solid #363c50', borderRadius: 10, padding: 10, display: 'grid', gap: 7 }}>
      <strong style={{ fontSize: 11 }}>PREPARAR PARA METRICOOL</strong>
      <div style={{ color: '#b5bdcf', fontSize: 10, lineHeight: 1.4 }}>
        Descarga el archivo y copia los textos para llevarlos al planificador. Esto no publica ni programa nada.
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" style={control} disabled={!session || !media || downloading} onClick={() => void download()}>
          {downloading ? 'Descargando…' : 'Descargar archivo'}
        </button>
        <button type="button" style={control} disabled={!title.trim()} onClick={() => void copy(title, 'Título')}>Copiar título</button>
        <button type="button" style={control} disabled={!caption.trim()} onClick={() => void copy(caption, 'Texto')}>Copiar descripción</button>
        <a style={control} href="https://app.metricool.com/" target="_blank" rel="noopener noreferrer">Abrir Metricool ↗</a>
      </div>
      <span role="status" style={{ fontSize: 10, color: '#d0daf3' }}>{notice}</span>
    </section>
  );
}
