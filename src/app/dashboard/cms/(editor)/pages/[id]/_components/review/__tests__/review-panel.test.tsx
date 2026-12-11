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

import type { PageDetail } from '@/lib/cms/dto';
import { cmsKeys } from '@/lib/query-keys';

import { ReviewPanel } from '..';

/** lucide-react ships ESM only; Jest does not transform node_modules here. */
jest.mock('lucide-react', () => ({
  ArrowRight: () => null,
  RefreshCw: () => null,
  ShieldAlert: () => null,
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

const PAGE_ID = '5f0a2f52-9c6e-4c31-9d47-1a2b3c4d5e01';
const SUBMITTER = '11111111-1111-4111-8111-111111111111';
const REVIEWER = '22222222-2222-4222-8222-222222222222';
const UPDATED_AT = '2026-12-06T07:30:00.000Z';
const LATER = '2026-12-06T08:00:00.000Z';

/** `fixtures.ts` has summaries only; this is a full `PageDetail` in review. */
function makePage(overrides: Partial<PageDetail> = {}): PageDetail {
  return {
    id: PAGE_ID,
    title: 'Bluecamp 2026',
    slug: 'bluecamp',
    pageType: 'event',
    status: 'in_review',
    departmentId: '7870e406-aaef-430e-8df8-1c7f8d2b3682',
    prokerId: 'faf07ffb-76be-4a4f-b897-4e970dc99e00',
    editionYear: 2026,
    isLive: false,
    publishedAt: null,
    updatedAt: UPDATED_AT,
    path: '/research-and-technology/bluecamp/2026',
    blocks: [],
    invalidBlocks: [],
    excerpt: null,
    featuredImageId: null,
    seoTitle: null,
    seoDescription: null,
    templateId: null,
    publishedRevisionId: null,
    currentRevisionId: null,
    lastSubmission: { actorId: SUBMITTER, at: UPDATED_AT },
    history: [
      {
        id: 1,
        action: 'submitted',
        fromStatus: 'draft',
        toStatus: 'in_review',
        comment: null,
        actorId: SUBMITTER,
        actorName: 'Anggota CMS',
        createdAt: UPDATED_AT,
      },
    ],
    allowedActions: [],
    ...overrides,
  };
}

type FetchMock = jest.Mock<Promise<unknown>, [string, RequestInit?]>;

const originalFetch = global.fetch;

/** Minimal stand-in for `fetch`; jsdom provides neither it nor `Response`. */
function mockFetch(body: unknown, status = 200): FetchMock {
  const fn: FetchMock = jest.fn<Promise<unknown>, [string, RequestInit?]>(() =>
    Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
    }),
  );
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

function mockPendingFetch(): FetchMock {
  const fn: FetchMock = jest.fn<Promise<unknown>, [string, RequestInit?]>(
    () => new Promise<unknown>(() => undefined),
  );
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

function sentRequest(fn: FetchMock) {
  const [url, init] = fn.mock.calls[0];
  return { url, method: init?.method, body: JSON.parse(String(init?.body)) };
}

function renderPanel(page: PageDetail, currentUserId = REVIEWER) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
  const onPageChange = jest.fn();

  render(
    <QueryClientProvider client={queryClient}>
      <ReviewPanel
        page={page}
        currentUserId={currentUserId}
        onPageChange={onPageChange}
      />
    </QueryClientProvider>,
  );

  return { invalidate, onPageChange };
}

function openDialog(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }));
  return screen.getByRole('dialog');
}

const toastSuccess = toast.success as jest.Mock;
const toastError = toast.error as jest.Mock;

afterEach(() => {
  jest.clearAllMocks();
  global.fetch = originalFetch;
});

describe('ReviewPanel actions', () => {
  it('renders only the review actions present in allowedActions', () => {
    renderPanel(
      makePage({
        allowedActions: [
          'edit',
          'request_changes',
          'publish',
          'unpublish',
          'archive',
          'create_preview',
        ],
      }),
    );

    expect(
      screen.getAllByRole('button').map((button) => button.textContent),
    ).toEqual(['Minta perubahan', 'Publikasikan']);
  });

  it('offers submit on a draft the user may submit', () => {
    renderPanel(
      makePage({
        status: 'draft',
        lastSubmission: null,
        allowedActions: ['edit', 'submit', 'archive', 'create_preview'],
      }),
    );

    expect(
      screen.getAllByRole('button').map((button) => button.textContent),
    ).toEqual(['Ajukan review']);
  });

  it('never renders unpublish, archive, restore, edit or create_preview', () => {
    renderPanel(
      makePage({
        status: 'published',
        isLive: true,
        allowedActions: [
          'edit',
          'unpublish',
          'archive',
          'restore',
          'create_preview',
        ],
      }),
    );

    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(
      screen.getByText(
        'Tidak ada aksi review yang tersedia untukmu pada status ini.',
      ),
    ).toBeInTheDocument();
  });
});

