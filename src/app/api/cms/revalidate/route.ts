/**
 * `POST /api/cms/revalidate` — Directus → Next.js cache invalidation.
 *
 * One Directus serves both staging and production (R3), so Directus calls
 * this handler on every deployed frontend when `cms_pages`,
 * `cms_page_redirects` or `cms_site_settings` change outside Next.js (Studio
 * edits, the other environment). Contract: `cmsEndpoints.revalidate`.
 *
 * `defineCmsRoute` validates the body and hands over the raw text; the
 * signature is checked here against that raw text before any tag is touched.
 */
import { revalidateTag } from 'next/cache';

import { CmsError } from '@/lib/cms/errors';
import { getCmsEnv } from '@/lib/directus/env';
import {
  deriveTagsFromWebhook,
  verifyCmsSignature,
} from '@/lib/directus/revalidate';
import { defineCmsRoute } from '@/lib/directus/route-handler';

export const POST = defineCmsRoute(
  'revalidate',
  async ({ request, rawBody, body }) => {
    const { revalidateSecret } = getCmsEnv();
    const signature = request.headers.get('x-cms-signature');

    if (!verifyCmsSignature(rawBody, signature, revalidateSecret)) {
      throw new CmsError(
        'unauthenticated',
        'Tanda tangan webhook tidak valid.',
      );
    }

    const tags = deriveTagsFromWebhook(body);
    for (const tag of tags) revalidateTag(tag, { expire: 0 });

    return { revalidated: tags.length };
  },
);
