/**
 * @jest-environment-options {"customExportConditions": []}
 */

import '@testing-library/jest-dom';

import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import type { PageDetail } from '@/lib/cms/dto';
import { cmsError } from '@/lib/cms/errors';
import { CmsClientError, cmsFetch } from '@/lib/cms-client';
import { type Block,createBlock } from '@/lib/directus/blocks';

import { PageEditor } from './page-editor';

let mockPageDetail: PageDetail;

jest.mock('../../../../../lib/cms-client', () => {
  const actual = jest.requireActual('../../../../../lib/cms-client');

  return {
    ...actual,
    cmsFetch: jest.fn(),
    cmsQuery: jest.fn((name: string, scope: readonly unknown[], options: { params: { id: string } }) => ({
      queryKey: [name, ...scope, options.params],
      queryFn: () => Promise.resolve({ page: mockPageDetail }),
    })),
  };
});

jest.mock('lucide-react', () =>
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

function renderEditor() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  return render(<PageEditor id={PAGE_ID} />, { wrapper });
}

beforeEach(() => {
  mockPageDetail = pageDetail();
  mockedCmsFetch.mockReset();
});

describe('PageEditor', () => {
  it('loads PageDetail and renders its editable block forms', async () => {
    renderEditor();

    expect(await screen.findByRole('heading', { name: 'Bluecamp 2026' })).toBeInTheDocument();
    expect(screen.getByLabelText('Judul')).toBeInTheDocument();
    expect(screen.getByLabelText('Paragraf 1')).toBeInTheDocument();
  });

  it('reorders blocks using the accessible move controls', async () => {
    renderEditor();
    await screen.findByLabelText('Judul');

    fireEvent.click(screen.getByRole('button', { name: 'Pindahkan Hero ke bawah' }));

    expect(screen.getByRole('heading', { name: '1. Rich Text' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '2. Hero' })).toBeInTheDocument();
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

    await waitFor(() => expect(mockedCmsFetch).toHaveBeenCalledWith(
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
    ));
  });

  it('keeps local edits and offers reload after a stale_write conflict', async () => {
    mockedCmsFetch.mockRejectedValueOnce(
      new CmsClientError(cmsError('stale_write', 'Halaman sudah diubah.'), 409),
    );

    renderEditor();
    const heroField = await screen.findByLabelText('Judul');
    fireEvent.change(heroField, { target: { value: 'Edit lokal' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/diubah orang lain/i);
    expect(screen.getByLabelText('Judul')).toHaveValue('Edit lokal');
    expect(screen.getByRole('button', { name: 'Muat ulang' })).toBeInTheDocument();
  });

  it('shows invalid server blocks with their block index and reason', async () => {
    mockPageDetail = pageDetail({
      blocks: [createBlock('hero')],
      invalidBlocks: [
        { index: 2, type: 'gallery', reason: 'alt text wajib diisi' },
      ],
    });

    renderEditor();

    expect(await screen.findByRole('alert')).toHaveTextContent('Block 3 · gallery');
    expect(screen.getByRole('alert')).toHaveTextContent('alt text wajib diisi');
    expect(screen.getByRole('button', { name: 'Simpan perubahan' })).toBeDisabled();
  });

  it('is read-only when the page is in_review', async () => {
    mockPageDetail = pageDetail({ status: 'in_review' });

    renderEditor();

    expect(await screen.findByText(/sedang dalam review dan hanya dapat dibaca/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Judul')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pindahkan Hero ke bawah' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Simpan perubahan' })).toBeDisabled();
  });
});
