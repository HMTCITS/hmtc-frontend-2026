/**
 * `lucide-react` lists its ESM build under the `browser` export condition, which
 * the jsdom environment asks for by default and Jest cannot parse. Dropping the
 * condition makes Jest take the CommonJS build instead.
 *
 * @jest-environment-options {"customExportConditions": []}
 */

import '@testing-library/jest-dom';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { type ComponentType, type ReactNode, useState } from 'react';

import {
  BLOCK_LIMITS,
  type BlockOf,
  type BlockType,
  createBlock,
} from '@/lib/directus/blocks';

import { AgendaBlockForm } from '../agenda-block-form';
import type { BlockFormProps } from '../block-form-utils';
import { EventDetailsBlockForm } from '../event-details-block-form';
import { GalleryBlockForm } from '../gallery-block-form';
import { BLOCK_FORMS } from '../index';

/** Mounts a form the way the editor will: the parent owns the block. */
function renderForm<T extends BlockType>(
  Form: ComponentType<BlockFormProps<T>>,
  initial: BlockOf<T>,
  disabled = false,
) {
  const onChange = jest.fn<void, [BlockOf<T>]>();

  function Harness() {
    const [block, setBlock] = useState(initial);
    return (
      <Form
        value={block}
        disabled={disabled}
        onChange={(next) => {
          onChange(next);
          setBlock(next);
        }}
      />
    );
  }

  render(<Harness />, { wrapper: QueryWrapper });

  return {
    latest: () => onChange.mock.calls[onChange.mock.calls.length - 1][0],
  };
}

/**
 * The image fields upload through TanStack Query, so every form is mounted
 * inside a client, the way the editor mounts it.
 */
function QueryWrapper({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { mutations: { retry: false } },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** The answer of `POST /api/cms/assets` for an uploaded file with this id. */
function uploadResponse(id: string) {
  return {
    ok: true,
    status: 201,
    json: () =>
      Promise.resolve({
        asset: {
          id,
          title: 'foto',
          type: 'image/png',
          width: 1,
          height: 1,
          filesize: 4,
        },
      }),
  };
}

/** `POST /api/cms/assets` answering with the given ids in turn. */
function mockUploads(...ids: string[]) {
  let call = 0;
  const fn = jest.fn(() => {
    const id = ids[Math.min(call, ids.length - 1)];
    call += 1;
    return Promise.resolve(uploadResponse(id));
  });
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

/** One upload that stays in flight until the test calls `finish`. */
function mockPendingUpload(id: string) {
  let finish: () => void = () => undefined;
  const response = new Promise<ReturnType<typeof uploadResponse>>((resolve) => {
    finish = () => resolve(uploadResponse(id));
  });
  const fn = jest.fn(() => response);
  global.fetch = fn as unknown as typeof fetch;
  return { fetch: fn, finish: () => finish() };
}

/**
 * Runs every pending promise to its end. A test that expects nothing to change
 * has no message to wait for, so it waits for the work itself to finish.
 */
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
});

function pngFile(name = 'foto.png'): File {
  return new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, {
    type: 'image/png',
  });
}

function choose(label: string, files: File[]) {
  fireEvent.change(screen.getByLabelText(label), { target: { files } });
}

const ASSET_A = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
const ASSET_B = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2';
const ASSET_C = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3';

/** Focus, type, then leave: what a user does to one field. */
function fill(control: HTMLElement, text: string) {
  fireEvent.focus(control);
  fireEvent.change(control, { target: { value: text } });
  fireEvent.blur(control);
}

const field = (label: string) => screen.getByLabelText(label);
const fields = (label: string) => screen.getAllByLabelText(label);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('BLOCK_FORMS', () => {
  it('has a form for every block type', () => {
    expect(Object.keys(BLOCK_FORMS).sort()).toEqual(
      [
        'agenda',
        'cta',
        'divider',
        'eventDetails',
        'gallery',
        'hero',
        'richText',
      ].sort(),
    );
  });
});

