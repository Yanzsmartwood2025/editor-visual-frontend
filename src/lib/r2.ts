import { createHmac, createHash } from 'crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  GetBucketCorsCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const r2Config = () => {
  const accountId = process.env.CLOUDFLARE_R2_ACCOUNT_ID;
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY;
  const bucket = process.env.CLOUDFLARE_R2_BUCKET;
  const publicBaseUrl = process.env.CLOUDFLARE_R2_PUBLIC_BASE_URL?.replace(/\/$/, '');

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error('R2 no está configurado. Define las variables CLOUDFLARE_R2_ACCOUNT_ID, ACCESS_KEY_ID, SECRET_ACCESS_KEY y BUCKET.');
  }

  return { accountId, accessKeyId, secretAccessKey, bucket, publicBaseUrl };
};

async function client() {
  const config = r2Config();
  return {
    config,
    s3: new S3Client({
      region: 'auto',
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    }),
  };
}


const NAYLA_CORS_RULE_ID = 'nayla-direct-uploads';
const NAYLA_PRODUCTION_ORIGIN = 'https://editor-visual-frontend-cauc.vercel.app';
const NAYLA_CORS_CACHE_TTL_MS = 15 * 60 * 1000;
const naylaCorsVerifiedUntil = new Map<string, number>();

const isTrustedNaylaOrigin = (origin?: string | null) => {
  if (!origin) return false;
  if (origin === NAYLA_PRODUCTION_ORIGIN) return true;
  if (origin === 'http://localhost:3000' || origin === 'http://127.0.0.1:3000') return true;

  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:') return false;
    return /^editor-visual-frontend-cauc(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(parsed.hostname);
  } catch {
    return false;
  }
};

export async function ensureNaylaR2UploadCors(origin?: string | null) {
  if (!isTrustedNaylaOrigin(origin)) return false;

  const cacheKey = origin!;
  if ((naylaCorsVerifiedUntil.get(cacheKey) || 0) > Date.now()) {
    return true;
  }

  const { config, s3 } = await client();
  let currentRules: any[] = [];

  try {
    const current = await s3.send(new GetBucketCorsCommand({ Bucket: config.bucket }));
    currentRules = Array.isArray(current.CORSRules) ? current.CORSRules : [];
  } catch (error: any) {
    const code = String(error?.name || error?.Code || error?.code || '');
    if (!/NoSuchCORS|NoSuchCORSConfiguration|NotFound/i.test(code)) {
      console.warn('Nayla no pudo leer la política de subida de la Bóveda:', error);
      return false;
    }
  }

  const existingRule = currentRules.find((rule) => rule?.ID === NAYLA_CORS_RULE_ID);
  const existingOrigins = Array.isArray(existingRule?.AllowedOrigins)
    ? existingRule.AllowedOrigins.filter((value: unknown): value is string => typeof value === 'string')
    : [];
  const allowedOrigins = Array.from(new Set([
    ...existingOrigins,
    NAYLA_PRODUCTION_ORIGIN,
    origin!,
  ]));

  const hasRequiredRule =
    existingRule &&
    allowedOrigins.every((value) => existingOrigins.includes(value)) &&
    ['GET', 'HEAD', 'PUT'].every((method) => existingRule.AllowedMethods?.includes(method)) &&
    existingRule.AllowedHeaders?.includes('*');

  if (hasRequiredRule) {
    naylaCorsVerifiedUntil.set(cacheKey, Date.now() + NAYLA_CORS_CACHE_TTL_MS);
    return true;
  }

  const nextRules = [
    ...currentRules.filter((rule) => rule?.ID !== NAYLA_CORS_RULE_ID),
    {
      ID: NAYLA_CORS_RULE_ID,
      AllowedOrigins: allowedOrigins,
      AllowedMethods: ['GET', 'HEAD', 'PUT'],
      AllowedHeaders: ['*'],
      ExposeHeaders: ['ETag'],
      MaxAgeSeconds: 3600,
    },
  ];

  try {
    await s3.send(new PutBucketCorsCommand({
      Bucket: config.bucket,
      CORSConfiguration: { CORSRules: nextRules },
    }));
    naylaCorsVerifiedUntil.set(cacheKey, Date.now() + NAYLA_CORS_CACHE_TTL_MS);
    return true;
  } catch (error) {
    console.warn('Nayla no pudo actualizar automáticamente la política de subida de la Bóveda:', error);
    return false;
  }
}

const encodeRfc3986 = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );

const encodeObjectPath = (key: string) =>
  '/' + key.split('/').map(encodeRfc3986).join('/');

const hmac = (key: Buffer | string, value: string) =>
  createHmac('sha256', key).update(value, 'utf8').digest();

const sha256Hex = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');

const amzTimestamp = (date: Date) =>
  date.toISOString().replace(/[:-]|\.\d{3}/g, '');

const validateKey = (key: string) => {
  if (!key || key.startsWith('/') || key.includes('..')) {
    throw new Error('Clave R2 inválida.');
  }
};

