import type { NextApiRequest, NextApiResponse } from 'next';
import { requireFirebaseUser } from '../../lib/firebaseAdmin';
import { createR2PresignedGetUrl, createR2StorageUrl, deleteR2Object, headR2Object, readR2ObjectPrefix } from '../../lib/r2';
import { MAX_NAYLA_PHOTO_BYTES, MAX_NAYLA_PHOTO_HEADER_BYTES, matchesPhotoHeader, photoContentType } from '../../lib/photoUpload';
import {
  getWorkspaceSupabaseAdmin,
  resolveOwnedWorkspaceScope,
} from '../../lib/workspaceStore';

const publicSourceName = (value: unknown) => {
  if (typeof value !== 'string') return value;
  if (/vast|runpod|gpu:/i.test(value)) return 'nayla-compute';
  if (/fal|replicate|deepgram|cartesia|elevenlabs|tripo|meshy/i.test(value)) return 'nayla-cloud';
  return value;
};

const hydratePrivateUrl = (item: Record<string, any>) => {
  const metadata = {
    ...(item?.metadata || {}),
    ...(item?.metadata?.sourceProvider
      ? { sourceProvider: publicSourceName(item.metadata.sourceProvider) }
      : {}),
  };
  const publicItem = {
    ...item,
    fuente: publicSourceName(item?.fuente),
    metadata,
  };

  if (!item?.r2_key) return publicItem;
  return {
    ...publicItem,
    url: createR2PresignedGetUrl({ key: item.r2_key, expiresIn: 3600 }).url,
  };
};

