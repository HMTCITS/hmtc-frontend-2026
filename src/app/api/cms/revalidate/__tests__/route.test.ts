/**
 * Unit tests for the CMS revalidation webhook (`POST /api/cms/revalidate`).
 *
 * Covers valid and invalid `X-CMS-Signature` headers (raw hex, `sha256=`
 * prefix, missing header, wrong secret, tampered body bytes), server-side tag
 * derivation from `cmsTags`, the contract response `{ revalidated }`, and
 * rejection of bodies that try to name tags.
 *
 * @jest-environment node
 */
import { revalidateTag } from 'next/cache';

import { POST } from '@/app/api/cms/revalidate/route';
import { resetCmsEnvForTests } from '@/lib/directus/env';
import {
  computeCmsSignature,
  verifyCmsSignature,
} from '@/lib/directus/revalidate';

jest.mock('server-only', () => ({}));
jest.mock('next/cache', () => ({ revalidateTag: jest.fn() }));
jest.mock('../../../../../lib/directus/logger', () => ({
  logError: jest.fn(),
  logWarn: jest.fn(),
  logInfo: jest.fn(),
}));

const SECRET = 'test-cms-revalidate-secret-key-2026';
const PAGE_A = '00000000-0000-4000-8000-00000000000a';
const PAGE_B = '00000000-0000-4000-8000-00000000000b';

function webhook(rawBody: string, signature?: string | null): Request {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (signature) headers.set('x-cms-signature', signature);
  return new Request('http://localhost/api/cms/revalidate', {
    method: 'POST',
    headers,
    body: rawBody,
  });
}

function signed(body: unknown): Request {
  const raw = JSON.stringify(body);
  return webhook(raw, computeCmsSignature(raw, SECRET));
}

const mockedRevalidateTag = jest.mocked(revalidateTag);

beforeEach(() => {
  jest.clearAllMocks();
  resetCmsEnvForTests();
  process.env.DIRECTUS_URL = 'http://directus:8055';
  process.env.DIRECTUS_READ_TOKEN = 'test-directus-read-token';
  process.env.CMS_REVALIDATE_SECRET = SECRET;
});

afterEach(() => {
  resetCmsEnvForTests();
  delete process.env.DIRECTUS_URL;
  delete process.env.DIRECTUS_READ_TOKEN;
  delete process.env.CMS_REVALIDATE_SECRET;
});

describe('verifyCmsSignature', () => {
  const raw = JSON.stringify({ collection: 'cms_pages', keys: [PAGE_A] });

  it('accepts a hex HMAC-SHA256 signature', () => {
    expect(
      verifyCmsSignature(raw, computeCmsSignature(raw, SECRET), SECRET),
    ).toBe(true);
  });

  it('accepts a sha256=-prefixed signature', () => {
    expect(
      verifyCmsSignature(
        raw,
        `sha256=${computeCmsSignature(raw, SECRET)}`,
        SECRET,
      ),
    ).toBe(true);
  });

  it('rejects altered, malformed, empty or wrong-secret signatures', () => {
    const valid = computeCmsSignature(raw, SECRET);
    const altered = `${valid.slice(0, -1)}${valid.endsWith('0') ? '1' : '0'}`;

    expect(verifyCmsSignature(raw, altered, SECRET)).toBe(false);
    expect(verifyCmsSignature(raw, 'not-a-valid-hex', SECRET)).toBe(false);
    expect(verifyCmsSignature(raw, '', SECRET)).toBe(false);
    expect(verifyCmsSignature(raw, null, SECRET)).toBe(false);
    expect(verifyCmsSignature(raw, valid, 'wrong-secret')).toBe(false);
  });

  it('is sensitive to the exact raw bytes, including whitespace', () => {
    const spaced = raw.replace(':', ': ');
    expect(
      verifyCmsSignature(spaced, computeCmsSignature(raw, SECRET), SECRET),
    ).toBe(false);
  });
});

