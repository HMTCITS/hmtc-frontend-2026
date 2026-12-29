/**
 * @jest-environment-options {"customExportConditions": []}
 */

import '@testing-library/jest-dom';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import type { PageDetail } from '@/lib/cms/dto';
import { cmsError } from '@/lib/cms/errors';
import { CmsClientError, cmsFetch } from '@/lib/cms-client';
import {
  type Block,
  createBlock,
  parseBlocksForRead,
} from '@/lib/directus/blocks';

import { PageEditor, type PageEditorProps } from './page-editor';

let mockPageDetail: PageDetail;
/** Rows of the panels' lists, by endpoint. */
let mockItems: Record<string, unknown[]>;
let mockGetPage: () => Promise<{ page: PageDetail }>;

jest.mock('../../../../../../lib/cms-client', () => {
  const actual = jest.requireActual('../../../../../../lib/cms-client');

  return {
    ...actual,
    cmsFetch: jest.fn(),
    // The real query key, so cache writes and invalidation are tested too.
    cmsQuery: (...args: unknown[]) => ({
      ...actual.cmsQuery(...args),
      queryFn: () =>
        args[0] === 'getPage'
          ? mockGetPage()
          : Promise.resolve({ items: mockItems[String(args[0])] ?? [] }),
    }),
  };
});

jest.mock(
  'lucide-react',
  () =>
    new Proxy(
      {},
      {
        get: (_, exportName) =>
          exportName === '__esModule' ? false : () => null,
      },
    ),
);

const mockedCmsFetch = jest.mocked(cmsFetch);
const PAGE_ID = '5f0a2f52-9c6e-4c31-9d47-1a2b3c4d5e01';
const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const UPDATED_AT = '2026-11-10T07:20:00.000Z';

function pageDetail(overrides: Partial<PageDetail> = {}): PageDetail {
  return {
    id: PAGE_ID,
    title: 'Bluecamp 2026',
    slug: 'bluecamp',
    pageType: 'event',
    status: 'draft',
    departmentId: '9e0fa530-9731-47ac-9774-98a87fd9c2d4',
    prokerId: 'faf07ffb-76be-4a4f-b897-4e970dc99e00',
    editionYear: 2026,
    isLive: false,
    publishedAt: null,
    updatedAt: UPDATED_AT,
    path: '/research-and-technology/bluecamp/2026',
    blocks: [createBlock('hero'), createBlock('richText')],
    invalidBlocks: [],
    excerpt: null,
    featuredImageId: null,
    seoTitle: null,
    seoDescription: null,
    templateId: null,
    publishedRevisionId: null,
    currentRevisionId: null,
    lastSubmission: null,
    history: [],
    allowedActions: ['edit', 'create_preview'],
    ...overrides,
  };
}

function renderEditor(props: Partial<PageEditorProps> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  return render(
    <PageEditor
      id={PAGE_ID}
      currentUserId={ME}
      isAdmin={false}
      memberships={[]}
      {...props}
    />,
    { wrapper },
  );
}

beforeEach(() => {
  mockPageDetail = pageDetail();
  mockItems = {};
  mockGetPage = () => Promise.resolve({ page: mockPageDetail });
  mockedCmsFetch.mockReset();
});

