import { cmsPermissionCopy } from '@/app/dashboard/cms/_components/cms-states';
import type { RevisionSummary } from '@/lib/cms/dto';
import { CmsClientError } from '@/lib/cms-client';

/**
 * How a failed restore is shown. Restore has no form, so every failure is a
 * toast. `refresh` is `'action'` for a "Muat ulang" button on the toast,
 * `'auto'` to re-fetch at once because the panel's copy is out of date, or
 * `'none'`.
 */
export type RestoreErrorFeedback = {
  title: string;
  description?: string;
  refresh: 'action' | 'auto' | 'none';
};

const FALLBACK_ERROR = 'Gagal memulihkan revisi. Coba lagi.';

/** Maps an error from `cmsFetch` to its feedback by `code`, never by message. */
export function restoreErrorFeedback(error: unknown): RestoreErrorFeedback {
  if (!(error instanceof CmsClientError)) {
    return { title: FALLBACK_ERROR, refresh: 'none' };
  }

  switch (error.code) {
    case 'stale_write':
      return {
        title: 'Halaman sudah berubah',
        description:
          'Ada perubahan yang tersimpan setelah halaman ini dimuat. Muat ulang, lalu coba lagi.',
        refresh: 'action',
      };
    case 'invalid_transition':
      return {
        title: error.message,
        description:
          'Status halaman sudah berubah. Data terbaru sedang dimuat.',
        refresh: 'auto',
      };
    case 'not_found':
      return {
        title: 'Revisi tidak ditemukan',
        description: 'Daftar revisi sedang dimuat ulang.',
        refresh: 'auto',
      };
    case 'invalid_blocks':
      return {
        title: 'Revisi ini tidak bisa dipulihkan',
        description:
          'Isinya tidak lagi cocok dengan jenis blok yang tersedia sekarang.',
        refresh: 'none',
      };
    case 'forbidden':
    case 'editing_disabled':
    case 'bad_origin': {
      const copy = cmsPermissionCopy(error.code);
      return {
        title: copy.title,
        description: copy.description,
        // The server refused an action the panel offered, so the panel's
        // `allowedActions` is stale. A re-fetch cannot fix the other two.
        refresh: error.code === 'forbidden' ? 'auto' : 'none',
      };
    }
    default:
      return { title: error.message, refresh: 'none' };
  }
}

/** "Kamu" for the current user; everyone else arrives anonymised. */
export function revisionAuthorLabel(
  revision: Pick<RevisionSummary, 'authorId' | 'authorName'>,
  currentUserId: string,
): string {
  if (revision.authorId !== null && revision.authorId === currentUserId) {
    return 'Kamu';
  }
  return revision.authorName ?? 'Anggota CMS';
}
