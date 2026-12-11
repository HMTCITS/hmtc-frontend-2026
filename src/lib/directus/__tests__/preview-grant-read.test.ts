/** @jest-environment node */
import { createBlock } from '@/lib/directus/blocks';
import { getPreviewRevision } from '@/lib/directus/preview-grants';
import { hashPreviewToken } from '@/lib/directus/preview-token';

import { directusReadNoStore, DirectusRequestError } from '../client';

jest.mock('server-only', () => ({}));
jest.mock('../client', () => {
  const actual = jest.requireActual('../client');
  return {
    ...actual,
    directusReadNoStore: jest.fn(),
  };
});

const PAGE_ID = '11111111-1111-4111-8111-111111111111';
const REVISION_ID = '22222222-2222-4222-8222-222222222222';
const TOKEN = 'test-preview-token';
const readNoStore = jest.mocked(directusReadNoStore);

function grant(overrides: Record<string, unknown> = {}) {
  return {
    data: [
      {
        id: '33333333-3333-4333-8333-333333333333',
        page: PAGE_ID,
        revision: REVISION_ID,
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        revoked_at: null,
        ...overrides,
      },
    ],
  };
}

function revision(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      id: REVISION_ID,
      page: PAGE_ID,
      title: 'Preview title',
      blocks: [createBlock('hero')],
      blocks_schema_version: 1,
      ...overrides,
    },
  };
}

describe('preview grant read', () => {
  beforeEach(() => {
    readNoStore.mockReset();
  });

  it('hashes before lookup and reads both grant and revision without caching', async () => {
    readNoStore.mockResolvedValueOnce(grant()).mockResolvedValueOnce(revision());

    const result = await getPreviewRevision(TOKEN);

    expect(result?.title).toBe('Preview title');
    expect(readNoStore).toHaveBeenCalledTimes(2);
    const [lookupPath] = readNoStore.mock.calls[0]!;
    expect(lookupPath).toContain(encodeURIComponent(hashPreviewToken(TOKEN)));
    expect(lookupPath).not.toContain(TOKEN);
    expect(readNoStore.mock.calls[1]?.[0]).toContain(REVISION_ID);
  });

  it.each([
    ['revoked', { revoked_at: new Date().toISOString() }],
    ['expired', { expires_at: new Date(Date.now() - 60_000).toISOString() }],
  ])('returns no preview for a %s grant', async (_label, overrides) => {
    readNoStore.mockResolvedValueOnce(grant(overrides));

    await expect(getPreviewRevision(TOKEN)).resolves.toBeNull();
    expect(readNoStore).toHaveBeenCalledTimes(1);
  });

  it('returns no preview when the referenced revision is missing', async () => {
    readNoStore
      .mockResolvedValueOnce(grant())
      .mockRejectedValueOnce(new DirectusRequestError('not_found', 'missing'));

    await expect(getPreviewRevision(TOKEN)).resolves.toBeNull();
  });
});
