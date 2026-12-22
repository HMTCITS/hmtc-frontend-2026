import { notFound } from 'next/navigation';

import CmsBlocks from '@/components/cms/CmsBlocks';
import Footer from '@/layouts/Footer';
import { getPublishedPage } from '@/lib/directus/public-pages';

import SeminarDosenFallbackPageContent from '../PageContent';

const DEPARTMENT_SLUG = 'research-and-technology';
const PROKER_SLUG = 'seminar-dosen';

export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

export default async function SeminarDosenYearPage({
  params,
}: {
  params: Promise<{ year: string }>;
}) {
  const resolvedParams = await params;
  const yearNum = Number(resolvedParams.year);

  if (isNaN(yearNum)) {
    notFound();
  }

  const page = await getPublishedPage(DEPARTMENT_SLUG, PROKER_SLUG, yearNum);

  if (!page) {
    return <SeminarDosenFallbackPageContent />;
  }

  return (
    <main className='flex min-h-screen flex-col bg-white'>
      <CmsBlocks blocks={page.blocks} />
      <Footer />
    </main>
  );
}
