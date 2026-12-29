/**
 * Spec §12 — Authentication and authorization (sessions).
 *
 *  - Unauthenticated users cannot reach editor pages or mutation routes.
 *  - Invalid or expired sessions cannot read drafts or mutate content; an
 *    expired access token with a live refresh token is renewed instead.
 *  - Privileged credentials never appear in client-visible errors.
 *
 * Real Route Handlers against a real local Directus; see `harness.ts`.
 */
import { randomUUID } from 'node:crypto';

import { POST as login } from '@/app/api/cms/auth/login/route';
import { POST as logout } from '@/app/api/cms/auth/logout/route';
import { GET as me } from '@/app/api/cms/auth/me/route';
import { POST as archivePage } from '@/app/api/cms/pages/[id]/archive/route';
import {
  GET as listPreviewGrants,
  POST as createPreviewGrant,
} from '@/app/api/cms/pages/[id]/preview-grants/route';
import { POST as publishPage } from '@/app/api/cms/pages/[id]/publish/route';
import { POST as requestChanges } from '@/app/api/cms/pages/[id]/request-changes/route';
import {
  GET as getPage,
  PATCH as savePage,
} from '@/app/api/cms/pages/[id]/route';
import { POST as submitPage } from '@/app/api/cms/pages/[id]/submit/route';
import { POST as unpublishPage } from '@/app/api/cms/pages/[id]/unpublish/route';
import {
  GET as listPages,
  POST as createPage,
} from '@/app/api/cms/pages/route';
import { DELETE as revokePreviewGrant } from '@/app/api/cms/preview-grants/[grantId]/route';
import { requireEditorSession } from '@/app/dashboard/cms/_lib/editor-session';
import { CMS_LOGIN } from '@/lib/cms/redirect';
import { CMS_ACCESS_COOKIE, CMS_REFRESH_COOKIE } from '@/lib/directus/session';

import {
  assertDirectusUp,
  CmsClient,
  DIRECTUS_URL,
  Fixtures,
  PROKERS,
  READER_TOKEN,
  resetAppState,
  SEED_USERS,
  signIn,
} from './harness';

jest.mock('server-only', () => ({}));
jest.mock('next/headers', () =>
  jest
    .requireActual<typeof import('./next-mocks')>('./next-mocks')
    .nextHeadersMock(),
);
jest.mock('next/cache', () =>
  jest
    .requireActual<typeof import('./next-mocks')>('./next-mocks')
    .nextCacheMock(),
);
jest.mock('../../../../lib/directus/logger', () => ({
  logError: jest.fn(),
  logWarn: jest.fn(),
  logInfo: jest.fn(),
}));

