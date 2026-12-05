import { describe, expect, it } from 'vitest';
import { matchesPhotoHeader, photoContentType } from '../lib/photoUpload';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XMf8AAAAASUVORK5CYII=',
  'base64',
);
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

function isoHeader(brand: string, compatible: string) {
  const header = Buffer.alloc(20);
  header.writeUInt32BE(header.length, 0);
  header.write('ftyp', 4);
  header.write(brand, 8);
  header.write(compatible, 16);
  return header;
}

describe('Nayla photo admission', () => {
  it('normalizes raster uploads without depending on browser MIME metadata', () => {
    expect(photoContentType('JPG', 'application/octet-stream')).toBe('image/jpeg');
    expect(photoContentType('jpeg', 'image/pjpeg')).toBe('image/jpeg');
    expect(photoContentType('heic', 'image/heif')).toBe('image/heic');
    expect(photoContentType('png', 'image/gif')).toBeNull();
    expect(photoContentType('svg', 'image/svg+xml')).toBeNull();
    expect(photoContentType('constructor')).toBeNull();
  });

  it('checks signatures and minimal structure before admitting common photos', () => {
    expect(matchesPhotoHeader(png, 'image/png')).toBe(true);
    expect(matchesPhotoHeader(gif, 'image/gif')).toBe(true);
    expect(matchesPhotoHeader(gif, 'image/png')).toBe(false);
    expect(matchesPhotoHeader(png.subarray(0, 8), 'image/png')).toBe(false);
    expect(matchesPhotoHeader(Buffer.alloc(20), 'image/webp')).toBe(false);
  });

  it('distinguishes AVIF and HEIF from other ISO media containers', () => {
    expect(matchesPhotoHeader(isoHeader('mif1', 'avif'), 'image/avif')).toBe(true);
    expect(matchesPhotoHeader(isoHeader('mif1', 'avif'), 'image/heif')).toBe(false);
    expect(matchesPhotoHeader(isoHeader('heic', 'mif1'), 'image/heic')).toBe(true);
    expect(matchesPhotoHeader(isoHeader('isom', 'mp42'), 'image/avif')).toBe(false);
  });
});
