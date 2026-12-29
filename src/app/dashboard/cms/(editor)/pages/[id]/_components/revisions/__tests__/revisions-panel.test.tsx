import '@testing-library/jest-dom';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { toast } from 'sonner';

import type { PageDetail, RevisionSummary } from '@/lib/cms/dto';
import { cmsKeys } from '@/lib/query-keys';

import { RevisionsPanel } from '..';

/** lucide-react ships ESM only; Jest does not transform node_modules here. */
jest.mock('lucide-react', () => ({
  RefreshCw: () => null,
  ShieldAlert: () => null,
  XIcon: () => null,
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

const PAGE_ID = '5f0a2f52-9c6e-4c31-9d47-1a2b3c4d5e01';
const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const LIVE_REV = '6a0b3c63-0d7f-4d42-8e58-2b3c4d5e6f03';
const OLD_REV = '6a0b3c63-0d7f-4d42-8e58-2b3c4d5e6f01';
const UPDATED_AT = '2026-12-06T07:30:00.000Z';

function makePage(overrides: Partial<PageDetail> = {}): PageDetail {
  return {
    id: PAGE_ID,
    title: 'Bluecamp 2026',
    slug: 'bluecamp',
    pageType: 'event',
    status: 'published',
    departmentId: '7870e406-aaef-430e-8df8-1c7f8d2b3682',
    prokerId: 'faf07ffb-76be-4a4f-b897-4e970dc99e00',
    editionYear: 2026,
    isLive: true,
    publishedAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
    path: '/research-and-technology/bluecamp/2026',
    blocks: [],
    invalidBlocks: [],
    excerpt: null,
    featuredImageId: null,
    seoTitle: null,
    seoDescription: null,
    templateId: null,
    publishedRevisionId: LIVE_REV,
    currentRevisionId: LIVE_REV,
    lastSubmission: null,
    history: [],
    allowedActions: ['edit', 'restore', 'create_preview'],
    ...overrides,
  };
}

const REVISIONS: RevisionSummary[] = [
  {
    id: LIVE_REV,
    revisionNumber: 3,
    title: 'Bluecamp 2026',
    authorId: OTHER,
    authorName: 'Anggota CMS',
    changeNote: 'rilis kedua',
    createdAt: '2026-12-05T08:00:00.000Z',
    isPublished: true,
  },
  {
    id: OLD_REV,
    revisionNumber: 1,
    title: 'Bluecamp 2026 lama',
    authorId: ME,
    authorName: 'Local Editor',
    changeNote: null,
    createdAt: '2026-12-01T08:00:00.000Z',
    isPublished: false,
  },
];

type Reply = { status: number; body: unknown } | 'pending';
type FetchMock = jest.Mock<Promise<unknown>, [string, RequestInit?]>;

const originalFetch = global.fetch;

/** Routes by `METHOD path`; jsdom provides neither `fetch` nor `Response`. */
function mockFetch(routes: Record<string, Reply>): FetchMock {
  const fn: FetchMock = jest.fn((url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    const reply = routes[key];
    if (!reply) return Promise.reject(new Error(`unexpected fetch: ${key}`));
    if (reply === 'pending') return new Promise<unknown>(() => undefined);
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: () => Promise.resolve(reply.body),
    });
  });
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

const LIST = `GET /api/cms/pages/${PAGE_ID}/revisions`;
const RESTORE_OLD = `POST /api/cms/pages/${PAGE_ID}/revisions/${OLD_REV}/restore`;
const listOk: Reply = { status: 200, body: { items: REVISIONS } };

const cmsErrorBody = (code: string, message: string) => ({
  error: { code, message },
});

function renderPanel(page = makePage()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
  const onPageChange = jest.fn();

  render(
    <QueryClientProvider client={queryClient}>
      <RevisionsPanel
        page={page}
        currentUserId={ME}
        onPageChange={onPageChange}
      />
    </QueryClientProvider>,
  );

  return { invalidate, onPageChange };
}

async function openRestore(revisionNumber: number) {
  fireEvent.click(
    await screen.findByRole('button', {
      name: `Pulihkan revisi #${revisionNumber}`,
    }),
  );
  return screen.getByRole('dialog');
}

const toastSuccess = toast.success as jest.Mock;
const toastError = toast.error as jest.Mock;

afterEach(() => {
  jest.clearAllMocks();
  global.fetch = originalFetch;
});

describe('RevisionsPanel list', () => {
  it('lists revisions newest first and marks the live one', async () => {
    mockFetch({ [LIST]: listOk });
    renderPanel();

    const list = await screen.findByRole('list', { name: 'Daftar revisi' });
    const items = within(list).getAllByRole('listitem');

    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Revisi #3');
    expect(within(items[0]).getByText('Live')).toBeInTheDocument();
    expect(items[0]).toHaveTextContent('Anggota CMS');
    expect(items[0]).toHaveTextContent('rilis kedua');
    expect(items[1]).toHaveTextContent('Revisi #1');
    expect(within(items[1]).queryByText('Live')).not.toBeInTheDocument();
    // The current user's own revision is shown as "Kamu".
    expect(items[1]).toHaveTextContent('Kamu');
  });

  it('shows an empty state when there are no revisions', async () => {
    mockFetch({ [LIST]: { status: 200, body: { items: [] } } });
    renderPanel();

    expect(await screen.findByText('Belum ada revisi')).toBeInTheDocument();
  });

  it('shows an error with a retry when the list fails', async () => {
    mockFetch({
      [LIST]: { status: 500, body: cmsErrorBody('internal', 'Gagal.') },
    });
    renderPanel();

    expect(
      await screen.findByText('Daftar revisi gagal dimuat.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Coba lagi/ })).toBeVisible();
  });

  it('hides restore when the server does not allow it', async () => {
    mockFetch({ [LIST]: listOk });
    renderPanel(makePage({ status: 'in_review', allowedActions: [] }));

    await screen.findByRole('list', { name: 'Daftar revisi' });
    expect(
      screen.queryByRole('button', { name: /Pulihkan/ }),
    ).not.toBeInTheDocument();
  });
});

describe('RevisionsPanel restore', () => {
  it('asks for confirmation before sending anything', async () => {
    const fetchMock = mockFetch({ [LIST]: listOk });
    renderPanel();

    const dialog = await openRestore(1);

    expect(dialog).toHaveTextContent('Pulihkan revisi #1?');
    expect(dialog).toHaveTextContent('Halaman publik tidak berubah');
    expect(dialog).toHaveTextContent('status halaman menjadi Draft');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Batal' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toHaveLength(0);
  });

  it('restores with expectedUpdatedAt and reports the new page', async () => {
    const restored = makePage({ status: 'draft' });
    const fetchMock = mockFetch({
      [LIST]: listOk,
      [RESTORE_OLD]: { status: 200, body: { page: restored } },
    });
    const { invalidate, onPageChange } = renderPanel();

    const dialog = await openRestore(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pulihkan' }));

    await waitFor(() => expect(onPageChange).toHaveBeenCalledWith(restored));
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === 'POST',
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      expectedUpdatedAt: UPDATED_AT,
    });
    expect(toastSuccess).toHaveBeenCalledWith(
      'Revisi #1 dipulihkan',
      expect.anything(),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: cmsKeys.pages() });
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
  });

  it('keeps the dialog open and disabled while the request is pending', async () => {
    mockFetch({ [LIST]: listOk, [RESTORE_OLD]: 'pending' });
    renderPanel();

    const dialog = await openRestore(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pulihkan' }));

    expect(
      await within(dialog).findByRole('button', { name: 'Memulihkan…' }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', { name: 'Batal' }),
    ).toBeDisabled();
    expect(
      // The modal hides the rest of the page from the accessibility tree.
      screen.getByRole('button', { name: 'Pulihkan revisi #3', hidden: true }),
    ).toBeDisabled();
  });

  it('offers a reload after a stale write', async () => {
    mockFetch({
      [LIST]: listOk,
      [RESTORE_OLD]: {
        status: 409,
        body: cmsErrorBody('stale_write', 'Halaman sudah diubah.'),
      },
    });
    renderPanel();

    const dialog = await openRestore(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pulihkan' }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Halaman sudah berubah',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Muat ulang' }),
        }),
      ),
    );
  });

  it('re-fetches at once after an invalid transition', async () => {
    mockFetch({
      [LIST]: listOk,
      [RESTORE_OLD]: {
        status: 409,
        body: cmsErrorBody(
          'invalid_transition',
          'Aksi ini tidak tersedia pada status halaman saat ini.',
        ),
      },
    });
    const { invalidate } = renderPanel();

    const dialog = await openRestore(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pulihkan' }));

    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: cmsKeys.pages() }),
    );
    expect(toastError).toHaveBeenCalledWith(
      'Aksi ini tidak tersedia pada status halaman saat ini.',
      expect.anything(),
    );
  });
});
