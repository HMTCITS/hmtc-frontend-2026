import { restoreRevision } from '@/lib/directus/pages';
import { defineCmsRoute } from '@/lib/directus/route-handler';
import { requireSession } from '@/lib/directus/session';

export const POST = defineCmsRoute(
  'restoreRevision',
  async ({ params, body }) => {
    const session = await requireSession();
    const page = await restoreRevision(
      session,
      params.id,
      params.revisionId,
      body,
    );
    return { page };
  },
);
