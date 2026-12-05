// Input family validation only. A matching header is not a full decode or a malware scan.
export const MAX_NAYLA_PHOTO_BYTES = 64 * 1024 * 1024;
export const MAX_NAYLA_PHOTO_HEADER_BYTES = 4096;

const photoSpecs = {
  jpg: ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  jpeg: ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  png: ['image/png', 'image/x-png'],
  gif: ['image/gif'],
  webp: ['image/webp'],
  avif: ['image/avif', 'image/avif-sequence'],
  heic: ['image/heic', 'image/heic-sequence', 'image/heif', 'image/heif-sequence'],
  heif: ['image/heif', 'image/heif-sequence', 'image/heic', 'image/heic-sequence'],
} as const;

type Extension = keyof typeof photoSpecs;

export function photoContentType(extension: string, suppliedMime?: string | null): string | null {
  const ext = extension.toLowerCase();
  if (!Object.hasOwn(photoSpecs, ext)) return null;
  const allowed: readonly string[] = photoSpecs[ext as Extension];
  const mime = suppliedMime?.trim().toLowerCase();
  if (mime && mime !== 'application/octet-stream' && !allowed.includes(mime)) return null;
  return allowed[0];
}

const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const avifBrands = new Set(['avif', 'avis']);
const heifBrands = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1']);

function matchesIsoImageFamily(buf: Buffer, avif: boolean): boolean {
  if (buf.length < 16 || buf.toString('ascii', 4, 8) !== 'ftyp') return false;
  const boxSize = buf.readUInt32BE(0);
  if (boxSize < 16 || boxSize % 4 || boxSize > buf.length) return false;
  const brands = new Set([buf.toString('ascii', 8, 12)]);
  for (let i = 16; i < boxSize; i += 4) brands.add(buf.toString('ascii', i, i + 4));
  if ([...brands].some(brand => avifBrands.has(brand))) return avif;
  return !avif && [...brands].some(brand => heifBrands.has(brand));
}

export function matchesPhotoHeader(buf: Buffer, canonicalMime: string): boolean {
  buf = buf.subarray(0, MAX_NAYLA_PHOTO_HEADER_BYTES);
  if (buf.length < 12) return false;
  switch (canonicalMime) {
    case 'image/jpeg':
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff && buf[3] !== 0 && buf[3] !== 0xd9;
    case 'image/png':
      return buf.length >= 33 && buf.subarray(0, 8).equals(pngHeader) && buf.readUInt32BE(8) === 13 &&
        buf.toString('ascii', 12, 16) === 'IHDR' && buf.readUInt32BE(16) > 0 && buf.readUInt32BE(20) > 0;
    case 'image/gif':
      return ['GIF87a', 'GIF89a'].includes(buf.toString('ascii', 0, 6)) &&
        buf.readUInt16LE(6) > 0 && buf.readUInt16LE(8) > 0;
    case 'image/webp':
      return buf.length >= 20 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP' &&
        ['VP8 ', 'VP8L', 'VP8X'].includes(buf.toString('ascii', 12, 16));
    case 'image/avif':
      return matchesIsoImageFamily(buf, true);
    case 'image/heic':
    case 'image/heif':
      return matchesIsoImageFamily(buf, false);
    default:
      return false;
  }
}