describe('POST /api/cms/revalidate — signature', () => {
  it('500 internal when CMS_REVALIDATE_SECRET is not configured', async () => {
    delete process.env.CMS_REVALIDATE_SECRET;
    resetCmsEnvForTests();

    const res = await POST(signed({ collection: 'cms_pages', keys: [PAGE_A] }));

    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe('internal');
    expect(mockedRevalidateTag).not.toHaveBeenCalled();
  });

  it('401 unauthenticated when the header is missing', async () => {
    const raw = JSON.stringify({ collection: 'cms_pages', keys: [PAGE_A] });
    const res = await POST(webhook(raw, null));

    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('unauthenticated');
    expect(mockedRevalidateTag).not.toHaveBeenCalled();
  });

  it('401 when signed with another secret', async () => {
    const raw = JSON.stringify({ collection: 'cms_pages', keys: [PAGE_A] });
    const res = await POST(webhook(raw, computeCmsSignature(raw, 'other')));

    expect(res.status).toBe(401);
    expect(mockedRevalidateTag).not.toHaveBeenCalled();
  });

  it('401 when the body changed after signing', async () => {
    const signedRaw = JSON.stringify({
      collection: 'cms_pages',
      keys: [PAGE_A],
    });
    const tampered = JSON.stringify({
      collection: 'cms_pages',
      keys: [PAGE_B],
    });
    const res = await POST(
      webhook(tampered, computeCmsSignature(signedRaw, SECRET)),
    );

    expect(res.status).toBe(401);
    expect(mockedRevalidateTag).not.toHaveBeenCalled();
  });

  it('does not require an Origin header (server-to-server)', async () => {
    const res = await POST(
      signed({ collection: 'cms_site_settings', keys: [] }),
    );
    expect(res.status).toBe(200);
  });
});

describe('POST /api/cms/revalidate — tags', () => {
  it('cms_pages → page-id tag per unique key + routes', async () => {
    const res = await POST(
      signed({ collection: 'cms_pages', keys: [PAGE_A, PAGE_B, PAGE_A] }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ revalidated: 3 });
    expect(mockedRevalidateTag.mock.calls).toEqual([
      [`cms:page-id:${PAGE_A}`, { expire: 0 }],
      [`cms:page-id:${PAGE_B}`, { expire: 0 }],
      ['cms:routes', { expire: 0 }],
    ]);
  });

  it('cms_pages with no keys still expires routes', async () => {
    const res = await POST(signed({ collection: 'cms_pages', keys: [] }));

    expect(await res.json()).toEqual({ revalidated: 1 });
    expect(mockedRevalidateTag.mock.calls).toEqual([
      ['cms:routes', { expire: 0 }],
    ]);
  });

  it('cms_page_redirects → redirects', async () => {
    const res = await POST(
      signed({ collection: 'cms_page_redirects', keys: [7] }),
    );

    expect(await res.json()).toEqual({ revalidated: 1 });
    expect(mockedRevalidateTag.mock.calls).toEqual([
      ['cms:redirects', { expire: 0 }],
    ]);
  });

  it('cms_site_settings → settings', async () => {
    const res = await POST(
      signed({ collection: 'cms_site_settings', keys: [1] }),
    );

    expect(await res.json()).toEqual({ revalidated: 1 });
    expect(mockedRevalidateTag.mock.calls).toEqual([
      ['cms:settings', { expire: 0 }],
    ]);
  });
});

describe('POST /api/cms/revalidate — validation', () => {
  it.each([
    [
      'a body that names tags',
      { collection: 'cms_pages', keys: [PAGE_A], tags: ['cms:settings'] },
    ],
    ['tags without a collection', { tags: ['cms:routes'] }],
    ['an unknown collection', { collection: 'directus_users', keys: [] }],
    [
      'a key that is not a UUID or integer',
      { collection: 'cms_pages', keys: ['42:cms:settings'] },
    ],
    [
      'more than 100 keys',
      {
        collection: 'cms_page_redirects',
        keys: Array.from({ length: 101 }, (_, i) => i),
      },
    ],
  ])('422 validation_failed for %s', async (_label, body) => {
    const res = await POST(signed(body));

    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe('validation_failed');
    expect(mockedRevalidateTag).not.toHaveBeenCalled();
  });

  it('422 for malformed JSON', async () => {
    const raw = '{invalid-json';
    const res = await POST(webhook(raw, computeCmsSignature(raw, SECRET)));

    expect(res.status).toBe(422);
    expect(mockedRevalidateTag).not.toHaveBeenCalled();
  });
});