const createPresignedUrl = ({
  method,
  key,
  contentType,
  expiresIn,
  now,
}: {
  method: 'GET' | 'PUT';
  key: string;
  contentType?: string;
  expiresIn: number;
  now: Date;
}) => {
  validateKey(key);
  if (!Number.isInteger(expiresIn) || expiresIn < 60 || expiresIn > 604800) {
    throw new Error('Expiración inválida para la URL firmada.');
  }
  if (contentType && /[\r\n]/.test(contentType)) {
    throw new Error('Content-Type inválido.');
  }

  const config = r2Config();
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const path = encodeObjectPath(`${config.bucket}/${key}`);
  const amzDate = amzTimestamp(now);
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const signedHeaders = contentType ? 'content-type;host' : 'host';

  const queryParams: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresIn),
    'X-Amz-SignedHeaders': signedHeaders,
  };

  const canonicalQuery = Object.entries(queryParams)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${encodeRfc3986(name)}=${encodeRfc3986(value)}`)
    .join('&');

  const normalizedContentType = contentType?.trim().toLowerCase();
  const canonicalHeaders =
    (normalizedContentType ? `content-type:${normalizedContentType}\n` : '') +
    `host:${host}\n`;

  const canonicalRequest = [
    method,
    path,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, 'auto');
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  return {
    url: `https://${host}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    normalizedContentType,
  };
};

export type R2PresignedUpload = {
  key: string;
  url: string;
  uploadUrl: string;
  contentType: string;
  expiresIn: number;
};

export type R2PresignedDownload = {
  key: string;
  url: string;
  expiresIn: number;
};

export const createR2StorageUrl = (key: string) => {
  validateKey(key);
  const config = r2Config();
  return `r2://${config.bucket}${encodeObjectPath(key)}`;
};

export const createR2PresignedGetUrl = ({
  key,
  expiresIn = 900,
  now = new Date(),
}: {
  key: string;
  expiresIn?: number;
  now?: Date;
}): R2PresignedDownload => {
  const signed = createPresignedUrl({
    method: 'GET',
    key,
    expiresIn,
    now,
  });

  return { key, url: signed.url, expiresIn };
};

/**
 * Creates a short-lived AWS Signature V4 PUT URL for Cloudflare R2.
 * The browser uploads directly to R2, so file bytes never cross a Vercel Function.
 */
export const createR2PresignedPutUrl = ({
  key,
  contentType,
  expiresIn = 900,
  now = new Date(),
}: {
  key: string;
  contentType: string;
  expiresIn?: number;
  now?: Date;
}): R2PresignedUpload => {
  if (!contentType) throw new Error('Content-Type inválido.');
  if (expiresIn > 3600) throw new Error('La URL de subida no puede exceder 1 hora.');

  const signed = createPresignedUrl({
    method: 'PUT',
    key,
    contentType,
    expiresIn,
    now,
  });

  const config = r2Config();
  const stableUrl = config.publicBaseUrl
    ? `${config.publicBaseUrl}${encodeObjectPath(key)}`
    : createR2StorageUrl(key);

  return {
    key,
    url: stableUrl,
    uploadUrl: signed.url,
    contentType: signed.normalizedContentType || contentType.trim().toLowerCase(),
    expiresIn,
  };
};

export async function uploadR2Object(key: string, body: Uint8Array, contentType: string) {
  const { config, s3 } = await client();
  await s3.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );

  return {
    key,
    url: config.publicBaseUrl
      ? `${config.publicBaseUrl}${encodeObjectPath(key)}`
      : createR2StorageUrl(key),
    privateUrl: createR2StorageUrl(key),
    readUrl: createR2PresignedGetUrl({ key, expiresIn: 900 }).url,
  };
}

export async function deleteR2Object(key: string) {
  const { config, s3 } = await client();
  await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
}

export async function headR2Object(key: string) {
  const { s3, config } = await client();
  const result = await s3.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
  return {
    contentType: result.ContentType,
    contentLength: result.ContentLength,
    etag: result.ETag,
  };
}

// Read only a short prefix and tie it to the version validated by HEAD.
export async function readR2ObjectPrefix(key: string, bytes: number, etag: string) {
  validateKey(key);
  if (!Number.isInteger(bytes) || bytes <= 0 || bytes > 4096 || !etag) {
    throw new Error('Lectura de cabecera R2 inválida.');
  }
  const { s3, config } = await client();
  const { Body, ContentLength } = await s3.send(new GetObjectCommand({
    Bucket: config.bucket,
    Key: key,
    Range: `bytes=0-${bytes - 1}`,
    IfMatch: etag,
  }));
  if (!Body) throw new Error('No se encontró el contenido esperado.');
  const stream = Body as NodeJS.ReadableStream & { destroy?: () => void };
  const chunks: Buffer[] = [];
  let received = 0;
  try {
    if (ContentLength !== bytes) throw new Error('Tamaño de cabecera R2 inesperado.');
    for await (const chunk of stream) {
      received += Buffer.byteLength(chunk);
      if (received > bytes) throw new Error('Tamaño de cabecera R2 inesperado.');
      chunks.push(Buffer.from(chunk));
    }
    if (received !== bytes) throw new Error('Cabecera R2 incompleta.');
    return Buffer.concat(chunks, received);
  } finally {
    stream.destroy?.();
  }
}
