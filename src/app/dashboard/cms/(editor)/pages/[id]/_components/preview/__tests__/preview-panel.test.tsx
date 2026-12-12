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

import type { PageDetail, PreviewGrantDto } from '@/lib/cms/dto';
import { cmsKeys } from '@/lib/query-keys';

import { PreviewPanel } from '..';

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
const REV_ID = '6a0b3c63-0d7f-4d42-8e58-2b3c4d5e6f03';
const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const MY_GRANT = '7b1c4d74-1e8f-4e53-9f69-3c4d5e6f7a01';
const OTHER_GRANT = '7b1c4d74-1e8f-4e53-9f69-3c4d5e6f7a02';
const OLD_GRANT = '7b1c4d74-1e8f-4e53-9f69-3c4d5e6f7a03';
const REVOKED_GRANT = '7b1c4d74-1e8f-4e53-9f69-3c4d5e6f7a04';
const NEW_GRANT = '7b1c4d74-1e8f-4e53-9f69-3c4d5e6f7a05';

function makePage(overrides: Partial<PageDetail> = {}): PageDetail {
  return {
    id: PAGE_ID,
    title: 'Bluecamp 2026',
    slug: 'bluecamp',
    pageType: 'event',
    status: 'draft',
    departmentId: '7870e406-aaef-430e-8df8-1c7f8d2b3682',
    prokerId: 'faf07ffb-76be-4a4f-b897-4e970dc99e00',
    editionYear: 2026,
    isLive: false,
    publishedAt: null,
    updatedAt: '2026-12-06T07:30:00.000Z',
    path: '/research-and-technology/bluecamp/2026',
    blocks: [],
    invalidBlocks: [],
    excerpt: null,
    featuredImageId: null,
    seoTitle: null,
    seoDescription: null,
    templateId: null,
    publishedRevisionId: null,
    currentRevisionId: REV_ID,
    lastSubmission: null,
    history: [],
    allowedActions: ['edit', 'submit', 'create_preview'],
    ...overrides,
  };
}

// Relative to the real clock, so the test needs no fake timers.
const FUTURE = '2099-01-01T00:00:00.000Z';
const PAST = '2020-01-01T00:00:00.000Z';

function grant(overrides: Partial<PreviewGrantDto>): PreviewGrantDto {
  return {
    id: MY_GRANT,
    pageId: PAGE_ID,
    revisionId: REV_ID,
    createdById: ME,
    createdAt: '2026-12-06T08:00:00.000Z',
    expiresAt: FUTURE,
    revokedAt: null,
    ...overrides,
  };
}

const GRANTS = [
  grant({ id: MY_GRANT }),
  grant({ id: OTHER_GRANT, createdById: OTHER }),
  grant({ id: OLD_GRANT, expiresAt: PAST }),
  grant({ id: REVOKED_GRANT, revokedAt: '2026-12-06T09:00:00.000Z' }),
];

type Reply = { status: number; body?: unknown } | 'pending';
type FetchMock = jest.Mock<Promise<unknown>, [string, RequestInit?]>;

const originalFetch = global.fetch;
const originalClipboard = navigator.clipboard;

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

function mockClipboard(writeText: jest.Mock) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
}

const LIST = `GET /api/cms/pages/${PAGE_ID}/preview-grants`;
const CREATE = `POST /api/cms/pages/${PAGE_ID}/preview-grants`;
const revokeKey = (id: string) => `DELETE /api/cms/preview-grants/${id}`;
const listOk: Reply = { status: 200, body: { items: GRANTS } };
const created: Reply = {
  status: 201,
  body: {
    grant: grant({ id: NEW_GRANT, createdAt: '2026-12-07T08:00:00.000Z' }),
    url: '/preview/secret-token',
  },
};

function renderPanel(
  page = makePage(),
  props: { canRevokeOthers?: boolean } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries');

  render(
    <QueryClientProvider client={queryClient}>
      <PreviewPanel page={page} currentUserId={ME} {...props} />
    </QueryClientProvider>,
  );

  return { invalidate };
}

async function grantItems() {
  const list = await screen.findByRole('list', { name: 'Daftar link preview' });
  return within(list).getAllByRole('listitem');
}

const toastSuccess = toast.success as jest.Mock;
const toastError = toast.error as jest.Mock;

afterEach(() => {
  jest.clearAllMocks();
  global.fetch = originalFetch;
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: originalClipboard,
  });
});