describe('AgendaBlockForm', () => {
  const twoSessions = (): BlockOf<'agenda'> => ({
    ...createBlock('agenda'),
    props: {
      items: [
        { time: '08.00', title: 'Registrasi' },
        { time: '09.00', title: 'Sambutan' },
      ],
    },
  });

  it('starts from the blockDefaults values with nothing flagged', () => {
    renderForm(AgendaBlockForm, createBlock('agenda'));

    expect(field('Judul bagian')).toHaveValue('Susunan Acara');
    expect(field('Jam')).toHaveValue('08.00');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('adds a session with a valid prefilled default', () => {
    const { latest } = renderForm(AgendaBlockForm, createBlock('agenda'));

    fireEvent.click(button(/tambah sesi/i));

    expect(latest().props.items[1]).toEqual({
      time: '00.00',
      title: 'Sesi baru',
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('moves and removes sessions', () => {
    const { latest } = renderForm(AgendaBlockForm, twoSessions());

    fireEvent.click(button(/turunkan sesi 1/i));
    expect(latest().props.items.map((item) => item.title)).toEqual([
      'Sambutan',
      'Registrasi',
    ]);

    fireEvent.click(button(/hapus sesi 1/i));
    expect(latest().props.items.map((item) => item.title)).toEqual([
      'Registrasi',
    ]);
  });

  it('removes the description when it is emptied', () => {
    const { latest } = renderForm(AgendaBlockForm, createBlock('agenda'));

    fill(field('Deskripsi'), 'Di lobi gedung.');
    expect(latest().props.items[0]?.description).toBe('Di lobi gedung.');

    fill(field('Deskripsi'), '');
    expect(latest().props.items[0]).not.toHaveProperty('description');
  });

  it('holds a required error back while typing and shows the blocks.ts message on blur', () => {
    renderForm(AgendaBlockForm, createBlock('agenda'));
    const time = field('Jam');

    fireEvent.focus(time);
    fireEvent.change(time, { target: { value: '' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.blur(time);
    expect(time).toHaveAccessibleDescription('Jam wajib diisi');
  });

  it('stops adding at the session limit', () => {
    renderForm(AgendaBlockForm, {
      ...createBlock('agenda'),
      props: {
        items: Array.from({ length: BLOCK_LIMITS.agendaItems }, () => ({
          time: '08.00',
          title: 'Sesi',
        })),
      },
    });

    expect(button(/tambah sesi/i)).toBeDisabled();
  });

  it('locks every control when disabled', () => {
    renderForm(AgendaBlockForm, twoSessions(), true);

    [
      ...screen.getAllByRole('textbox'),
      ...screen.getAllByRole('button'),
    ].forEach((control) => expect(control).toBeDisabled());
  });
});

describe('EventDetailsBlockForm', () => {
  it('edits a row and picks an icon', () => {
    const { latest } = renderForm(
      EventDetailsBlockForm,
      createBlock('eventDetails'),
    );

    fill(field('Label'), 'Lokasi');
    fireEvent.click(screen.getByRole('radio', { name: 'Lokasi' }));

    expect(latest().props.items[0]).toEqual({
      label: 'Lokasi',
      value: '1 Januari 2026',
      icon: 'location',
    });
  });

  it('adds a row from blockDefaults', () => {
    const { latest } = renderForm(
      EventDetailsBlockForm,
      createBlock('eventDetails'),
    );

    fireEvent.click(button(/tambah baris/i));

    expect(latest().props.items).toHaveLength(2);
    expect(fields('Label')).toHaveLength(2);
  });

  it('leaves the icon unchosen when the row has none', () => {
    renderForm(EventDetailsBlockForm, {
      ...createBlock('eventDetails'),
      props: { items: [{ label: 'Tanggal', value: 'Besok' }] },
    });

    screen
      .getAllByRole('radio')
      .forEach((radio) => expect(radio).not.toBeChecked());
  });

  it('flags every field of a block that arrives invalid', () => {
    renderForm(EventDetailsBlockForm, {
      ...createBlock('eventDetails'),
      props: { items: [{ label: '', value: 'v'.repeat(161) }] },
    });

    expect(field('Label')).toHaveAccessibleDescription('Label wajib diisi');
    expect(field('Isi')).toHaveAccessibleDescription('Maksimal 160 karakter');
  });
});

describe('GalleryBlockForm', () => {
  it('adds one row per uploaded file and edits its alt text', async () => {
    mockUploads(ASSET_A, ASSET_B);
    const { latest } = renderForm(GalleryBlockForm, createBlock('gallery'));

    choose('Pilih file untuk tambah gambar', [
      pngFile('a.png'),
      pngFile('b.png'),
    ]);

    await waitFor(() =>
      expect(latest().props.images).toEqual([
        { asset: ASSET_A, alt: 'Gambar baru' },
        { asset: ASSET_B, alt: 'Gambar baru' },
      ]),
    );

    fill(fields('Teks alternatif')[0], 'Peserta di aula');

    expect(latest().props.images[0]).toEqual({
      asset: ASSET_A,
      alt: 'Peserta di aula',
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('adds no row before a file is uploaded', () => {
    renderForm(GalleryBlockForm, createBlock('gallery'));

    fireEvent.click(button('Tambah gambar'));

    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('replaces the image of one row by uploading another file', async () => {
    mockUploads(ASSET_C);
    const { latest } = renderForm(GalleryBlockForm, {
      ...createBlock('gallery'),
      props: {
        layout: 'grid',
        images: [
          { asset: ASSET_A, alt: 'Satu' },
          { asset: ASSET_B, alt: 'Dua' },
        ],
      },
    });

    choose('Pilih file gambar 2', [pngFile()]);

    await waitFor(() =>
      expect(latest().props.images).toEqual([
        { asset: ASSET_A, alt: 'Satu' },
        { asset: ASSET_C, alt: 'Dua' },
      ]),
    );
  });

  it('does not bring back a row deleted while its upload runs', async () => {
    const upload = mockPendingUpload(ASSET_C);
    const { latest } = renderForm(GalleryBlockForm, {
      ...createBlock('gallery'),
      props: {
        layout: 'grid',
        images: [
          { asset: ASSET_A, alt: 'Satu' },
          { asset: ASSET_B, alt: 'Dua' },
        ],
      },
    });

    choose('Pilih file gambar 2', [pngFile()]);
    await waitFor(() => expect(upload.fetch).toHaveBeenCalled());

    fireEvent.click(button('Hapus gambar 2'));
    fill(field('Teks alternatif'), 'Satu, diubah');

    upload.finish();
    await settle();

    expect(latest().props.images).toEqual([
      { asset: ASSET_A, alt: 'Satu, diubah' },
    ]);
  });

  it('does not put an upload on another row when the rows move during it', async () => {
    const upload = mockPendingUpload(ASSET_C);
    const { latest } = renderForm(GalleryBlockForm, {
      ...createBlock('gallery'),
      props: {
        layout: 'grid',
        images: [
          { asset: ASSET_A, alt: 'Satu' },
          { asset: ASSET_B, alt: 'Dua' },
        ],
      },
    });

    choose('Pilih file gambar 2', [pngFile()]);
    await waitFor(() => expect(upload.fetch).toHaveBeenCalled());

    fireEvent.click(button('Naikkan gambar 2'));
    upload.finish();

    expect(
      await screen.findByText(/berubah selama upload/),
    ).toBeInTheDocument();
    expect(latest().props.images).toEqual([
      { asset: ASSET_B, alt: 'Dua' },
      { asset: ASSET_A, alt: 'Satu' },
    ]);
  });

  it('stops offering uploads once the gallery is full', () => {
    renderForm(GalleryBlockForm, {
      ...createBlock('gallery'),
      props: {
        layout: 'grid',
        images: Array.from({ length: BLOCK_LIMITS.galleryImages }, () => ({
          asset: ASSET_A,
          alt: 'Foto',
        })),
      },
    });

    expect(button('Tambah gambar')).toBeDisabled();
  });

  it('switches the layout', () => {
    const { latest } = renderForm(GalleryBlockForm, createBlock('gallery'));

    fireEvent.click(screen.getByRole('radio', { name: 'Masonry' }));

    expect(latest().props.layout).toBe('masonry');
  });

  it('keeps an asset that is not a uuid and flags it with the blocks.ts message', () => {
    renderForm(GalleryBlockForm, {
      ...createBlock('gallery'),
      props: {
        layout: 'grid',
        images: [{ asset: '/images/foo.png', alt: '' }],
      },
    });

    expect(button('Ganti gambar 1')).toHaveAccessibleDescription(
      expect.stringContaining('Harus uuid aset Directus'),
    );
    expect(field('Teks alternatif')).toHaveAccessibleDescription(
      expect.stringContaining('Alt text wajib diisi'),
    );
  });

  it('removes the caption when it is emptied', () => {
    const { latest } = renderForm(GalleryBlockForm, {
      ...createBlock('gallery'),
      props: {
        layout: 'grid',
        images: [{ asset: ASSET_A, alt: 'Foto', caption: 'Lama' }],
      },
    });

    fill(field('Keterangan'), '');

    expect(latest().props.images[0]).not.toHaveProperty('caption');
  });
});
