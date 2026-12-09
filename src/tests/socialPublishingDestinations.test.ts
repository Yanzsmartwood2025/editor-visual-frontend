import { describe, expect, it } from 'vitest';
import { PublicationSelectionError, uniquePublicationIds, verifyPublicationDestinations } from '../lib/social/publishing/destinations';

const youtube = { status: 'connected', provider: 'upload_post', platform: 'youtube' };
const tiktok = { status: 'connected', provider: 'zernio', platform: 'tiktok' };

describe('direct publishing selection', () => {
  it('deduplicates a selected account without reordering destinations', () => {
    expect(uniquePublicationIds(['a', 'b', 'a'])).toEqual(['a', 'b']);
  });
  it('rejects a stale or unavailable selection rather than partially publishing it', () => {
    expect(() => verifyPublicationDestinations([youtube, { ...tiktok, status: 'reauth' }])).toThrow(PublicationSelectionError);
    expect(() => verifyPublicationDestinations([youtube, { ...tiktok, provider: 'unavailable' }])).toThrow(PublicationSelectionError);
    expect(() => verifyPublicationDestinations([])).toThrow(PublicationSelectionError);
  });
  it('rejects ambiguous Route A platforms and supports intentionally distinct destinations', () => {
    expect(() => verifyPublicationDestinations([youtube, { ...youtube }])).toThrow(PublicationSelectionError);
    expect(verifyPublicationDestinations([youtube, tiktok])).toEqual([youtube, tiktok]);
    expect(verifyPublicationDestinations([youtube, { ...youtube, provider: 'zernio' }])).toHaveLength(2);
  });
});
