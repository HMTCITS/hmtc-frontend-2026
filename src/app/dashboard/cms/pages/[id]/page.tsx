import { CmsShell } from '../../_components/cms-shell';
import { CmsError } from '../../_components/cms-states';
import { requireEditorSession } from '../../_lib/editor-session';
import { PageEditor } from './page-editor';

export default async function CmsPageEditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireEditorSession();
  if (!session) {
    return <CmsError message='Directus tidak merespons. Coba lagi beberapa saat lagi.' />;
  }

  const { id } = await params;
  const { user } = session;
  return (
    <CmsShell user={{ name: user.name, email: user.email }}>
      <PageEditor id={id} />
    </CmsShell>
  );
}
