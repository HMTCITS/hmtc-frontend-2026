/**
 * HMTC CMS — webhook signature verification and server-side cache tag derivation.
 *
 * Directus signs the raw UTF-8 request body with `CMS_REVALIDATE_SECRET`
 * using HMAC-SHA256 (`X-CMS-Signature`). Verification runs on the unparsed
 * body string, so whitespace or key-order drift after signing is rejected,
 * and compares 32-byte digests with `crypto.timingSafeEqual`.
 *
 * Cache tags are derived on the server from the validated `{ collection, keys }`
 * body (`cmsEndpoints.revalidate`, `docs/hmtc-cms-integration-plan.md` §4).
 * The request never names a tag.
 */

import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';

import type { CmsRequestBody } from '@/lib/cms/api-contract';
import { cmsTags } from '@/lib/cms/cache-tags';

const HEX_SHA256_REGEX = /^[0-9a-f]{64}$/i;

export type CmsRevalidateBody = CmsRequestBody<'revalidate'>;

/** Hex HMAC-SHA256 of `rawBody`. Used by tests and by whoever signs the call. */
export function computeCmsSignature(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

/**
 * `true` when `signatureHeader` is the hex HMAC-SHA256 of `rawBody`.
 * A `sha256=` prefix is accepted.
 */
export function verifyCmsSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): boolean {
  if (!secret || !signatureHeader) return false;

  const normalized = signatureHeader.trim().replace(/^sha256=/i, '');
  if (!HEX_SHA256_REGEX.test(normalized)) return false;

  const expected = createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest();
  const received = Buffer.from(normalized, 'hex');

  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}

/**
 * Tags to expire for a webhook body. Only `cmsTags.*` values are returned.
 *
 * `cms_pages` expires the page-ID tag of each key plus `cmsTags.routes`. The
 * public identity read (`getPublishedPage` step 1) also carries
 * `cmsTags.routes`, because the webhook knows the page ID, not its route.
 */
export function deriveTagsFromWebhook(body: CmsRevalidateBody): string[] {
  switch (body.collection) {
    case 'cms_pages': {
      const ids = Array.from(new Set(body.keys.map(String)));
      return [...ids.map((id) => cmsTags.pageId(id)), cmsTags.routes];
    }
    case 'cms_page_redirects':
      return [cmsTags.redirects];
    case 'cms_site_settings':
      return [cmsTags.settings];
  }
}
