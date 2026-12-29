/**
 * Client-side pre-check for `POST /api/cms/assets`.
 *
 * Mirrors the limits in `src/app/api/cms/assets/_lib/image-check.ts` (a test
 * keeps the two equal), so an oversized or non-image file is turned away before
 * it is sent. It is a convenience only: the server sniffs the file's bytes and
 * has the final say.
 */
export const ASSET_MAX_BYTES = 10 * 1024 * 1024;

export const ASSET_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
] as const;

/** Value for the `accept` attribute of the file inputs. */
export const ASSET_ACCEPT = ASSET_MIME_TYPES.join(',');

export const ASSET_RULES_HINT = 'JPEG, PNG, WebP, atau AVIF, maksimal 10 MB.';

/**
 * Why `file` would be rejected, or `null` when it may be sent. The messages
 * match the server's. An empty `file.type` (the browser could not tell) is left
 * to the server, which decides from the bytes anyway.
 */
export function checkAssetFile(file: File): string | null {
  if (file.size === 0) return 'File kosong.';
  if (file.size > ASSET_MAX_BYTES) return 'Ukuran file melebihi batas 10 MB.';

  const accepted: readonly string[] = ASSET_MIME_TYPES;
  if (file.type !== '' && !accepted.includes(file.type)) {
    return 'Tipe file harus image JPEG, PNG, WebP, atau AVIF.';
  }

  return null;
}