// Only the current hand-uploaded media paths are covered; server-generated and legacy paths keep their existing contract.
const scopedUploadPath = /^projects\/[0-9a-f-]{36}\/(?:shared|threads\/[0-9a-f-]{36})\/(foto|video|audio|modelo3d|documento)\/([a-z0-9-]{1,128})\.([a-z0-9]{1,10})$/i;
const storageHttpStatus = (error: unknown) => {
  if (error && typeof error === 'object' && '$metadata' in error) {
    const metadata = error.$metadata;
    if (metadata && typeof metadata === 'object' && 'httpStatusCode' in metadata) return metadata.httpStatusCode;
  }
  return undefined;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const user = await requireFirebaseUser(req);
    const supabase = getWorkspaceSupabaseAdmin();

    if (req.method === 'GET') {
      const projectId = Array.isArray(req.query.projectId) ? req.query.projectId[0] : req.query.projectId;
      const threadId = Array.isArray(req.query.threadId) ? req.query.threadId[0] : req.query.threadId;
      const scope = await resolveOwnedWorkspaceScope({
        userId: user.uid,
        projectId: typeof projectId === 'string' ? projectId : undefined,
        threadId: typeof threadId === 'string' ? threadId : undefined,
      });

      let query = supabase
        .from('galeria_multimedia')
        .select('*')
        .eq('user_id', user.uid)
        .eq('project_id', scope.projectId)
        .order('creado_en', { ascending: true });

      if (scope.threadId) query = query.eq('thread_id', scope.threadId);

      const { data, error } = await query;
      if (error) throw error;

      return res.status(200).json({
        projectId: scope.projectId,
        threadId: scope.threadId || null,
        data: (data || []).map(hydratePrivateUrl),
      });
    }

    if (req.method === 'POST') {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      if (!items.length) return res.status(400).json({ error: 'Se requiere al menos un elemento de galería.' });

      const first = items[0] || {};
      const scope = await resolveOwnedWorkspaceScope({
        userId: user.uid,
        projectId: req.body?.projectId || first.project_id,
        threadId: req.body?.threadId || first.thread_id,
      });

      const labelMode = req.body?.labelMode === 'result' ? 'result' : 'media';
      let nextResultNumber = 1;

      if (labelMode === 'result') {
        const { data: existingResults, error: resultError } = await supabase
          .from('galeria_multimedia')
          .select('etiqueta')
          .eq('user_id', user.uid)
          .eq('project_id', scope.projectId)
          .like('etiqueta', 'R%');

        if (resultError) throw resultError;

        const maxResult = (existingResults || []).reduce((max, entry: any) => {
          const match = typeof entry?.etiqueta === 'string'
            ? entry.etiqueta.trim().toUpperCase().match(/^R(\d+)$/)
            : null;
          return match ? Math.max(max, Number(match[1]) || 0) : max;
        }, 0);
        nextResultNumber = maxResult + 1;
      }

      const rows = items.map((item: Record<string, any>) => {
        const r2Key = typeof item.r2_key === 'string' ? item.r2_key : null;
        if (r2Key && !r2Key.startsWith(`${user.uid}/`)) {
          throw new Error('La clave R2 no pertenece al usuario autenticado.');
        }

        return {
          id: item.id,
          user_id: user.uid,
          project_id: scope.projectId,
          thread_id: scope.threadId || null,
          url: r2Key ? createR2StorageUrl(r2Key) : item.url,
          r2_key: r2Key,
          privacy: r2Key ? 'private' : (item.privacy || 'private'),
          tipo: item.tipo,
          nombre: item.nombre,
          creado_en: item.creado_en || new Date().toISOString(),
          esOverlay: Boolean(item.esOverlay),
          etiqueta: labelMode === 'result' ? `R${nextResultNumber++}` : (item.etiqueta || null),
          fuente: item.fuente || null,
          memoria_id: item.memoria_id || null,
          metadata: item.metadata || {},
        };
      });

      const ownerPrefix = `${user.uid}/`;
      const threadSegment = scope.threadId ? `threads/${scope.threadId}` : 'shared';
      const photoPrefix = `${ownerPrefix}projects/${scope.projectId}/${threadSegment}/foto/`;
      const directPhotos = [];
      for (const row of rows) {
        const key = row.r2_key;
        if (!key) continue;
        const scoped = scopedUploadPath.exec(key.slice(ownerPrefix.length));
        if (!scoped || (scoped[1] !== 'foto' && row.tipo !== 'foto')) continue;
        if (scoped[1] !== 'foto' || row.tipo !== 'foto' || !key.startsWith(photoPrefix)) {
          return res.status(403).json({ error: 'La foto no pertenece a este espacio.' });
        }
        directPhotos.push({ row, key, extension: scoped[3] });
      }
      if (directPhotos.length > 64) {
        return res.status(400).json({ error: 'Registra hasta 64 fotos por lote.' });
      }
      // Small batches bound concurrent storage requests; never read the whole object here.
      for (let i = 0; i < directPhotos.length; i += 4) {
        const verified = await Promise.all(directPhotos.slice(i, i + 4).map(async ({ row, key, extension }) => {
          try {
            const { contentType, contentLength, etag } = await headR2Object(key);
            const mime = contentType && photoContentType(extension, contentType);
            if (!mime || !etag || typeof contentLength !== 'number' ||
                !Number.isSafeInteger(contentLength) || contentLength <= 0 || contentLength > MAX_NAYLA_PHOTO_BYTES) return false;
            const prefix = await readR2ObjectPrefix(key, Math.min(contentLength, MAX_NAYLA_PHOTO_HEADER_BYTES), etag);
            if (!matchesPhotoHeader(prefix, mime)) return false;
            row.metadata = { ...row.metadata, fileSize: contentLength, mimeType: mime };
            return true;
          } catch (error: unknown) {
            if ([404, 412].includes(Number(storageHttpStatus(error)))) return false;
            throw error;
          }
        }));
        if (verified.some(result => !result)) {
          return res.status(422).json({ error: 'No se pudo verificar el formato, tamaño o disponibilidad de la foto.' });
        }
      }

      const { data, error } = await supabase
        .from('galeria_multimedia')
        .insert(rows)
        .select();
      if (error) throw error;

      return res.status(201).json({
        projectId: scope.projectId,
        threadId: scope.threadId || null,
        data: (data || []).map(hydratePrivateUrl),
      });
    }

    if (req.method === 'PATCH') {
      const { id, nombre } = req.body || {};
      if (typeof id !== 'string' || typeof nombre !== 'string') {
        return res.status(400).json({ error: 'Se requieren id y nombre.' });
      }

      const { data, error } = await supabase
        .from('galeria_multimedia')
        .update({ nombre })
        .eq('id', id)
        .eq('user_id', user.uid)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Archivo no encontrado.' });
      return res.status(200).json({ success: true });
    }

    if (req.method === 'DELETE') {
      const ids = Array.isArray(req.body?.ids)
        ? req.body.ids.filter((id: unknown): id is string => typeof id === 'string')
        : [];
      if (!ids.length) return res.status(400).json({ error: 'Se requiere al menos un id.' });

      const { data: ownedItems, error: lookupError } = await supabase
        .from('galeria_multimedia')
        .select('id,r2_key')
        .in('id', ids)
        .eq('user_id', user.uid);

      if (lookupError) throw lookupError;
      if (!ownedItems?.length) return res.status(404).json({ error: 'Archivo no encontrado.' });

      const privateKeys = ownedItems
        .map((item: any) => typeof item.r2_key === 'string' ? item.r2_key : null)
        .filter((key: string | null): key is string => Boolean(key));

      for (const key of privateKeys) {
        if (!key.startsWith(`${user.uid}/`)) {
          throw new Error('La clave R2 no pertenece al usuario autenticado.');
        }
        await deleteR2Object(key);
      }

      const ownedIds = ownedItems.map((item: any) => item.id);
      const { error } = await supabase
        .from('galeria_multimedia')
        .delete()
        .in('id', ownedIds)
        .eq('user_id', user.uid);

      if (error) throw error;
      return res.status(200).json({ success: true, deletedIds: ownedIds });
    }

    return res.status(405).json({ error: 'Método no permitido.' });
  } catch (error: unknown) {
    const message = error instanceof Error
      ? error.message
      : (typeof error === 'object' && error && 'message' in error
          ? String((error as { message: unknown }).message)
          : 'Error interno del servidor.');
    const status = message.includes('token') || message.includes('Bearer') || message.includes('Firebase')
      ? 401
      : message.includes('no pertenece') || message.includes('no existe')
        ? 403
        : 500;
    if (status === 500) console.error('Error en /api/galeria.');
    return res.status(status).json({
      error: status === 401 ? 'Sesión no válida.' : status === 403 ? 'Espacio no disponible.' : 'No se pudo completar la operación de galería.',
    });
  }
}