describe('PreviewPanel list', () => {
  it('shows each grant with its state', async () => {
    mockFetch({ [LIST]: listOk });
    renderPanel();

    const items = await grantItems();
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent('Aktif');
    expect(items[0]).toHaveTextContent('Kamu');
    expect(items[1]).toHaveTextContent('Anggota CMS');
    expect(items[2]).toHaveTextContent('Kedaluwarsa');
    expect(items[3]).toHaveTextContent('Dicabut');
  });

  it('offers revoke only on the user’s own active links by default', async () => {
    mockFetch({ [LIST]: listOk });
    renderPanel();

    const items = await grantItems();
    expect(
      within(items[0]).getByRole('button', { name: /Cabut/ }),
    ).toBeVisible();
    for (const item of items.slice(1)) {
      expect(
        within(item).queryByRole('button', { name: /Cabut/ }),
      ).not.toBeInTheDocument();
    }
  });

  it('offers revoke on every active link when canRevokeOthers is set', async () => {
    mockFetch({ [LIST]: listOk });
    renderPanel(makePage(), { canRevokeOthers: true });

    const items = await grantItems();
    expect(
      within(items[0]).getByRole('button', { name: /Cabut/ }),
    ).toBeVisible();
    expect(
      within(items[1]).getByRole('button', { name: /Cabut/ }),
    ).toBeVisible();
    // Expired and revoked links are dead already.
    expect(
      within(items[2]).queryByRole('button', { name: /Cabut/ }),
    ).not.toBeInTheDocument();
    expect(
      within(items[3]).queryByRole('button', { name: /Cabut/ }),
    ).not.toBeInTheDocument();
  });

  it('shows an empty state when there are no links', async () => {
    mockFetch({ [LIST]: { status: 200, body: { items: [] } } });
    renderPanel();

    expect(
      await screen.findByText('Belum ada link preview'),
    ).toBeInTheDocument();
  });
});

describe('PreviewPanel create', () => {
  it('warns that the link is a bearer link before one is created', async () => {
    mockFetch({ [LIST]: listOk });
    renderPanel();

    await grantItems();
    expect(screen.getByRole('note')).toHaveTextContent('Ini bearer link');
  });

  it('hides create when the server does not allow previews', async () => {
    mockFetch({ [LIST]: listOk });
    renderPanel(makePage({ status: 'archived', allowedActions: ['restore'] }));

    await grantItems();
    expect(
      screen.queryByRole('button', { name: 'Buat link preview' }),
    ).not.toBeInTheDocument();
  });

  it('shows the full URL once, with the warning, and copies it', async () => {
    const fetchMock = mockFetch({ [LIST]: listOk, [CREATE]: created });
    const writeText = jest.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    const { invalidate } = renderPanel();

    await grantItems();
    fireEvent.click(screen.getByRole('button', { name: 'Buat link preview' }));

    const dialog = await screen.findByRole('dialog');
    const url = `${window.location.origin}/preview/secret-token`;
    expect(within(dialog).getByLabelText('URL preview')).toHaveValue(url);
    expect(dialog).toHaveTextContent('hanya ditampilkan sekali');
    expect(within(dialog).getByRole('note')).toHaveTextContent(
      'Ini bearer link',
    );

    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === 'POST',
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ ttlHours: 72 });
    // Minting may snapshot a revision: detail, revisions and grants refresh.
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: cmsKeys.pageDetail(PAGE_ID),
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Salin' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
    expect(
      await within(dialog).findByRole('button', { name: 'Tersalin' }),
    ).toBeVisible();
    expect(toastSuccess).toHaveBeenCalledWith('URL preview disalin');

    // Once dismissed, the token is gone from the page.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Selesai' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(document.body).not.toHaveTextContent('secret-token');
    expect(screen.queryByDisplayValue(url)).not.toBeInTheDocument();
  });

  it('selects the URL for a manual copy when the clipboard fails', async () => {
    mockFetch({ [LIST]: listOk, [CREATE]: created });
    mockClipboard(jest.fn().mockRejectedValue(new Error('denied')));
    renderPanel();

    await grantItems();
    fireEvent.click(screen.getByRole('button', { name: 'Buat link preview' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salin' }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Gagal menyalin otomatis',
        expect.anything(),
      ),
    );
    expect(within(dialog).getByRole('button', { name: 'Salin' })).toBeVisible();
  });

  it('explains a rate limit', async () => {
    mockFetch({
      [LIST]: listOk,
      [CREATE]: {
        status: 429,
        body: { error: { code: 'rate_limited', message: 'Terlalu sering.' } },
      },
    });
    renderPanel();

    await grantItems();
    fireEvent.click(screen.getByRole('button', { name: 'Buat link preview' }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Terlalu banyak link dibuat',
        expect.anything(),
      ),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('PreviewPanel revoke', () => {
  it('asks for confirmation, then revokes and refreshes the list', async () => {
    const fetchMock = mockFetch({
      [LIST]: listOk,
      [revokeKey(MY_GRANT)]: { status: 204 },
    });
    const { invalidate } = renderPanel();

    const items = await grantItems();
    fireEvent.click(within(items[0]).getByRole('button', { name: /Cabut/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Cabut link preview?');
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE'),
    ).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cabut link' }));

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith('Link preview dicabut'),
    );
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: cmsKeys.previewGrants(PAGE_ID),
    });
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
  });

  it('shows the server’s reason when revoke is refused', async () => {
    mockFetch({
      [LIST]: listOk,
      [revokeKey(MY_GRANT)]: {
        status: 403,
        body: {
          error: {
            code: 'forbidden',
            message:
              'Hanya pembuat tautan atau publisher departemen yang dapat mencabutnya.',
          },
        },
      },
    });
    renderPanel();

    const items = await grantItems();
    fireEvent.click(within(items[0]).getByRole('button', { name: /Cabut/ }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Cabut link',
      }),
    );

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Akses ditolak', {
        description:
          'Hanya pembuat tautan atau publisher departemen yang dapat mencabutnya.',
      }),
    );
  });
});