describe('PageEditor', () => {
  it('loads PageDetail and renders its editable block forms', async () => {
    renderEditor();

    expect(
      await screen.findByRole('heading', { name: 'Bluecamp 2026' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Judul')).toBeInTheDocument();
    expect(screen.getByLabelText('Paragraf 1')).toBeInTheDocument();
  });

  it('reorders blocks using the accessible move controls', async () => {
    renderEditor();
    await screen.findByLabelText('Judul');

    fireEvent.click(
      screen.getByRole('button', { name: 'Pindahkan Hero ke bawah' }),
    );

    expect(
      screen.getByRole('heading', { name: '1. Rich Text' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '2. Hero' }),
    ).toBeInTheDocument();
  });

  it('saves edited blocks with the last seen expectedUpdatedAt', async () => {
    const initialBlocks = mockPageDetail.blocks as Block[];
    mockedCmsFetch.mockResolvedValue({
      page: pageDetail({
        updatedAt: '2026-11-10T08:00:00.000Z',
        blocks: [
          {
            ...initialBlocks[0],
            props: { ...initialBlocks[0].props, title: 'Bluecamp Updated' },
          },
          initialBlocks[1],
        ],
      }),
    } as never);

    renderEditor();
    const heroField = await screen.findByLabelText('Judul');
    fireEvent.change(heroField, { target: { value: 'Bluecamp Updated' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));

    await waitFor(() =>
      expect(mockedCmsFetch).toHaveBeenCalledWith(
        'savePage',
        expect.objectContaining({
          params: { id: PAGE_ID },
          body: expect.objectContaining({
            expectedUpdatedAt: UPDATED_AT,
            blocks: expect.arrayContaining([
              expect.objectContaining({
                type: 'hero',
                props: expect.objectContaining({ title: 'Bluecamp Updated' }),
              }),
            ]),
          }),
        }),
      ),
    );
  });

  it('keeps local edits and offers reload after a stale_write conflict', async () => {
    mockedCmsFetch.mockRejectedValueOnce(
      new CmsClientError(cmsError('stale_write', 'Halaman sudah diubah.'), 409),
    );

    renderEditor();
    const heroField = await screen.findByLabelText('Judul');
    fireEvent.change(heroField, { target: { value: 'Edit lokal' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /diubah orang lain/i,
    );
    expect(screen.getByLabelText('Judul')).toHaveValue('Edit lokal');
    expect(
      screen.getByRole('button', { name: 'Muat ulang' }),
    ).toBeInTheDocument();
  });

  it('shows invalid server blocks with their block index and reason', async () => {
    mockPageDetail = pageDetail({
      blocks: [createBlock('hero')],
      invalidBlocks: [
        { index: 2, type: 'gallery', reason: 'alt text wajib diisi' },
      ],
    });

    renderEditor();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Block 3 · gallery',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('alt text wajib diisi');
    expect(
      screen.getByRole('button', { name: 'Simpan perubahan' }),
    ).toBeDisabled();
  });

  it('is read-only when the page is in_review', async () => {
    mockPageDetail = pageDetail({ status: 'in_review', allowedActions: [] });

    renderEditor();

    expect(
      await screen.findByText(/sedang dalam review dan hanya dapat dibaca/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Judul')).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Pindahkan Hero ke bawah' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Simpan perubahan' }),
    ).toBeDisabled();
  });

  it('keeps the saved content while the page is being re-fetched', async () => {
    const [hero, richText] = mockPageDetail.blocks as Block[];
    mockedCmsFetch.mockResolvedValue({
      page: pageDetail({
        updatedAt: '2026-11-10T08:00:00.000Z',
        blocks: [
          { ...hero, props: { ...hero.props, title: 'Judul baru' } },
          richText,
        ],
      }),
    } as never);
    renderEditor();

    const heroField = await screen.findByLabelText('Judul');
    // The re-fetch after the save never answers, as on a slow connection.
    mockGetPage = () => new Promise(() => undefined);
    fireEvent.change(heroField, { target: { value: 'Judul baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));
    await screen.findByText('Perubahan berhasil disimpan.');
    expect(screen.getByLabelText('Judul')).toHaveValue('Judul baru');

    // The next save is based on the saved version, not on the first load.
    fireEvent.change(screen.getByLabelText('Judul'), {
      target: { value: 'Judul ketiga' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));
    await waitFor(() => expect(mockedCmsFetch).toHaveBeenCalledTimes(2));
    expect(mockedCmsFetch.mock.calls[1][1]).toMatchObject({
      body: { expectedUpdatedAt: '2026-11-10T08:00:00.000Z' },
    });
  });

  it('re-fetches the page after a save', async () => {
    mockedCmsFetch.mockResolvedValue({ page: pageDetail() } as never);
    const getPage = jest.fn(() => Promise.resolve({ page: mockPageDetail }));
    mockGetPage = getPage;
    renderEditor();

    fireEvent.change(await screen.findByLabelText('Judul'), {
      target: { value: 'Judul baru' },
    });
    expect(getPage).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));

    await waitFor(() => expect(getPage).toHaveBeenCalledTimes(2));
  });

  it('keeps the editor open when the re-fetch after a save fails', async () => {
    mockedCmsFetch.mockResolvedValue({ page: pageDetail() } as never);
    renderEditor();
    const heroField = await screen.findByLabelText('Judul');
    const failing = jest.fn(() => Promise.reject(new Error('offline')));
    mockGetPage = failing;

    fireEvent.change(heroField, { target: { value: 'Judul baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));

    await waitFor(() => expect(failing).toHaveBeenCalled());
    await screen.findByText('Perubahan berhasil disimpan.');
    expect(screen.getByLabelText('Judul')).toBeInTheDocument();
  });

  it('lets an editor repair a page without a hero', async () => {
    const { blocks, invalid } = parseBlocksForRead([createBlock('richText')]);
    mockPageDetail = pageDetail({ blocks, invalidBlocks: invalid });
    renderEditor();
    expect(
      await screen.findByText('Halaman belum lengkap'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tambah Hero' }));

    expect(screen.queryByText('Halaman belum lengkap')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Simpan perubahan' }),
    ).toBeEnabled();
  });

  it.each([
    ['archived', /sudah diarsipkan/i],
    ['draft', /tidak punya akses edit/i],
  ] as const)(
    'is read-only when the server does not allow edit (%s)',
    async (status, message) => {
      mockPageDetail = pageDetail({ status, allowedActions: ['restore'] });
      renderEditor();

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByLabelText('Judul')).toBeDisabled();
      expect(screen.getByLabelText('Judul halaman')).toBeDisabled();
      expect(
        screen.getByRole('button', { name: 'Tambah Call to Action' }),
      ).toBeDisabled();
    },
  );

  it('locks the block controls while a save is running', async () => {
    mockedCmsFetch.mockReturnValue(new Promise(() => undefined) as never);
    renderEditor();
    fireEvent.change(await screen.findByLabelText('Judul'), {
      target: { value: 'Judul baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));

    await screen.findByRole('button', { name: 'Menyimpan…' });
    expect(
      screen.getByRole('button', { name: 'Tambah Rich Text' }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Hapus Hero' })).toBeDisabled();
  });

  it('saves an edited page title and requires one', async () => {
    mockedCmsFetch.mockResolvedValue({ page: pageDetail() } as never);
    renderEditor();
    const titleField = await screen.findByLabelText('Judul halaman');

    fireEvent.change(titleField, { target: { value: ' ' } });
    expect(
      screen.getByRole('button', { name: 'Simpan perubahan' }),
    ).toBeDisabled();

    fireEvent.change(titleField, { target: { value: 'Bluecamp Baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));
    await waitFor(() =>
      expect(mockedCmsFetch).toHaveBeenCalledWith(
        'savePage',
        expect.objectContaining({
          body: expect.objectContaining({ title: 'Bluecamp Baru' }),
        }),
      ),
    );
  });

  it('blocks submitting and previewing until edits are saved', async () => {
    mockPageDetail = pageDetail({
      allowedActions: ['edit', 'submit', 'create_preview'],
    });
    mockedCmsFetch.mockResolvedValue({ page: mockPageDetail } as never);
    renderEditor();
    const heroField = await screen.findByLabelText('Judul');
    const submit = () => screen.getByRole('button', { name: 'Ajukan review' });
    const preview = () =>
      screen.getByRole('button', { name: 'Buat link preview' });
    expect(submit()).toBeEnabled();
    expect(preview()).toBeEnabled();

    fireEvent.change(heroField, { target: { value: 'Belum disimpan' } });
    expect(submit()).toBeDisabled();
    expect(submit()).toHaveAccessibleDescription(/simpan perubahan/i);
    expect(preview()).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));
    await screen.findByText('Perubahan berhasil disimpan.');
    expect(submit()).toBeEnabled();
    expect(preview()).toBeEnabled();
  });

  it('locks the form once the page is submitted for review', async () => {
    mockPageDetail = pageDetail({ allowedActions: ['edit', 'submit'] });
    const submitted = pageDetail({
      status: 'in_review',
      allowedActions: [],
      lastSubmission: { actorId: ME, at: UPDATED_AT },
    });
    mockedCmsFetch.mockImplementation((() => {
      mockPageDetail = submitted;
      return Promise.resolve({ page: submitted });
    }) as never);
    renderEditor();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Ajukan review' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Ajukan' }));

    expect(
      await screen.findByText(/sedang dalam review dan hanya dapat dibaca/i),
    ).toBeInTheDocument();
    expect(mockedCmsFetch).toHaveBeenCalledWith(
      'submitPage',
      expect.objectContaining({
        body: expect.objectContaining({ expectedUpdatedAt: UPDATED_AT }),
      }),
    );
    expect(screen.getByLabelText('Judul')).toBeDisabled();
  });

  it('shows the restored content in place of unsaved edits', async () => {
    mockPageDetail = pageDetail({ allowedActions: ['edit', 'restore'] });
    mockItems.listRevisions = [
      {
        id: OTHER,
        revisionNumber: 1,
        title: 'Bluecamp lama',
        authorId: ME,
        authorName: 'Saya',
        changeNote: null,
        createdAt: UPDATED_AT,
        isPublished: false,
      },
    ];
    const [hero, richText] = mockPageDetail.blocks as Block[];
    const restored = pageDetail({
      title: 'Bluecamp lama',
      updatedAt: '2026-11-10T09:00:00.000Z',
      allowedActions: ['edit', 'restore'],
      blocks: [
        { ...hero, props: { ...hero.props, title: 'Isi revisi' } },
        richText,
      ],
    });
    mockedCmsFetch.mockImplementation((() => {
      mockPageDetail = restored;
      return Promise.resolve({ page: restored });
    }) as never);
    renderEditor();
    fireEvent.change(await screen.findByLabelText('Judul'), {
      target: { value: 'Belum disimpan' },
    });

    fireEvent.click(
      await screen.findByRole('button', { name: 'Pulihkan revisi #1' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Pulihkan' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Judul')).toHaveValue('Isi revisi'),
    );
    expect(screen.getByLabelText('Judul halaman')).toHaveValue('Bluecamp lama');
    expect(
      screen.queryByText('Ada perubahan yang belum disimpan.'),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['a publisher of the department', 'publisher', true],
    ['an editor of the department', 'editor', false],
  ] as const)(
    'offers revoke on links of others to %s: %#',
    async (_who, role, offered) => {
      mockItems.listPreviewGrants = [
        {
          id: OTHER,
          pageId: PAGE_ID,
          revisionId: OTHER,
          createdById: OTHER,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          revokedAt: null,
        },
      ];
      renderEditor({
        memberships: [
          { departmentId: mockPageDetail.departmentId, role },
        ] as PageEditorProps['memberships'],
      });

      expect(await screen.findByText('Aktif')).toBeInTheDocument();
      expect(screen.queryAllByRole('button', { name: /^Cabut/ })).toHaveLength(
        offered ? 1 : 0,
      );
    },
  );
});
