import type { Metadata } from 'next';

import Typography from '@/components/Typography';
import { BlockList } from '@/lib/directus/block-renderers';
import { getPreviewRevision } from '@/lib/directus/preview-grants';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

const renderContext = {
  resolveAssetUrl: (assetId: string) =>
    `https://directus.hmtc-its.com/assets/${encodeURIComponent(assetId)}`,
};

function LinkUnavailable() {
  return (
    <main className='layout py-16'>
      <Typography as='h1' font='helveticaNeue' weight='regular' variant='k2'>
        Tautan pratinjau tidak tersedia
      </Typography>
      <Typography font='satoshi' variant='b2' className='mt-4'>
        Tautan ini tidak dapat digunakan. Minta tautan pratinjau baru kepada
        editor.
      </Typography>
    </main>
  );
}

export default async function PreviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const preview = await getPreviewRevision(token);

  if (!preview) return <LinkUnavailable />;

  return (
    <main>
      <div className='border-b border-black/10 px-6 py-3'>
        <Typography font='satoshi' variant='b4' aria-hidden='true'>
          Pratinjau CMS
        </Typography>
      </div>
      <BlockList blocks={preview.blocks} context={renderContext} />
    </main>
  );
}