describe('ReviewPanel request changes', () => {
  it('cannot be confirmed with an empty or whitespace-only comment', () => {
    const fetchMock = mockFetch({ page: makePage() });
    renderPanel(makePage({ allowedActions: ['request_changes'] }));

    const dialog = openDialog('Minta perubahan');
    const confirm = within(dialog).getByRole('button', {
      name: 'Minta perubahan',
    });
    const comment = within(dialog).getByLabelText('Komentar');

    expect(comment).toBeRequired();
    expect(comment).toHaveAttribute('maxlength', '1000');
    expect(confirm).toBeDisabled();

    fireEvent.change(comment, { target: { value: '  \n  ' } });
    expect(confirm).toBeDisabled();

    // Enter-to-submit must not get past the disabled button either.
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the trimmed comment and expectedUpdatedAt, then reports success', async () => {
    const returned = makePage({
      status: 'changes_requested',
      updatedAt: LATER,
      allowedActions: [],
    });
    const fetchMock = mockFetch({ page: returned });
    const { invalidate, onPageChange } = renderPanel(
      makePage({ allowedActions: ['request_changes', 'publish'] }),
    );

    const dialog = openDialog('Minta perubahan');
    const typed = '  Tanggal pendaftaran belum sesuai poster.  ';
    fireEvent.change(within(dialog).getByLabelText('Komentar'), {
      target: { value: typed },
    });
    expect(
      within(dialog).getByText(`${typed.length}/1000 karakter`),
    ).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Minta perubahan' }),
    );

    await waitFor(() => expect(onPageChange).toHaveBeenCalledWith(returned));
    expect(sentRequest(fetchMock)).toEqual({
      url: `/api/cms/pages/${PAGE_ID}/request-changes`,
      method: 'POST',
      body: {
        expectedUpdatedAt: UPDATED_AT,
        comment: 'Tanggal pendaftaran belum sesuai poster.',
      },
    });
    expect(toastSuccess).toHaveBeenCalledWith('Perubahan diminta');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: cmsKeys.pages() });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('ReviewPanel submit and publish', () => {
  it('leaves a blank optional comment out of the submit body', async () => {
    const fetchMock = mockFetch({ page: makePage() });
    renderPanel(
      makePage({
        status: 'draft',
        lastSubmission: null,
        allowedActions: ['submit'],
      }),
      SUBMITTER,
    );

    const dialog = openDialog('Ajukan review');
    const confirm = within(dialog).getByRole('button', { name: 'Ajukan' });
    expect(confirm).toBeEnabled();

    fireEvent.change(
      within(dialog).getByLabelText('Komentar untuk reviewer (opsional)'),
      { target: { value: '   ' } },
    );
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        'Halaman diajukan untuk review',
      ),
    );
    expect(sentRequest(fetchMock)).toEqual({
      url: `/api/cms/pages/${PAGE_ID}/submit`,
      method: 'POST',
      body: { expectedUpdatedAt: UPDATED_AT },
    });
  });

  it('publishes with the trimmed change note, capped at 500 characters', async () => {
    const fetchMock = mockFetch({
      page: makePage({ status: 'published', isLive: true }),
    });
    renderPanel(makePage({ allowedActions: ['request_changes', 'publish'] }));

    const dialog = openDialog('Publikasikan');
    const note = within(dialog).getByLabelText('Catatan perubahan (opsional)');
    expect(note).toHaveAttribute('maxlength', '500');

    fireEvent.change(note, { target: { value: ' Jadwal hari kedua. ' } });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Publikasikan' }),
    );

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith('Halaman dipublikasikan'),
    );
    expect(sentRequest(fetchMock)).toEqual({
      url: `/api/cms/pages/${PAGE_ID}/publish`,
      method: 'POST',
      body: { expectedUpdatedAt: UPDATED_AT, changeNote: 'Jadwal hari kedua.' },
    });
  });

  it('disables every action, and keeps the dialog open, while a request is pending', async () => {
    mockPendingFetch();
    renderPanel(makePage({ allowedActions: ['request_changes', 'publish'] }));

    const dialog = openDialog('Publikasikan');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Publikasikan' }),
    );

    expect(
      await within(dialog).findByRole('button', { name: 'Memproses…' }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', { name: 'Batal' }),
    ).toBeDisabled();
    // The panel sits behind the modal, so Radix hides it from the a11y tree.
    for (const name of ['Minta perubahan', 'Publikasikan']) {
      expect(screen.getByRole('button', { name, hidden: true })).toBeDisabled();
    }

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('ReviewPanel self-approval notice', () => {
  it('explains the missing publish button to the submitter', () => {
    renderPanel(makePage({ allowedActions: ['request_changes'] }), SUBMITTER);

    expect(
      screen.getByText('Tidak dapat menyetujui sendiri'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Pengajuan ini dibuat oleh akunmu. Minta reviewer lain.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publikasikan' })).toBeNull();
  });

  it('is not shown to another reviewer who may publish', () => {
    renderPanel(makePage({ allowedActions: ['request_changes', 'publish'] }));

    expect(screen.queryByText('Tidak dapat menyetujui sendiri')).toBeNull();
  });

  it('is not shown to another reviewer who may not publish', () => {
    renderPanel(makePage({ allowedActions: ['request_changes'] }));

    expect(screen.queryByText('Tidak dapat menyetujui sendiri')).toBeNull();
  });

  it('explains that an unrecorded submission cannot be published by anyone', () => {
    renderPanel(
      makePage({ lastSubmission: null, allowedActions: ['request_changes'] }),
    );

    expect(screen.getByText('Pengajuan tidak tercatat')).toBeInTheDocument();
    expect(screen.queryByText('Tidak dapat menyetujui sendiri')).toBeNull();
  });

  it('shows no notice outside review', () => {
    renderPanel(
      makePage({
        status: 'draft',
        lastSubmission: null,
        allowedActions: ['submit'],
      }),
      SUBMITTER,
    );

    expect(screen.queryByText('Pengajuan tidak tercatat')).toBeNull();
    expect(screen.queryByText('Tidak dapat menyetujui sendiri')).toBeNull();
  });
});

describe('ReviewPanel errors', () => {
  it('offers a reload after a stale write and keeps the typed comment', async () => {
    mockFetch(
      {
        error: {
          code: 'stale_write',
          message:
            'Halaman sudah diubah sejak terakhir kamu melihatnya. Muat ulang.',
        },
      },
      409,
    );
    const { invalidate } = renderPanel(
      makePage({ allowedActions: ['request_changes'] }),
    );

    const dialog = openDialog('Minta perubahan');
    fireEvent.change(within(dialog).getByLabelText('Komentar'), {
      target: { value: 'Perbaiki judul.' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Minta perubahan' }),
    );

    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    const [title, options] = toastError.mock.calls[0];
    expect(title).toBe('Halaman sudah berubah');
    expect(options.description).toMatch(/Muat ulang/);
    expect(options.action.label).toBe('Muat ulang');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(invalidate).not.toHaveBeenCalled();
    options.action.onClick();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: cmsKeys.pages() });

    const reopened = openDialog('Minta perubahan');
    expect(within(reopened).getByLabelText('Komentar')).toHaveValue(
      'Perbaiki judul.',
    );
  });

  it('keeps a validation error inside the dialog', async () => {
    mockFetch(
      {
        error: {
          code: 'validation_failed',
          message: 'Data tidak valid.',
          issues: [{ path: 'changeNote', message: 'Catatan terlalu panjang.' }],
        },
      },
      422,
    );
    renderPanel(makePage({ allowedActions: ['publish'] }));

    const dialog = openDialog('Publikasikan');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Publikasikan' }),
    );

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Data tidak valid.');
    expect(alert).toHaveTextContent('Catatan terlalu panjang.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(toastError).not.toHaveBeenCalled();
  });

  it('re-fetches the page after an invalid transition', async () => {
    mockFetch(
      {
        error: {
          code: 'invalid_transition',
          message: 'Aksi ini tidak tersedia pada status halaman saat ini.',
        },
      },
      409,
    );
    const { invalidate } = renderPanel(
      makePage({ allowedActions: ['publish'] }),
    );

    const dialog = openDialog('Publikasikan');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Publikasikan' }),
    );

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Aksi ini tidak tersedia pada status halaman saat ini.',
        expect.objectContaining({ description: expect.any(String) }),
      ),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: cmsKeys.pages() });
  });

  it('shows the permission copy for a self_approval refusal', async () => {
    mockFetch(
      {
        error: {
          code: 'self_approval',
          message: 'Pengajuan ini dibuat oleh akunmu. Minta reviewer lain.',
        },
      },
      403,
    );
    renderPanel(makePage({ allowedActions: ['publish'] }));

    const dialog = openDialog('Publikasikan');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Publikasikan' }),
    );

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Tidak dapat menyetujui sendiri',
        expect.objectContaining({
          description: 'Pengajuan ini dibuat oleh akunmu. Minta reviewer lain.',
        }),
      ),
    );
  });
});
