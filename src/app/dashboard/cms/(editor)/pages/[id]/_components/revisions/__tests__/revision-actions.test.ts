import { CmsClientError } from '@/lib/cms-client';

import { restoreErrorFeedback, revisionAuthorLabel } from '../revision-actions';

jest.mock('lucide-react', () => ({
  RefreshCw: () => null,
  ShieldAlert: () => null,
}));

const err = (code: Parameters<typeof makeBody>[0], message = 'Pesan server') =>
  new CmsClientError(makeBody(code, message), 409);
function makeBody(
  code: ConstructorParameters<typeof CmsClientError>[0]['error']['code'],
  message: string,
) {
  return { error: { code, message } };
}

describe('restoreErrorFeedback', () => {
  it('offers a reload on a stale write', () => {
    expect(restoreErrorFeedback(err('stale_write')).refresh).toBe('action');
  });

  it('re-fetches at once on invalid_transition, not_found and forbidden', () => {
    expect(restoreErrorFeedback(err('invalid_transition')).refresh).toBe(
      'auto',
    );
    expect(restoreErrorFeedback(err('not_found')).refresh).toBe('auto');
    expect(restoreErrorFeedback(err('forbidden')).refresh).toBe('auto');
  });

  it('explains a snapshot that no longer fits the block schema', () => {
    expect(restoreErrorFeedback(err('invalid_blocks'))).toEqual({
      title: 'Revisi ini tidak bisa dipulihkan',
      description: expect.stringContaining('jenis blok'),
      refresh: 'none',
    });
  });

  it('does not re-fetch when editing is disabled', () => {
    expect(restoreErrorFeedback(err('editing_disabled')).refresh).toBe('none');
  });

  it('falls back for errors that are not from the CMS client', () => {
    expect(restoreErrorFeedback(new Error('boom'))).toEqual({
      title: 'Gagal memulihkan revisi. Coba lagi.',
      refresh: 'none',
    });
  });
});

describe('revisionAuthorLabel', () => {
  const me = '11111111-1111-4111-8111-111111111111';

  it('shows "Kamu" for the current user', () => {
    expect(
      revisionAuthorLabel({ authorId: me, authorName: 'Local Editor' }, me),
    ).toBe('Kamu');
  });

  it('keeps the server label for anyone else, and a fallback when null', () => {
    expect(
      revisionAuthorLabel(
        {
          authorId: '22222222-2222-4222-8222-222222222222',
          authorName: 'Anggota CMS',
        },
        me,
      ),
    ).toBe('Anggota CMS');
    expect(revisionAuthorLabel({ authorId: null, authorName: null }, me)).toBe(
      'Anggota CMS',
    );
  });
});
