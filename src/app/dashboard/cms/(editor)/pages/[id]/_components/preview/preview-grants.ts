import { cmsPermissionCopy } from '@/app/dashboard/cms/_components/cms-states';
import type { PreviewGrantDto } from '@/lib/cms/dto';
import { CmsClientError } from '@/lib/cms-client';

export type GrantState = 'active' | 'expired' | 'revoked';

/** Revocation wins over expiry: a revoked link is reported as revoked. */
export function grantState(
  grant: Pick<PreviewGrantDto, 'expiresAt' | 'revokedAt'>,
  now: number,
): GrantState {
  if (grant.revokedAt !== null) return 'revoked';
  return Date.parse(grant.expiresAt) <= now ? 'expired' : 'active';
}

export const GRANT_STATE_LABEL: Record<GrantState, string> = {
  active: 'Aktif',
  expired: 'Kedaluwarsa',
  revoked: 'Dicabut',
};

/**
 * Whether to offer "Cabut" on a grant. Mirrors the server rule (creator, a
 * publisher of the department, or an admin) only to hide a button that would
 * be refused; the server still decides.
 */
export function canOfferRevoke(
  grant: Pick<PreviewGrantDto, 'createdById'>,
  state: GrantState,
  currentUserId: string,
  canRevokeOthers: boolean,
): boolean {
  if (state !== 'active') return false;
  return canRevokeOthers || grant.createdById === currentUserId;
}

/**
 * The API returns `/preview/{token}`; reviewers outside the editor need the
 * full URL, so it is resolved against the editor's own origin.
 */
export function absolutePreviewUrl(url: string, origin: string): string {
  return new URL(url, origin).toString();
}

export type PreviewErrorFeedback = {
  title: string;
  description?: string;
  /** Re-fetch at once because the panel's copy is out of date. */
  refresh: boolean;
};

/** Maps an error from `cmsFetch` to its feedback by `code`, never by message. */
export function previewErrorFeedback(
  error: unknown,
  fallback: string,
): PreviewErrorFeedback {
  if (!(error instanceof CmsClientError)) {
    return { title: fallback, refresh: false };
  }

  switch (error.code) {
    case 'rate_limited':
      return {
        title: 'Terlalu banyak link dibuat',
        description: 'Tunggu sebentar, lalu coba lagi.',
        refresh: false,
      };
    case 'invalid_transition':
      return {
        title: error.message,
        description:
          'Status halaman sudah berubah. Data terbaru sedang dimuat.',
        refresh: true,
      };
    case 'not_found':
      return {
        title: error.message,
        description: 'Daftar link sedang dimuat ulang.',
        refresh: true,
      };
    case 'forbidden':
    case 'editing_disabled':
    case 'bad_origin': {
      const copy = cmsPermissionCopy(error.code);
      return {
        title: copy.title,
        description:
          error.code === 'forbidden' ? error.message : copy.description,
        refresh: error.code === 'forbidden',
      };
    }
    default:
      return { title: error.message, refresh: false };
  }
}
