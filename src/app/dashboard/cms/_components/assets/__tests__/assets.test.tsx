/**
 * `lucide-react` lists its ESM build under the `browser` export condition, which
 * the jsdom environment asks for by default and Jest cannot parse. Dropping the
 * condition makes Jest take the CommonJS build instead.
 *
 * @jest-environment-options {"customExportConditions": []}
 */

import '@testing-library/jest-dom';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { type ReactNode, useState } from 'react';

import {
  ACCEPTED_IMAGE_MIME,
  MAX_UPLOAD_BYTES,
} from '@/app/api/cms/assets/_lib/image-check';

import {
  ASSET_MAX_BYTES,
  ASSET_MIME_TYPES,
  AssetPicker,
  AssetUploadButton,
  AssetUrlProvider,
  checkAssetFile,
} from '..';

const ID_A = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
const ID_B = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2';

/** Minimal stand-in for `Response`; jsdom does not provide one. */
type FakeResponse = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
};
type FetchMock = jest.Mock<Promise<FakeResponse>, [string, RequestInit?]>;

const uploaded = (id: string) => ({
  status: 201,
  body: {
    asset: {
      id,
      title: 'foto',
      type: 'image/png',
      width: 1,
      height: 1,
      filesize: 3,
    },
  },
});

const refused = (status: number, code: string, message: string) => ({
  status,
  body: { error: { code, message } },
});

/** Answers each request with the next response, repeating the last one. */
function mockResponses(
  ...responses: { status: number; body: unknown }[]
): FetchMock {
  let call = 0;
  const fn = jest.fn(() => {
    const { status, body } = responses[Math.min(call, responses.length - 1)];
    call += 1;
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
    });
  }) as unknown as FetchMock;
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
});

function pngFile(name = 'foto.png'): File {
  return new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, {
    type: 'image/png',
  });
}

function withSize(file: File, size: number): File {
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function choose(label: string, files: File[]) {
  fireEvent.change(screen.getByLabelText(label), { target: { files } });
}

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <AssetUrlProvider resolveAssetUrl={(id) => `/cdn/${id}`}>
        {children}
      </AssetUrlProvider>
    </QueryClientProvider>
  );
}

describe('asset rules', () => {
  it('match the limits the server enforces', () => {
    expect(ASSET_MAX_BYTES).toBe(MAX_UPLOAD_BYTES);
    expect([...ASSET_MIME_TYPES]).toEqual([...ACCEPTED_IMAGE_MIME]);
  });

  it('accept an image and leave an unknown type to the server', () => {
    expect(checkAssetFile(pngFile())).toBeNull();
    expect(checkAssetFile(new File(['x'], 'foto.heic', { type: '' }))).toBe(
      null,
    );
  });

  it('turn away an empty, oversized or non-image file', () => {
    expect(checkAssetFile(new File([], 'kosong.png'))).toBe('File kosong.');
    expect(checkAssetFile(withSize(pngFile(), MAX_UPLOAD_BYTES + 1))).toBe(
      'Ukuran file melebihi batas 10 MB.',
    );
    expect(
      checkAssetFile(new File(['x'], 'catatan.txt', { type: 'text/plain' })),
    ).toBe('Tipe file harus image JPEG, PNG, WebP, atau AVIF.');
  });
});

