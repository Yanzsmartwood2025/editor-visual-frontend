import type { NextApiRequest, NextApiResponse } from 'next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import syncHandler from '../pages/api/social/knowledge/google/sync';
import { canReuseGoogleDriveGrant, googleDriveConfigured, googleDrivePickerConfigured } from '../lib/social/knowledge/googleDrive';

const fixtures = vi.hoisted(() => {
  const same = (): Record<string, string> | null => null;
  return {
    generate: vi.fn(),
    loadSummary: vi.fn(same),
    saveSummary: vi.fn(),
    read: vi.fn(),
    updateReceipt: vi.fn(),
    upsertConnection: vi.fn(),
  };
});

vi.mock('../lib/social/http', () => ({
  requireSocialUser: async () => ({ uid: 'owner' }),
}));
vi.mock('../lib/social/ai/generate', () => ({
  generateSocialText: fixtures.generate,
  parseJsonObject: JSON.parse,
}));
vi.mock('../lib/social/knowledge/googleDrive', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/social/knowledge/googleDrive')>()),
  refreshGoogleDriveAccessToken: async () => 'fake-token',
  googleDriveScopeMode: () => 'selected',
  getGoogleDriveFile: async () => ({ id: 'sample-file', name: 'Programa ES.md', mimeType: 'text/markdown', modifiedTime: '2026-12-08T11:00:00Z' }),
  exportGoogleDriveText: fixtures.read,
}));
vi.mock('../lib/social/knowledge/store', () => ({
  getKnowledgeConnection: async () => ({ id: 'connection', status: 'connected' }),
  getLatestProgramSummary: vi.fn(),
  listKnowledgeSourceItems: async () => [{ provider_item_id: 'sample-file' }],
  upsertKnowledgeConnection: fixtures.upsertConnection,
  upsertKnowledgeSourceItem: async () => ({ id: 'item', name: 'Programa ES.md' }),
  contentFingerprint: () => 'test-fingerprint',
  saveProgramSummary: fixtures.saveSummary,
  savePublicationPackage: vi.fn(),
}));
vi.mock('../lib/workspaceStore', () => ({
  getWorkspaceSupabaseAdmin: () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: fixtures.loadSummary(), error: null }),
        then: (resolve: (x: unknown) => unknown) => Promise.resolve(resolve(fixtures.updateReceipt())),
        update: () => query,
      };
      if (!['social_source_items', 'social_program_summaries'].includes(table)) {
        throw new Error('Unexpected table ' + table);
      }
      return query;
    },
  }),
}));

const post = async (body: Record<string, unknown>) => {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  await syncHandler({
    method: 'POST',
    body: { projectId: 'a5678345-ab30-4327-abb8-002a1d76c7d2', ...body },
  } as NextApiRequest, res as unknown as NextApiResponse);
  return res;
};

describe('Google Drive receipt without AI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixtures.loadSummary.mockReturnValue(null);
    fixtures.read.mockResolvedValue('El programa de esta tarde.');
    fixtures.updateReceipt.mockReturnValue({ error: null });
  });

  it('records a readable version but never generates summaries or captions when disabled', async () => {
    const res = await post({ summarize: false, generateCopies: true });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      received: true,
      summaryStatus: 'skipped',
      program: null,
      packages: [],
      source: expect.objectContaining({ name: 'Programa ES.md', last_synced_at: expect.any(String) }),
    }));
    expect(fixtures.read).toHaveBeenCalledOnce();
    expect(fixtures.upsertConnection).toHaveBeenCalledOnce();
    expect(fixtures.generate).not.toHaveBeenCalled();
    expect(fixtures.saveSummary).not.toHaveBeenCalled();
  });

  it('preserves and returns an existing summary for the same version', async () => {
    const existing = { id: 'cached', summary: 'Good summary' };
    fixtures.loadSummary.mockReturnValue(existing);
    const res = await post({ summarize: false });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      summaryStatus: 'reused',
      program: existing,
    }));
    expect(fixtures.generate).not.toHaveBeenCalled();
    expect(fixtures.saveSummary).not.toHaveBeenCalled();
  });

  it('does not report a successful receipt when the database update fails', async () => {
    fixtures.updateReceipt.mockReturnValue({ error: new Error('Database write failed') });
    const res = await post({ summarize: false });
    expect(res.status).toHaveBeenCalledWith(500);
    expect(fixtures.upsertConnection).not.toHaveBeenCalled();
  });

  it('does not record an empty file as a readable receipt', async () => {
    fixtures.read.mockResolvedValue('   ');
    const res = await post({ summarize: false });
    expect(res.status).toHaveBeenCalledWith(500);
    expect(fixtures.updateReceipt).not.toHaveBeenCalled();
    expect(fixtures.generate).not.toHaveBeenCalled();
  });

  it('keeps the old summary generation default for existing callers', async () => {
    fixtures.generate.mockResolvedValue(JSON.stringify({ summary: 'New summary' }));
    fixtures.saveSummary.mockResolvedValue({ id: 'new', summary: 'New summary' });
    const res = await post({ generateCopies: false });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      received: true,
      summaryStatus: 'generated',
      program: { id: 'new', summary: 'New summary' },
    }));
    expect(fixtures.generate).toHaveBeenCalledOnce();
  });
});

describe('Google Drive configuration', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('distinguishes OAuth readiness from file Picker readiness', () => {
    vi.stubEnv('GOOGLE_DRIVE_CLIENT_ID', 'test-client');
    vi.stubEnv('GOOGLE_DRIVE_CLIENT_SECRET', 'test-secret');
    vi.stubEnv('NAYLA_CONNECTOR_ENCRYPTION_KEY', 'test-encryption');
    vi.stubEnv('GOOGLE_DRIVE_PICKER_API_KEY', '');
    vi.stubEnv('GOOGLE_DRIVE_APP_ID', ' ');
    expect(googleDriveConfigured()).toBe(true);
    expect(googleDrivePickerConfigured()).toBe(false);
    vi.stubEnv('GOOGLE_DRIVE_PICKER_API_KEY', 'test-picker');
    vi.stubEnv('GOOGLE_DRIVE_APP_ID', '12345');
    expect(googleDrivePickerConfigured()).toBe(true);
  });
});

it('reuses a persistent Google grant only for the same verified identity', () => {
  expect(canReuseGoogleDriveGrant('same-subject', 'same-subject')).toBe(true);
  expect(canReuseGoogleDriveGrant('old-account', 'new-account')).toBe(false);
  expect(canReuseGoogleDriveGrant(null, null)).toBe(false);
  expect(canReuseGoogleDriveGrant('', '')).toBe(false);
});
