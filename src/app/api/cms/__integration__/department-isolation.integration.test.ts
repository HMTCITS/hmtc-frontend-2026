/**
 * Spec §12 — department isolation and cross-department grants.
 *
 *  - An editor cannot reach another department's drafts without a membership
 *    there (the "grant"), through any route: read, list, save, workflow,
 *    preview grants.
 *  - A member granted a second department reaches exactly the granted ones.
 *  - Calling Directus directly with the user's own token does not get around
 *    the app: the access policies enforce the same boundary.
 *
 * Real Route Handlers against a real local Directus; see `harness.ts`.
 */
import { POST as login } from '@/app/api/cms/auth/login/route';
import {
  GET as listPreviewGrants,
  POST as createPreviewGrant,
} from '@/app/api/cms/pages/[id]/preview-grants/route';
import { POST as publishPage } from '@/app/api/cms/pages/[id]/publish/route';
import {
  GET as getPage,
  PATCH as savePage,
} from '@/app/api/cms/pages/[id]/route';
import { POST as submitPage } from '@/app/api/cms/pages/[id]/submit/route';
import {
  GET as listPages,
  POST as createPage,
} from '@/app/api/cms/pages/route';
import { DELETE as revokePreviewGrant } from '@/app/api/cms/preview-grants/[grantId]/route';

