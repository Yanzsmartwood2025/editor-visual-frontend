import type { NextApiRequest, NextApiResponse } from 'next';
import { z } from 'zod';
import { requireFirebaseUser } from '../../../lib/firebaseAdmin';
import {
  createR2PresignedGetUrl,
  createR2PresignedPutUrl,
  ensureNaylaR2UploadCors,
} from '../../../lib/r2';
import { MAX_NAYLA_PHOTO_BYTES, photoContentType } from '../../../lib/photoUpload';
import { resolveOwnedWorkspaceScope } from '../../../lib/workspaceStore';

const schema = z.object({
  mediaId: z.string().max(128).regex(/^[a-zA-Z0-9-]+$/),
  extension: z.string().regex(/^[a-z0-9]{1,10}$/),
  contentType: z.string().min(1).max(120),
  size: z.number().int().positive().max(5 * 1024 * 1024 * 1024),
  kind: z.enum(['foto', 'video', 'audio', 'modelo3d', 'documento']).optional().default('foto'),
  projectId: z.string().uuid().optional(),
  threadId: z.string().uuid().optional(),
});

const detectMediaKind = ({
  contentType,
  extension,
}: {
  contentType: string;
  extension: string;
}): 'foto' | 'video' | 'audio' | 'modelo3d' | 'documento' | null => {
  const mime = contentType.toLowerCase();
  const ext = extension.toLowerCase();

  if (mime.startsWith('image/')) return 'foto';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'model/gltf-binary' || ext === 'glb') return 'modelo3d';
  if (
    mime === 'application/pdf' ||
    mime === 'application/msword' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/rtf' ||
    mime.startsWith('text/') ||
    mime === 'application/json'
  ) return 'documento';

  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'heif'].includes(ext)) return 'foto';
  if (['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac'].includes(ext)) return 'audio';
  if (['pdf', 'txt', 'md', 'markdown', 'csv', 'json', 'rtf', 'doc', 'docx'].includes(ext)) return 'documento';

  return null;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Usa POST.' });
  }

  try {
    const user = await requireFirebaseUser(req);
    const parsed = schema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Datos de subida inválidos.',
      });
    }

    const { mediaId, extension, contentType: declaredType, kind, size } = parsed.data;
    const contentType = kind === 'foto' ? photoContentType(extension, declaredType) : declaredType;
    if (!contentType || (kind !== 'foto' && detectMediaKind({ contentType, extension }) !== kind)) {
      return res.status(415).json({ error: 'Tipo de archivo no soportado.' });
    }
    if (kind === 'foto' && size > MAX_NAYLA_PHOTO_BYTES) {
      return res.status(413).json({ error: 'La foto excede el máximo permitido.' });
    }

    const scope = await resolveOwnedWorkspaceScope({
      userId: user.uid,
      projectId: parsed.data.projectId,
      threadId: parsed.data.threadId,
    });
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : null;
    await ensureNaylaR2UploadCors(origin);

    const threadSegment = scope.threadId ? `threads/${scope.threadId}` : 'shared';
    const key =
      `${user.uid}/projects/${scope.projectId}/${threadSegment}/${kind}/` +
      `${mediaId}.${extension.toLowerCase()}`;

    const signed = createR2PresignedPutUrl({
      key,
      contentType,
      expiresIn: 900,
    });
    const read = createR2PresignedGetUrl({ key, expiresIn: 3600 });

    return res.status(200).json({
      ...signed,
      url: read.url,
      projectId: scope.projectId,
      threadId: scope.threadId || null,
      privacy: 'private',
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'No se pudo autorizar la subida.';
    const status =
      message.includes('token') ||
      message.includes('Bearer') ||
      message.includes('Firebase')
        ? 401
        : message.includes('no existe') || message.includes('no pertenece')
          ? 403
          : 500;

    if (status === 500) console.error('Nayla presign falló.');
    return res.status(status).json({
      error: status === 401 ? 'Sesión no válida.' : status === 403 ? 'Espacio no disponible.' : 'No se pudo autorizar la subida.',
    });
  }
}
