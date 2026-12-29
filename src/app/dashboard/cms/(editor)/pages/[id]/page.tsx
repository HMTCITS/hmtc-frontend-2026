import { requireEditorSession } from '../../../_lib/editor-session';
import { PageEditor } from './page-editor';

export default async function CmsPageEditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // The layout redirect alone does not stop this page from rendering. The
  // layout also shows the shell, and the error state when Directus is down.
  const session = await requireEditorSession();
  if (!session) return null;

  const { id } = await params;
  // Keyed, so opening another page never starts from this page's edits.
  return (
    <PageEditor
      key={id}
      id={id}
      currentUserId={session.user.id}
      isAdmin={session.user.isAdmin}
      memberships={session.user.memberships}
    />
  );
}
