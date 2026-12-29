/**
 * Spec §12 — preview links (C5).
 *
 *  - A link shows only its own page and the revision it was minted for; later
 *    edits do not leak into it.
 *  - It expires after 72 hours by default; expired and revoked links fail.
 *  - It grants no session and no mutation, and its page stays out of public
 *    queries.
 *  - Only the link's creator, a department publisher or an admin may revoke.
 *
 * `getPreviewRevision` is what `/preview/[token]` renders; `null` there is the
 * "link unavailable" page.
 *
 * Real Route Handlers against a real local Directus; see `harness.ts`.
 */
import { POST as login } from '@/app/api/cms/auth/login/route';
import {
  GET as listPreviewGrants,
  POST as createPreviewGrant,
} from '@/app/api/cms/pages/[id]/preview-grants/route';
import {
  GET as getPage,
  PATCH as savePage,
} from '@/app/api/cms/pages/[id]/route';
import { POST as createPage } from '@/app/api/cms/pages/route';
import { DELETE as revokePreviewGrant } from '@/app/api/cms/preview-grants/[grantId]/route';
import { PREVIEW_GRANT_DEFAULT_TTL_HOURS } from '@/lib/cms/vocab';
import { getPreviewRevision } from '@/lib/directus/preview-grants';
import {
  hashPreviewToken,
  mintPreviewToken,
} from '@/lib/directus/preview-token';
import {
  getPublishedPage,
  listPublishedRoutes,
} from '@/lib/directus/public-pages';
import { CMS_ACCESS_COOKIE } from '@/lib/directus/session';