import {
  assertDirectusUp,
  type CmsClient,
  type Credentials,
  DEPARTMENTS,
  directus,
  directusToken,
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

const fixtures = new Fixtures();

/** Editor in Research Technology AND Internal Affairs — not Student Welfare. */
let crossMember: Credentials;
let cross: CmsClient;
/** Seed editor: Research Technology only. */
let editor: CmsClient;
/** Seed reviewer and publisher: Research Technology only. */
let reviewer: CmsClient;
let publisher: CmsClient;

/** Draft in Internal Affairs, created by the cross-department member. */
let iaPage: { id: string; updatedAt: string };
/** Draft in Student Welfare, created by the admin. */
let swPage: { id: string; updatedAt: string };
/** Active preview grant on the Internal Affairs page. */
let iaGrantId: string;

async function createDraft(
  client: CmsClient,
  prokerId: string,
  title: string,
): Promise<{ id: string; updatedAt: string }> {
  const result = await client.call(createPage, '/api/cms/pages', {
    method: 'POST',
    body: {
      prokerId,
      editionYear: await fixtures.freeYear(prokerId),
      title,
      pageType: 'event',
    },
  });
  expect(result.status).toBe(201);
  fixtures.track(result.json.page.id);
  return { id: result.json.page.id, updatedAt: result.json.page.updatedAt };
}

beforeAll(async () => {
  await assertDirectusUp();
  await fixtures.init();
  resetAppState();

  crossMember = await fixtures.createMember([
    { departmentId: DEPARTMENTS.researchTechnology.id, role: 'editor' },
    { departmentId: DEPARTMENTS.internalAffairs.id, role: 'editor' },
  ]);
  cross = await signIn(login, crossMember);
  editor = await signIn(login, SEED_USERS.editor);
  reviewer = await signIn(login, SEED_USERS.reviewer);
  publisher = await signIn(login, SEED_USERS.publisher);
  const admin = await signIn(login, SEED_USERS.admin);

  iaPage = await createDraft(
    cross,
    PROKERS.syukuranWisudawan.id,
    'Isolation: Internal Affairs draft',
  );
  swPage = await createDraft(
    admin,
    PROKERS.academicResources.id,
    'Isolation: Student Welfare draft',
  );

  const grant = await cross.call(
    createPreviewGrant,
    `/api/cms/pages/${iaPage.id}/preview-grants`,
    { method: 'POST', params: { id: iaPage.id }, body: {} },
  );
  expect(grant.status).toBe(201);
  iaGrantId = grant.json.grant.id;
});

afterAll(() => fixtures.cleanup());

beforeEach(() => resetAppState());

const read = (client: CmsClient, id: string) =>
  client.call(getPage, `/api/cms/pages/${id}`, { params: { id } });

const listedIds = async (client: CmsClient): Promise<string[]> => {
  const result = await client.call(listPages, '/api/cms/pages?limit=100');
  expect(result.status).toBe(200);
  return (result.json.items as Array<{ id: string }>).map((item) => item.id);
};

/* -------------------------------------------- Without a membership */

describe('a member of another department', () => {
  it('cannot read the draft: 404, not 403, so its existence does not leak', async () => {
    const result = await read(editor, iaPage.id);
    expect(result.status).toBe(404);
    expect(result.json.error.code).toBe('not_found');
  });

  it('does not see it in the page list', async () => {
    expect(await listedIds(editor)).not.toContain(iaPage.id);
  });

  it('cannot save, submit or publish it', async () => {
    const body = { expectedUpdatedAt: iaPage.updatedAt };
    const save = await editor.call(savePage, `/api/cms/pages/${iaPage.id}`, {
      method: 'PATCH',
      params: { id: iaPage.id },
      body: { ...body, title: 'hijacked' },
    });
    const submit = await editor.call(
      submitPage,
      `/api/cms/pages/${iaPage.id}/submit`,
      { method: 'POST', params: { id: iaPage.id }, body },
    );
    const publish = await publisher.call(
      publishPage,
      `/api/cms/pages/${iaPage.id}/publish`,
      { method: 'POST', params: { id: iaPage.id }, body },
    );

    for (const result of [save, submit, publish]) {
      expect(result.status).toBe(404);
    }
    const unchanged = await read(cross, iaPage.id);
    expect(unchanged.json.page.title).toBe('Isolation: Internal Affairs draft');
    expect(unchanged.json.page.status).toBe('draft');
  });

  it('cannot list, mint or revoke its preview grants', async () => {
    const list = await reviewer.call(
      listPreviewGrants,
      `/api/cms/pages/${iaPage.id}/preview-grants`,
      { params: { id: iaPage.id } },
    );
    const mint = await editor.call(
      createPreviewGrant,
      `/api/cms/pages/${iaPage.id}/preview-grants`,
      { method: 'POST', params: { id: iaPage.id }, body: {} },
    );
    const revoke = await publisher.call(
      revokePreviewGrant,
      `/api/cms/preview-grants/${iaGrantId}`,
      { method: 'DELETE', params: { grantId: iaGrantId } },
    );

    for (const result of [list, mint, revoke]) {
      expect(result.status).toBe(404);
    }
    const grants = await cross.call(
      listPreviewGrants,
      `/api/cms/pages/${iaPage.id}/preview-grants`,
      { params: { id: iaPage.id } },
    );
    expect(grants.json.items).toEqual([
      expect.objectContaining({ id: iaGrantId, revokedAt: null }),
    ]);
  });

  it('cannot create a page for a proker of a department it does not belong to', async () => {
    const result = await editor.call(createPage, '/api/cms/pages', {
      method: 'POST',
      body: {
        prokerId: PROKERS.syukuranWisudawan.id,
        editionYear: await fixtures.freeYear(PROKERS.syukuranWisudawan.id),
        title: 'should not exist',
        pageType: 'event',
      },
    });
    // The proker is public reference data, so refusing it is not a leak.
    expect(result.status).toBe(403);
    expect(result.json.error.code).toBe('forbidden');
  });
});

/* -------------------------------------------- With a second membership */

describe('a member granted a second department', () => {
  it('reads drafts in both granted departments', async () => {
    expect((await read(cross, iaPage.id)).status).toBe(200);

    const rt = await createDraft(
      cross,
      PROKERS.bluecamp.id,
      'Isolation: Research Technology draft',
    );
    expect((await read(cross, rt.id)).status).toBe(200);

    const ids = await listedIds(cross);
    expect(ids).toEqual(expect.arrayContaining([iaPage.id, rt.id]));
  });

  it('still cannot reach a department it was not granted', async () => {
    expect((await read(cross, swPage.id)).status).toBe(404);
    expect(await listedIds(cross)).not.toContain(swPage.id);

    const save = await cross.call(savePage, `/api/cms/pages/${swPage.id}`, {
      method: 'PATCH',
      params: { id: swPage.id },
      body: { expectedUpdatedAt: swPage.updatedAt, title: 'hijacked' },
    });
    expect(save.status).toBe(404);
  });

  it('loses access as soon as the membership is deactivated', async () => {
    const member = await fixtures.createMember([
      { departmentId: DEPARTMENTS.internalAffairs.id, role: 'reviewer' },
    ]);
    const client = await signIn(login, member);
    expect((await read(client, iaPage.id)).status).toBe(200);

    const { json } = await directus(
      `/items/cms_department_memberships?filter[user][_eq]=${member.id}&fields=id`,
      { token: await directusToken(SEED_USERS.admin) },
    );
    await fixtures.patch('cms_department_memberships', json.data[0].id, {
      is_active: false,
    });

    // No CMS rights left at all: the session itself is refused.
    expect((await read(client, iaPage.id)).status).toBe(401);
  });
});

/* -------------------------------------- Directus, bypassing the app */

describe('calling Directus directly with the user’s own token', () => {
  let editorToken: string;
  let publisherToken: string;

  beforeAll(async () => {
    editorToken = await directusToken(SEED_USERS.editor);
    publisherToken = await directusToken(SEED_USERS.publisher);
  });

  it('cannot read another department’s draft', async () => {
    const result = await directus(`/items/cms_pages/${iaPage.id}`, {
      token: editorToken,
    });
    expect(result.status).toBe(403);
  });

  it('cannot update another department’s draft', async () => {
    const result = await directus(`/items/cms_pages/${iaPage.id}`, {
      method: 'PATCH',
      token: publisherToken,
      body: { status: 'published' },
    });
    expect(result.status).toBe(403);
  });

  it('an editor cannot set the live revision pointer, even in its own department', async () => {
    const own = await createDraft(
      editor,
      PROKERS.bluecamp.id,
      'Isolation: pointer bypass',
    );
    const grant = await editor.call(
      createPreviewGrant,
      `/api/cms/pages/${own.id}/preview-grants`,
      { method: 'POST', params: { id: own.id }, body: {} },
    );
    expect(grant.status).toBe(201);

    const result = await directus(`/items/cms_pages/${own.id}`, {
      method: 'PATCH',
      token: editorToken,
      body: { published_revision: grant.json.grant.revisionId },
    });
    expect(result.status).toBe(403);
    expect((await read(editor, own.id)).json.page.isLive).toBe(false);
  });
});
