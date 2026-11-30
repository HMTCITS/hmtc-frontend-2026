import { listRevisions } from '@/lib/directus/pages';
import { defineCmsRoute } from '@/lib/directus/route-handler';
import { requireSession } from '@/lib/directus/session';

export const GET = defineCmsRoute('listRevisions', async ({ params }) => {
  const session = await requireSession();
  const items = await listRevisions(session, params.id);
  return { items };
});