import {
  assertDirectusUp,
  CmsClient,
  DEPARTMENTS,
  Fixtures,
  PROKERS,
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

const PROKER = PROKERS.bluecamp;
const HOUR_MS = 60 * 60 * 1000;

const fixtures = new Fixtures();
let editor: CmsClient;
let publisher: CmsClient;

type Page = { id: string; editionYear: number };
type Grant = { id: string; revisionId: string; token: string };

beforeAll(async () => {
  await assertDirectusUp();
  await fixtures.init();
  resetAppState();
  editor = await signIn(login, SEED_USERS.editor);
  publisher = await signIn(login, SEED_USERS.publisher);
});

afterAll(() => fixtures.cleanup());

beforeEach(() => resetAppState());

/* -------------------------------------------------------------- Steps */

async function detail(id: string) {
  const result = await editor.call(getPage, `/api/cms/pages/${id}`, {
    params: { id },
  });
  expect(result.status).toBe(200);
  return result.json.page;
}

async function setHeroTitle(id: string, title: string) {
  const current = await detail(id);
  const blocks = current.blocks.map(
    (block: { type: string; props: Record<string, unknown> }) =>
      block.type === 'hero'
        ? { ...block, props: { ...block.props, title } }
        : block,
  );
  const saved = await editor.call(savePage, `/api/cms/pages/${id}`, {
    method: 'PATCH',
    params: { id },
    body: { expectedUpdatedAt: current.updatedAt, blocks },
  });
  expect(saved.status).toBe(200);
}

async function createDraft(heroTitle: string): Promise<Page> {
  const editionYear = await fixtures.freeYear(PROKER.id);
  const created = await editor.call(createPage, '/api/cms/pages', {
    method: 'POST',
    body: {
      prokerId: PROKER.id,
      editionYear,
      title: `Preview ${editionYear}`,
      pageType: 'event',
    },
  });
  expect(created.status).toBe(201);
  const page = { id: fixtures.track(created.json.page.id), editionYear };
  await setHeroTitle(page.id, heroTitle);
  return page;
}

async function mint(client: CmsClient, pageId: string): Promise<Grant> {
  const result = await client.call(
    createPreviewGrant,
    `/api/cms/pages/${pageId}/preview-grants`,
    { method: 'POST', params: { id: pageId }, body: {} },
  );
  expect(result.status).toBe(201);
  const match = /^\/preview\/([^/]+)$/.exec(result.json.url);
  expect(match).not.toBeNull();
  return {
    id: result.json.grant.id,
    revisionId: result.json.grant.revisionId,
    token: match![1],
  };
}

const revoke = (client: CmsClient, grantId: string) =>
  client.call(revokePreviewGrant, `/api/cms/preview-grants/${grantId}`, {
    method: 'DELETE',
    params: { grantId },
  });

const previewHero = async (token: string) => {
  const preview = await getPreviewRevision(token);
  return preview?.blocks.find((block) => block.type === 'hero')?.props.title;
};

/* --------------------------------------------------------------- Scope */

describe('scope', () => {
  it('shows the page as it was when the link was minted, not later edits', async () => {
    const page = await createDraft('Preview v1');
    const first = await mint(editor, page.id);
    expect(await previewHero(first.token)).toBe('Preview v1');

    await setHeroTitle(page.id, 'Preview v2');

    expect(await previewHero(first.token)).toBe('Preview v1');
    const second = await mint(editor, page.id);
    expect(second.revisionId).not.toBe(first.revisionId);
    expect(await previewHero(second.token)).toBe('Preview v2');
  });

  it('refuses a grant whose revision belongs to another page', async () => {
    const pageA = await createDraft('Page A');
    const pageB = await createDraft('Page B secret');
    const grantB = await mint(editor, pageB.id);

    // Forged straight into Directus: page A's grant pointing at B's revision.
    const token = mintPreviewToken();
    await fixtures.create('cms_preview_grants', {
      page: pageA.id,
      revision: grantB.revisionId,
      token_hash: hashPreviewToken(token),
      expires_at: new Date(Date.now() + HOUR_MS).toISOString(),
    });

    expect(await getPreviewRevision(token)).toBeNull();
  });

  it('an unknown or malformed token shows nothing', async () => {
    expect(await getPreviewRevision(mintPreviewToken())).toBeNull();
    expect(await getPreviewRevision('not a token')).toBeNull();
  });
});

/* -------------------------------------------------------------- Expiry */

describe('expiry', () => {
  it('defaults to 72 hours', async () => {
    const page = await createDraft('Expiry default');
    await mint(editor, page.id);

    const list = await editor.call(
      listPreviewGrants,
      `/api/cms/pages/${page.id}/preview-grants`,
      { params: { id: page.id } },
    );
    const [grant] = list.json.items;
    const lifetime = Date.parse(grant.expiresAt) - Date.parse(grant.createdAt);
    expect(PREVIEW_GRANT_DEFAULT_TTL_HOURS).toBe(72);
    expect(Math.abs(lifetime - 72 * HOUR_MS)).toBeLessThan(60_000);
  });

  it('an expired link fails', async () => {
    const page = await createDraft('Expiry past');
    const grant = await mint(editor, page.id);
    expect(await previewHero(grant.token)).toBe('Expiry past');

    // The schema requires expires_at > date_created, so the earliest legal
    // expiry is one millisecond after creation — already past by now.
    const list = await editor.call(
      listPreviewGrants,
      `/api/cms/pages/${page.id}/preview-grants`,
      { params: { id: page.id } },
    );
    const createdAt = Date.parse(list.json.items[0].createdAt);
    await fixtures.patch('cms_preview_grants', grant.id, {
      expires_at: new Date(createdAt + 1).toISOString(),
    });

    expect(await getPreviewRevision(grant.token)).toBeNull();
  });
});

/* ------------------------------------------------------------- Revoke */

describe('revoke', () => {
  it('a revoked link fails at once and is listed as revoked', async () => {
    const page = await createDraft('Revoke me');
    const grant = await mint(editor, page.id);
    expect(await previewHero(grant.token)).toBe('Revoke me');

    expect((await revoke(editor, grant.id)).status).toBe(204);

    expect(await getPreviewRevision(grant.token)).toBeNull();
    const list = await editor.call(
      listPreviewGrants,
      `/api/cms/pages/${page.id}/preview-grants`,
      { params: { id: page.id } },
    );
    expect(list.json.items).toEqual([
      expect.objectContaining({ id: grant.id, revokedAt: expect.any(String) }),
    ]);
  });

  it('another editor may not revoke it, a department publisher may', async () => {
    const page = await createDraft('Revoke rights');
    const grant = await mint(editor, page.id);
    const otherEditor = await signIn(
      login,
      await fixtures.createMember([
        { departmentId: DEPARTMENTS.researchTechnology.id, role: 'editor' },
      ]),
    );

    const refused = await revoke(otherEditor, grant.id);
    expect(refused.status).toBe(403);
    expect(refused.json.error.code).toBe('forbidden');
    expect(await previewHero(grant.token)).toBe('Revoke rights');

    expect((await revoke(publisher, grant.id)).status).toBe(204);
    expect(await getPreviewRevision(grant.token)).toBeNull();
  });
});

/* ------------------------------------------- No session, not public */

describe('a preview link', () => {
  it('is not a session and cannot mutate the page', async () => {
    const page = await createDraft('Read only');
    const grant = await mint(editor, page.id);
    const { updatedAt } = await detail(page.id);
    const body = { expectedUpdatedAt: updatedAt, title: 'changed via link' };

    const asCookie = new CmsClient('link holder (cookie)');
    asCookie.cookies.set(CMS_ACCESS_COOKIE, grant.token);
    const asHeader = new CmsClient('link holder (header)');

    for (const [client, headers] of [
      [asCookie, {}],
      [asHeader, { authorization: `Bearer ${grant.token}` }],
    ] as const) {
      const result = await client.call(savePage, `/api/cms/pages/${page.id}`, {
        method: 'PATCH',
        params: { id: page.id },
        body,
        headers,
      });
      expect(result.status).toBe(401);
    }
    expect((await detail(page.id)).title).toBe(`Preview ${page.editionYear}`);
  });

  it('does not make its page public', async () => {
    const page = await createDraft('Private draft');
    const grant = await mint(editor, page.id);
    expect(await previewHero(grant.token)).toBe('Private draft');

    expect(
      await getPublishedPage(
        DEPARTMENTS.researchTechnology.slug,
        PROKER.slug,
        page.editionYear,
      ),
    ).toBeNull();
    const routes = await listPublishedRoutes();
    expect(routes.map((route) => route.editionYear)).not.toContain(
      page.editionYear,
    );
  });
});
