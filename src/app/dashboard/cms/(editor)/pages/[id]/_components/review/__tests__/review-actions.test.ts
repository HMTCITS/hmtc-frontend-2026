import { cmsEndpoints } from '@/lib/cms/api-contract';
import { cmsError, type CmsErrorCode } from '@/lib/cms/errors';
import { CmsClientError } from '@/lib/cms-client';

import {
  REVIEW_ACTION_CONFIG,
  REVIEW_PANEL_ACTIONS,
  reviewErrorFeedback,
  visibleReviewActions,
} from '../review-actions';

/** lucide-react ships ESM only; Jest does not transform node_modules here. */
jest.mock('lucide-react', () => ({
  RefreshCw: () => null,
  ShieldAlert: () => null,
}));

/** Where each action's note goes in the contract. */
const NOTE_FIELD = {
  submit: { endpoint: 'submitPage', field: 'comment' },
  request_changes: { endpoint: 'requestChanges', field: 'comment' },
  publish: { endpoint: 'publishPage', field: 'changeNote' },
} as const;

describe.each(REVIEW_PANEL_ACTIONS)(
  '%s dialog rules match the API contract',
  (action) => {
    const { endpoint, field } = NOTE_FIELD[action];
    const { maxLength, required } = REVIEW_ACTION_CONFIG[action].dialog;

    function accepts(note?: string): boolean {
      return cmsEndpoints[endpoint].body.safeParse({
        expectedUpdatedAt: '2026-12-06T07:30:00.000Z',
        ...(note === undefined ? {} : { [field]: note }),
      }).success;
    }

    it(`allows ${maxLength} characters and no more`, () => {
      expect(accepts('a'.repeat(maxLength))).toBe(true);
      expect(accepts('a'.repeat(maxLength + 1))).toBe(false);
    });

    it(required ? 'requires text' : 'accepts no text', () => {
      expect(accepts(undefined)).toBe(!required);
      expect(accepts('   ')).toBe(!required);
    });
  },
);

describe('visibleReviewActions', () => {
  it('keeps panel order and drops actions the panel does not handle', () => {
    expect(
      visibleReviewActions([
        'publish',
        'archive',
        'request_changes',
        'unpublish',
        'restore',
        'edit',
        'create_preview',
      ]),
    ).toEqual(['request_changes', 'publish']);
  });
});

function clientError(code: CmsErrorCode, message = 'Pesan dari server.') {
  return new CmsClientError(cmsError(code, message), 400);
}

describe('reviewErrorFeedback', () => {
  it('keeps validation errors in the dialog, with their issues', () => {
    const error = new CmsClientError(
      cmsError('validation_failed', 'Data tidak valid.', {
        issues: [{ path: 'comment', message: 'Komentar wajib diisi.' }],
      }),
      422,
    );

    expect(reviewErrorFeedback(error)).toEqual({
      kind: 'dialog',
      message: 'Data tidak valid.',
      details: ['Komentar wajib diisi.'],
    });
  });

  it('offers a reload for a stale write', () => {
    expect(reviewErrorFeedback(clientError('stale_write'))).toMatchObject({
      kind: 'toast',
      title: 'Halaman sudah berubah',
      refresh: 'action',
    });
  });

  it.each([
    ['self_approval', 'Tidak dapat menyetujui sendiri', 'auto'],
    ['forbidden', 'Akses ditolak', 'auto'],
    ['editing_disabled', 'Editor sedang nonaktif', 'none'],
    ['bad_origin', 'Permintaan tidak sah', 'none'],
  ] as const)('uses the permission copy for %s', (code, title, refresh) => {
    expect(reviewErrorFeedback(clientError(code))).toMatchObject({
      kind: 'toast',
      title,
      refresh,
    });
  });

  it('shows the server message and re-fetches on an invalid transition', () => {
    expect(
      reviewErrorFeedback(
        clientError('invalid_transition', 'Aksi ini tidak tersedia.'),
      ),
    ).toMatchObject({
      kind: 'toast',
      title: 'Aksi ini tidak tersedia.',
      refresh: 'auto',
    });
  });

  it('falls back to the server message, or generic copy for a non-CMS error', () => {
    expect(
      reviewErrorFeedback(clientError('internal', 'Directus tidak merespons.')),
    ).toEqual({
      kind: 'toast',
      title: 'Directus tidak merespons.',
      refresh: 'none',
    });
    expect(reviewErrorFeedback(new TypeError('Failed to fetch'))).toEqual({
      kind: 'toast',
      title: 'Aksi review gagal. Coba lagi.',
      refresh: 'none',
    });
  });
});