describe('AssetPicker', () => {
  function renderPicker({
    initial,
    optional = false,
  }: { initial?: string; optional?: boolean } = {}) {
    const onValueChange = jest.fn<void, [string | undefined]>();

    function Harness() {
      const [value, setValue] = useState(initial);
      return (
        <AssetPicker
          id='hero-image'
          error={undefined}
          onFocus={() => undefined}
          onBlur={() => undefined}
          label='Gambar'
          optional={optional}
          uploadTitle='Suasana aula'
          value={value}
          onValueChange={(next) => {
            onValueChange(next);
            setValue(next);
          }}
        />
      );
    }

    render(<Harness />, { wrapper });
    return { onValueChange };
  }

  it('uploads the chosen file with its title, then previews it', async () => {
    const fetchMock = mockResponses(uploaded(ID_A));
    const { onValueChange } = renderPicker();

    expect(screen.getByText('Belum ada gambar')).toBeInTheDocument();
    choose('Pilih file gambar', [pngFile()]);

    await waitFor(() => expect(onValueChange).toHaveBeenCalledWith(ID_A));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/cms/assets');
    expect(init?.method).toBe('POST');
    const body = init?.body as FormData;
    expect((body.get('file') as File).name).toBe('foto.png');
    expect(body.get('title')).toBe('Suasana aula');

    expect(
      screen.getByRole('img', { name: 'Pratinjau gambar' }),
    ).toHaveAttribute('src', `/cdn/${ID_A}`);
    expect(
      screen.getByRole('button', { name: 'Ganti gambar' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the server message and keeps the value when the upload is refused', async () => {
    mockResponses(
      refused(
        422,
        'validation_failed',
        'Tipe file harus image JPEG, PNG, WebP, atau AVIF.',
      ),
    );
    const { onValueChange } = renderPicker({ initial: ID_B });

    choose('Pilih file gambar', [pngFile()]);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tipe file harus image JPEG, PNG, WebP, atau AVIF.',
    );
    expect(onValueChange).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Ganti gambar' }),
    ).toHaveAccessibleDescription(
      expect.stringContaining('Tipe file harus image'),
    );
  });

  it('turns away a file over 10 MB without sending it', async () => {
    const fetchMock = mockResponses(uploaded(ID_A));
    renderPicker();

    choose('Pilih file gambar', [
      withSize(pngFile('besar.png'), MAX_UPLOAD_BYTES + 1),
    ]);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ukuran file melebihi batas 10 MB.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks to log in again when the session has expired', async () => {
    mockResponses(refused(401, 'unauthenticated', 'Sesi tidak valid.'));
    renderPicker();

    choose('Pilih file gambar', [pngFile()]);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sesi berakhir. Masuk lagi, lalu unggah ulang.',
    );
  });

  it('removes an optional image', () => {
    const { onValueChange } = renderPicker({ initial: ID_A, optional: true });

    fireEvent.click(screen.getByRole('button', { name: 'Hapus gambar' }));

    expect(onValueChange).toHaveBeenCalledWith(undefined);
    expect(screen.getByText('Belum ada gambar')).toBeInTheDocument();
  });

  it('offers no remove button for a required image', () => {
    renderPicker({ initial: ID_A });

    expect(
      screen.queryByRole('button', { name: 'Hapus gambar' }),
    ).not.toBeInTheDocument();
  });

  it('shows the asset id when the preview cannot be loaded', () => {
    renderPicker({ initial: ID_A });

    fireEvent.error(screen.getByRole('img', { name: 'Pratinjau gambar' }));

    expect(screen.getByText('Pratinjau tidak tersedia')).toBeInTheDocument();
    expect(screen.getByText(ID_A)).toBeInTheDocument();
  });
});

describe('AssetUploadButton', () => {
  function renderButton(remaining = 24) {
    const onUploaded = jest.fn();
    render(
      <AssetUploadButton
        label='Tambah gambar'
        remaining={remaining}
        onUploaded={onUploaded}
      />,
      { wrapper },
    );
    return { onUploaded };
  }

  it('uploads several files in the chosen order and reports them together', async () => {
    const fetchMock = mockResponses(uploaded(ID_A), uploaded(ID_B));
    const { onUploaded } = renderButton();

    choose('Pilih file untuk tambah gambar', [
      pngFile('a.png'),
      pngFile('b.png'),
    ]);

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(
      onUploaded.mock.calls[0][0].map((a: { id: string }) => a.id),
    ).toEqual([ID_A, ID_B]);
    const names = fetchMock.mock.calls.map(
      ([, init]) => ((init?.body as FormData).get('file') as File).name,
    );
    expect(names).toEqual(['a.png', 'b.png']);
  });

  it('uploads only as many files as there are free slots', async () => {
    const fetchMock = mockResponses(uploaded(ID_A));
    const { onUploaded } = renderButton(1);

    choose('Pilih file untuk tambah gambar', [
      pngFile('a.png'),
      pngFile('b.png'),
    ]);

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent(
      '1 file tidak diunggah karena melebihi batas jumlah gambar.',
    );
  });

  it('keeps the files that worked when one is refused', async () => {
    mockResponses(
      refused(422, 'validation_failed', 'File kosong.'),
      uploaded(ID_B),
    );
    const { onUploaded } = renderButton();

    choose('Pilih file untuk tambah gambar', [
      pngFile('a.png'),
      pngFile('b.png'),
    ]);

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(onUploaded.mock.calls[0][0]).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('a.png: File kosong.');
  });

  it('stops after a refusal every other file would hit too', async () => {
    const fetchMock = mockResponses(
      refused(403, 'forbidden', 'Hanya editor yang dapat mengunggah aset.'),
    );
    const { onUploaded } = renderButton();

    choose('Pilih file untuk tambah gambar', [
      pngFile('a.png'),
      pngFile('b.png'),
    ]);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'a.png: Hanya editor yang dapat mengunggah aset.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('is disabled once the list is full', () => {
    renderButton(0);

    expect(
      screen.getByRole('button', { name: 'Tambah gambar' }),
    ).toBeDisabled();
  });
});
