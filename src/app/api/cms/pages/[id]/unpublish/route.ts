import { unpublishPage } from '@/lib/directus/pages';
import { defineCmsRoute } from '@/lib/directus/route-handler';
import { requireSession } from '@/lib/directus/session';

export const POST = defineCmsRoute(
  'unpublishPage',
  async ({ params, body }) => {
    const session = await requireSession();
    const page = await unpublishPage(session, params.id, body);
    return { page };
  },
);
