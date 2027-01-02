import { notFound } from 'next/navigation';

import CmsBlocks from '@/components/cms/CmsBlocks';
import { logError } from '@/lib/directus/logger';
import { getPublishedPage } from '@/lib/directus/public-pages';

import FallbackPageContent from '../PageContent';
import SeminarDosen3YearPage from './page';

const mockExpireOutageRender = jest.fn();
jest.mock('next/cache', () => ({
  unstable_cache: (_fn: unknown, _key: unknown, options: unknown) => () =>
    mockExpireOutageRender(options),
}));
jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  unstable_rethrow: jest.fn(),
}));
jest.mock('../../../../components/cms/CmsBlocks', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../PageContent', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../../lib/directus/logger', () => ({ logError: jest.fn() }));
jest.mock('../../../../lib/directus/public-pages', () => ({
  getPublishedPage: jest.fn(),
}));

const mockedGetPage = jest.mocked(getPublishedPage);
const renderYear = (year: string) =>
  SeminarDosen3YearPage({ params: Promise.resolve({ year }) });

beforeEach(() => {
  jest.clearAllMocks();
  mockedGetPage.mockResolvedValue(null);
});

describe('/research-and-technology/seminar-dosen-3/[year]', () => {
  it('renders the published CMS page when there is one', async () => {
    const blocks = [{ id: 'a' }];
    mockedGetPage.mockResolvedValue({ blocks } as never);

    const element = await renderYear('2026');

    expect(mockedGetPage).toHaveBeenCalledWith(
      'research-and-technology',
      'seminar-dosen-3',
      2026,
    );
    expect(element.type).toBe(CmsBlocks);
    expect(element.props).toEqual({ blocks });
  });

  it('falls back to the hardcoded edition until it is published', async () => {
    expect((await renderYear('2026')).type).toBe(FallbackPageContent);
    expect(mockExpireOutageRender).not.toHaveBeenCalled();
  });

  it.each(['1999', '2031', '9999'])(
    'answers 404 for %s, which has no edition',
    async (year) => {
      await expect(renderYear(year)).rejects.toThrow('NOT_FOUND');
    },
  );

  it.each(['abc', '2026.0', '02026'])(
    'answers 404 for the malformed year %s without asking Directus',
    async (year) => {
      await expect(renderYear(year)).rejects.toThrow('NOT_FOUND');
      expect(notFound).toHaveBeenCalled();
      expect(mockedGetPage).not.toHaveBeenCalled();
    },
  );

  it('keeps the hardcoded edition up, and logs, when Directus fails', async () => {
    mockedGetPage.mockRejectedValue(new Error('down'));

    expect((await renderYear('2026')).type).toBe(FallbackPageContent);
    expect(logError).toHaveBeenCalledTimes(1);
    // Not cached for good, or the CMS page would stay hidden after recovery.
    expect(mockExpireOutageRender).toHaveBeenCalledWith({ revalidate: 60 });
  });

  it('does not turn an outage into a 404 for other years', async () => {
    mockedGetPage.mockRejectedValue(new Error('down'));

    await expect(renderYear('2031')).rejects.toThrow('down');
  });
});

