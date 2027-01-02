import { unstable_cache } from 'next/cache';
import { notFound, unstable_rethrow } from 'next/navigation';

import CmsBlocks from '@/components/cms/CmsBlocks';
import { getProkerEditionYears, PROKER_BASE_PATHS } from '@/lib/config';
import { logError } from '@/lib/directus/logger';
import {
  getPublishedPage,
  type PublishedPage,
} from '@/lib/directus/public-pages';

import SeminarDosen2FallbackPageContent from '../PageContent';

const DEPARTMENT_SLUG = 'research-and-technology';
const PROKER_SLUG = 'seminar-dosen-2';

/** Any year may be published from the CMS, so years are resolved on demand. */
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

/** Editions that were live as hardcoded pages before the CMS. */
function hasHardcodedEdition(year: number): boolean {
  return getProkerEditionYears(PROKER_BASE_PATHS.seminarDosen2).includes(year);
}

/**
 * Limits how long a page rendered during an outage stays cached.
 *
 * This route is cached until a CMS tag is revalidated, so a fallback rendered
 * while Directus was down would hide the CMS page until the next publish.
 * Reading a cache entry that lives 60 seconds gives the page that same
 * lifetime. It runs only in the error path: a normal render has no time-based
 * revalidation (AGENTS.md §13).
 */
const expireOutageRender = unstable_cache(
  async () => true,
  ['seminar-dosen-2-outage'],
  { revalidate: 60 },
);

/**
 * The published CMS page, or `null`.
 *
 * `getPublishedPage` throws when Directus is down or not configured yet. For a
 * hardcoded edition that must not take down a page that is already live, so
 * the error is logged and the fallback renders. Other years have nothing to
 * fall back to, and an outage must not look like a 404, so they still throw.
 */
async function readPage(year: number): Promise<PublishedPage | null> {
  try {
    return await getPublishedPage(DEPARTMENT_SLUG, PROKER_SLUG, year);
  } catch (error) {
    unstable_rethrow(error);
    if (!hasHardcodedEdition(year)) throw error;
    logError(
      'seminar-dosen-2',
      `CMS gagal dibaca, edisi ${year} memakai konten hardcoded`,
      error,
    );
    await expireOutageRender();
    return null;
  }
}

/**
 * Transition from hardcoded to CMS content: the CMS page wins, and a hardcoded
 * edition is the fallback until it is published in the CMS. While the fallback
 * exists, unpublishing that edition brings the hardcoded page back instead of
 * a 404. Remove `PageContent` once the CMS page is live.
 */
export default async function SeminarDosen2YearPage({
  params,
}: {
  params: Promise<{ year: string }>;
}) {
  const { year } = await params;
  if (!/^\d{4}$/.test(year)) notFound();

  const yearNum = Number(year);
  const page = await readPage(yearNum);
  if (page) return <CmsBlocks blocks={page.blocks} />;
  if (hasHardcodedEdition(yearNum)) return <SeminarDosen2FallbackPageContent />;

  notFound();
}