/** A JWT-shaped token Directus did not sign. Only `exp` is meaningful. */
function forgedJwt(expSeconds: number): string {
  const enc = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ id: randomUUID(), exp: expSeconds })}.forged`;
}
const nowSeconds = () => Math.floor(Date.now() / 1000);

const fixtures = new Fixtures();
let draftId: string;
let draftUpdatedAt: string;

beforeAll(async () => {
  await assertDirectusUp();
  await fixtures.init();
  resetAppState();

  const editor = await signIn(login, SEED_USERS.editor);
  const created = await editor.call(createPage, '/api/cms/pages', {
    method: 'POST',
    body: {
      prokerId: PROKERS.bluecamp.id,
      editionYear: await fixtures.freeYear(PROKERS.bluecamp.id),
      title: 'Auth acceptance draft',
      pageType: 'event',
    },
  });
  expect(created.status).toBe(201);
  draftId = fixtures.track(created.json.page.id);
  draftUpdatedAt = created.json.page.updatedAt;
});

afterAll(() => fixtures.cleanup());

beforeEach(() => resetAppState());

/* -------------------------------------------------- No session at all */

describe('without a session', () => {
  const anonymous = () => new CmsClient('anonymous');
  const someId = randomUUID();

  it('the editor layout and pages redirect to the login page', async () => {
    await expect(anonymous().run(requireEditorSession)).rejects.toMatchObject({
      digest: expect.stringContaining(CMS_LOGIN),
    });
  });

  it('GET /auth/me is 401', async () => {
    const result = await anonymous().call(me, '/api/cms/auth/me');
    expect(result.status).toBe(401);
    expect(result.json.error.code).toBe('unauthenticated');
  });

  it('reading pages and drafts is 401', async () => {
    expect((await anonymous().call(listPages, '/api/cms/pages')).status).toBe(
      401,
    );
    expect(
      (
        await anonymous().call(getPage, `/api/cms/pages/${draftId}`, {
          params: { id: draftId },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await anonymous().call(
          listPreviewGrants,
          `/api/cms/pages/${draftId}/preview-grants`,
          { params: { id: draftId } },
        )
      ).status,
    ).toBe(401);
  });

  it.each([
    [
      'create',
      createPage,
      '/api/cms/pages',
      'POST',
      {},
      {
        prokerId: PROKERS.bluecamp.id,
        editionYear: 2099,
        title: 'x',
        pageType: 'event',
      },
    ],
    [
      'save',
      savePage,
      `/api/cms/pages/${someId}`,
      'PATCH',
      { id: someId },
      {
        expectedUpdatedAt: new Date().toISOString(),
        title: 'x',
      },
    ],
    [
      'submit',
      submitPage,
      `/api/cms/pages/${someId}/submit`,
      'POST',
      { id: someId },
      {
        expectedUpdatedAt: new Date().toISOString(),
      },
    ],
    [
      'request changes',
      requestChanges,
      `/api/cms/pages/${someId}/request-changes`,
      'POST',
      { id: someId },
      {
        expectedUpdatedAt: new Date().toISOString(),
        comment: 'x',
      },
    ],
    [
      'publish',
      publishPage,
      `/api/cms/pages/${someId}/publish`,
      'POST',
      { id: someId },
      {
        expectedUpdatedAt: new Date().toISOString(),
      },
    ],
    [
      'unpublish',
      unpublishPage,
      `/api/cms/pages/${someId}/unpublish`,
      'POST',
      { id: someId },
      {
        expectedUpdatedAt: new Date().toISOString(),
      },
    ],
    [
      'archive',
      archivePage,
      `/api/cms/pages/${someId}/archive`,
      'POST',
      { id: someId },
      {
        expectedUpdatedAt: new Date().toISOString(),
      },
    ],
    [
      'mint preview',
      createPreviewGrant,
      `/api/cms/pages/${someId}/preview-grants`,
      'POST',
      { id: someId },
      {},
    ],
    [
      'revoke preview',
      revokePreviewGrant,
      `/api/cms/preview-grants/${someId}`,
      'DELETE',
      { grantId: someId },
      undefined,
    ],
  ] as const)(
    '%s is 401',
    async (_name, handler, path, method, params, body) => {
      const result = await anonymous().call(handler, path, {
        method,
        params: params as Record<string, string>,
        body,
      });
      expect(result.status).toBe(401);
      expect(result.json.error.code).toBe('unauthenticated');
    },
  );
});

/* -------------------------------------------- Invalid / expired tokens */

describe('with an invalid or expired session', () => {
  function clientWith(cookies: Record<string, string>): CmsClient {
    const client = new CmsClient('crafted');
    for (const [name, value] of Object.entries(cookies)) {
      client.cookies.set(name, value);
    }
    return client;
  }

  it('rejects a token that is not a JWT', async () => {
    const client = clientWith({ [CMS_ACCESS_COOKIE]: 'not-a-token' });
    const result = await client.call(getPage, `/api/cms/pages/${draftId}`, {
      params: { id: draftId },
    });
    expect(result.status).toBe(401);
  });

  it('rejects a well-formed token Directus did not sign', async () => {
    const client = clientWith({
      [CMS_ACCESS_COOKIE]: forgedJwt(nowSeconds() + 900),
    });
    const result = await client.call(getPage, `/api/cms/pages/${draftId}`, {
      params: { id: draftId },
    });
    expect(result.status).toBe(401);
  });

  it('rejects an expired access token when there is no refresh token', async () => {
    const client = clientWith({
      [CMS_ACCESS_COOKIE]: forgedJwt(nowSeconds() - 60),
    });
    const result = await client.call(savePage, `/api/cms/pages/${draftId}`, {
      method: 'PATCH',
      params: { id: draftId },
      body: { expectedUpdatedAt: draftUpdatedAt, title: 'should not save' },
    });
    expect(result.status).toBe(401);
  });

  it('renews an expired access token with a live refresh token', async () => {
    const editor = await signIn(login, SEED_USERS.editor);
    const oldRefresh = editor.refreshToken as string;
    editor.cookies.set(CMS_ACCESS_COOKIE, forgedJwt(nowSeconds() - 60));

    const result = await editor.call(getPage, `/api/cms/pages/${draftId}`, {
      params: { id: draftId },
    });

    expect(result.status).toBe(200);
    expect(result.json.page.id).toBe(draftId);
    // Directus rotates the refresh token; the cookie follows.
    expect(editor.refreshToken).toEqual(expect.any(String));
    expect(editor.refreshToken).not.toBe(oldRefresh);
  });

  it('rejects a refresh token that logout revoked', async () => {
    const editor = await signIn(login, SEED_USERS.editor);
    const refreshToken = editor.refreshToken as string;

    const out = await editor.call(logout, '/api/cms/auth/logout', {
      method: 'POST',
    });
    expect(out.status).toBe(204);
    expect(editor.cookies.size).toBe(0);

    const replay = clientWith({
      [CMS_ACCESS_COOKIE]: forgedJwt(nowSeconds() - 60),
      [CMS_REFRESH_COOKIE]: refreshToken,
    });
    const result = await replay.call(getPage, `/api/cms/pages/${draftId}`, {
      params: { id: draftId },
    });
    expect(result.status).toBe(401);
    // The dead session's cookies are cleared, not left to be replayed.
    expect(replay.cookies.has(CMS_REFRESH_COOKIE)).toBe(false);
  });

  it('a draft stays unchanged after every rejected attempt', async () => {
    const editor = await signIn(login, SEED_USERS.editor);
    const result = await editor.call(getPage, `/api/cms/pages/${draftId}`, {
      params: { id: draftId },
    });
    expect(result.status).toBe(200);
    expect(result.json.page.title).toBe('Auth acceptance draft');
    expect(result.json.page.updatedAt).toBe(draftUpdatedAt);
  });
});

/* ------------------------------------------------- Credential leakage */

describe('client-visible errors', () => {
  it('never carry tokens or Directus internals', async () => {
    const editor = await signIn(login, SEED_USERS.editor);
    const responses = [
      await new CmsClient('anonymous').call(listPages, '/api/cms/pages'),
      await new CmsClient('anonymous').call(login, '/api/cms/auth/login', {
        method: 'POST',
        body: { email: SEED_USERS.editor.email, password: 'wrong' },
      }),
      await editor.call(getPage, `/api/cms/pages/${randomUUID()}`, {
        params: { id: randomUUID() },
      }),
      await editor.call(login, '/api/cms/auth/login', {
        method: 'POST',
        body: SEED_USERS.editor,
      }),
    ];

    const secrets = [
      READER_TOKEN,
      DIRECTUS_URL,
      'localhost:8055',
      editor.accessToken as string,
      editor.refreshToken as string,
      SEED_USERS.editor.password,
    ];
    for (const response of responses) {
      for (const secret of secrets) {
        expect(response.text).not.toContain(secret);
      }
    }
  });
});
