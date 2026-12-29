import { cmsPermissionCopy } from '@/app/dashboard/cms/_components/cms-states';
import type { PageDetail } from '@/lib/cms/dto';
import type { PageAction } from '@/lib/cms/vocab';
import { CmsClientError } from '@/lib/cms-client';

/**
 * Review actions this panel renders, in button order.
 *
 * `allowedActions` comes from the server and is the only input: the panel never
 * works out roles itself. `edit` and `create_preview` belong to the editor
 * screen, and `unpublish`, `archive` and `restore` have no Route Handler yet, so
 * none of them render here even when the server allows them.
 *
 * To add one: list it here, give it an entry in `REVIEW_ACTION_CONFIG`, and add
 * a case to `sendReviewAction` in `use-review-actions.ts`.
 */
export const REVIEW_PANEL_ACTIONS = [
  'submit',
  'request_changes',
  'publish',
] as const satisfies readonly PageAction[];

export type ReviewPanelAction = (typeof REVIEW_PANEL_ACTIONS)[number];

export type ReviewActionConfig = {
  label: string;
  variant: 'default' | 'outline';
  dialog: {
    title: string;
    description: string;
    fieldLabel: string;
    placeholder: string;
    confirmLabel: string;
    /** The note must contain text other than whitespace. */
    required: boolean;
    /** Same limit as the action's body in `src/lib/cms/api-contract.ts`. */
    maxLength: number;
  };
  successMessage: string;
};

export const REVIEW_ACTION_CONFIG: Record<
  ReviewPanelAction,
  ReviewActionConfig
> = {
  submit: {
    label: 'Ajukan review',
    variant: 'default',
    dialog: {
      title: 'Ajukan untuk review',
      description:
        'Halaman tidak bisa diedit selama direview, sampai reviewer meminta perubahan atau publisher mempublikasikannya.',
      fieldLabel: 'Komentar untuk reviewer (opsional)',
      placeholder: 'Contoh: jadwal dan lokasi sudah diperbarui.',
      confirmLabel: 'Ajukan',
      required: false,
      maxLength: 1000,
    },
    successMessage: 'Halaman diajukan untuk review',
  },
  request_changes: {
    label: 'Minta perubahan',
    variant: 'outline',
    dialog: {
      title: 'Minta perubahan',
      description:
        'Halaman kembali ke editor dengan status Perlu revisi. Jelaskan apa yang perlu diubah.',
      fieldLabel: 'Komentar',
      placeholder: 'Contoh: tanggal pendaftaran belum sesuai poster.',
      confirmLabel: 'Minta perubahan',
      required: true,
      maxLength: 1000,
    },
    successMessage: 'Perubahan diminta',
  },
  publish: {
    label: 'Publikasikan',
    variant: 'default',
    dialog: {
      title: 'Publikasikan halaman',
      description: 'Versi yang direview ini akan tampil di situs publik.',
      fieldLabel: 'Catatan perubahan (opsional)',
      placeholder: 'Contoh: menambahkan jadwal hari kedua.',
      confirmLabel: 'Publikasikan',
      required: false,
      maxLength: 500,
    },
    successMessage: 'Halaman dipublikasikan',
  },
};

/** The server's `allowedActions`, narrowed to the actions this panel handles. */
export function visibleReviewActions(
  allowed: readonly PageAction[],
): ReviewPanelAction[] {
  return REVIEW_PANEL_ACTIONS.filter((action) => allowed.includes(action));
}

export type ReviewNotice = { title: string; description: string };

const UNRECORDED_SUBMISSION: ReviewNotice = {
  title: 'Pengajuan tidak tercatat',
  description:
    'Tidak ada yang bisa mempublikasikan halaman ini. Minta perubahan, lalu ajukan ulang.',
};

/**
 * Why `publish` is missing, when the reason is self-approval (C3).
 *
 * The server drops `publish` for the submitter (admins included) and, failing
 * closed, for everyone when no submission is recorded. Without this notice the
 * button would just be gone.
 */
export function reviewNotice(
  page: Pick<PageDetail, 'status' | 'allowedActions' | 'lastSubmission'>,
  currentUserId: string,
): ReviewNotice | null {
  if (page.status !== 'in_review') return null;
  if (page.lastSubmission === null) return UNRECORDED_SUBMISSION;
  if (
    !page.allowedActions.includes('publish') &&
    page.lastSubmission.actorId === currentUserId
  ) {
    return cmsPermissionCopy('self_approval');
  }
  return null;
}

/**
 * How a failed review action is shown.
 *
 * - `dialog`: stays in the open dialog (`validation_failed`).
 * - `toast`: closes the dialog. `refresh` is `'action'` for a "Muat ulang"
 *   button on the toast, `'auto'` to re-fetch the page at once because the
 *   panel's copy is out of date, or `'none'`.
 */
export type ReviewErrorFeedback =
  | { kind: 'dialog'; message: string; details: string[] }
  | {
      kind: 'toast';
      title: string;
      description?: string;
      refresh: 'action' | 'auto' | 'none';
    };

const FALLBACK_ERROR = 'Aksi review gagal. Coba lagi.';

/** Maps an error from `cmsFetch` to its feedback by `code`, never by message. */
export function reviewErrorFeedback(error: unknown): ReviewErrorFeedback {
  if (!(error instanceof CmsClientError)) {
    return { kind: 'toast', title: FALLBACK_ERROR, refresh: 'none' };
  }

  switch (error.code) {
    case 'validation_failed':
      return {
        kind: 'dialog',
        message: error.message,
        details: (error.body.error.issues ?? []).map((issue) => issue.message),
      };
    case 'stale_write':
      return {
        kind: 'toast',
        title: 'Halaman sudah berubah',
        description:
          'Ada perubahan yang tersimpan setelah halaman ini dimuat. Muat ulang, lalu coba lagi.',
        refresh: 'action',
      };
    case 'self_approval':
    case 'forbidden':
    case 'editing_disabled':
    case 'bad_origin': {
      const copy = cmsPermissionCopy(error.code);
      return {
        kind: 'toast',
        title: copy.title,
        description: copy.description,
        // The server refused an action the panel offered, so the panel's
        // `allowedActions` is stale. A re-fetch cannot fix the other two.
        refresh:
          error.code === 'self_approval' || error.code === 'forbidden'
            ? 'auto'
            : 'none',
      };
    }
    case 'invalid_transition':
      return {
        kind: 'toast',
        title: error.message,
        description:
          'Status halaman sudah berubah. Data terbaru sedang dimuat.',
        refresh: 'auto',
      };
    default:
      return { kind: 'toast', title: error.message, refresh: 'none' };
  }
}
