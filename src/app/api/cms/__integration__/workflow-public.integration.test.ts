/**
 * Spec §12 — workflow authorization and public visibility.
 *
 *  - A submitter cannot publish their own submission, even as an admin and
 *    even by calling the publish route directly.
 *  - Only the publisher role publishes; editors and reviewers are refused.
 *  - The public sees only the published revision: drafts and in-review pages
 *    are never returned, editing a live page changes nothing until it is
 *    republished, and an unpublished or archived page is gone (the route
 *    turns `null` into a real 404).
 *  - Publishing and unpublishing invalidate the page's cache tags.
 *
 * Real Route Handlers against a real local Directus; see `harness.ts`.
 */
import { revalidateTag } from 'next/cache';

import { POST as login } from '@/app/api/cms/auth/login/route';
import { POST as archivePage } from '@/app/api/cms/pages/[id]/archive/route';
import { POST as publishPage } from '@/app/api/cms/pages/[id]/publish/route';
import {
  GET as getPage,
  PATCH as savePage,
} from '@/app/api/cms/pages/[id]/route';
import { POST as submitPage } from '@/app/api/cms/pages/[id]/submit/route';
import { POST as unpublishPage } from '@/app/api/cms/pages/[id]/unpublish/route';
import { POST as createPage } from '@/app/api/cms/pages/route';
import { cmsTags } from '@/lib/cms/cache-tags';
import type { Block } from '@/lib/directus/blocks';
import {
  getPublishedPage,
  listPublishedRoutes,
} from '@/lib/directus/public-pages';

import {
  assertDirectusUp,
  type CmsClient,
  DEPARTMENTS,
  directus,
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

const DEPT = DEPARTMENTS.researchTechnology.slug;
const PROKER = PROKERS.bluecamp;

const fixtures = new Fixtures();
let editor: CmsClient;
let reviewer: CmsClient;
let publisher: CmsClient;
let admin: CmsClient;

type PageRef = { id: string; editionYear: number };

beforeAll(async () => {
  await assertDirectusUp();
  await fixtures.init();
  resetAppState();
  editor = await signIn(login, SEED_USERS.editor);
  reviewer = await signIn(login, SEED_USERS.reviewer);
  publisher = await signIn(login, SEED_USERS.publisher);
  admin = await signIn(login, SEED_USERS.admin);
});

afterAll(() => fixtures.cleanup());

beforeEach(() => {
  resetAppState();
  (revalidateTag as jest.Mock).mockClear();
});

/* -------------------------------------------------------------- Steps */

async function detail(client: CmsClient, id: string) {
  const result = await client.call(getPage, `/api/cms/pages/${id}`, {
    params: { id },
  });
  expect(result.status).toBe(200);
  return result.json.page;
}

/** A draft whose hero carries `heroTitle`, valid for publishing. */
async function createDraft(
  client: CmsClient,
  heroTitle: string,
): Promise<PageRef> {
  const editionYear = await fixtures.freeYear(PROKER.id);
  const created = await client.call(createPage, '/api/cms/pages', {
    method: 'POST',
    body: {
      prokerId: PROKER.id,
      editionYear,
      title: `Workflow ${editionYear}`,
      pageType: 'event',
    },
  });
  expect(created.status).toBe(201);
  const page = { id: fixtures.track(created.json.page.id), editionYear };
  await setHeroTitle(client, page.id, heroTitle);
  return page;
}

async function setHeroTitle(client: CmsClient, id: string, title: string) {
  const current = await detail(client, id);
  const blocks = current.blocks.map(
    (block: { type: string; props: Record<string, unknown> }) =>
      block.type === 'hero'
        ? { ...block, props: { ...block.props, title } }
        : block,
  );
  const saved = await client.call(savePage, `/api/cms/pages/${id}`, {
    method: 'PATCH',
    params: { id },
    body: { expectedUpdatedAt: current.updatedAt, blocks },
  });
  expect(saved.status).toBe(200);
}

async function transition(
  client: CmsClient,
  handler: typeof submitPage,
  action: string,
  id: string,
) {
  const { updatedAt } = await detail(admin, id);
  return client.call(handler, `/api/cms/pages/${id}/${action}`, {
    method: 'POST',
    params: { id },
    body: { expectedUpdatedAt: updatedAt },
  });
}

const submit = (client: CmsClient, id: string) =>
  transition(client, submitPage, 'submit', id);
const publish = (client: CmsClient, id: string) =>
  transition(client, publishPage, 'publish', id);
const unpublish = (client: CmsClient, id: string) =>
  transition(client, unpublishPage, 'unpublish', id);
const archive = (client: CmsClient, id: string) =>
  transition(client, archivePage, 'archive', id);

/** What a public visitor gets for the page's year URL. */
const publicPage = (page: PageRef) =>
  getPublishedPage(DEPT, PROKER.slug, page.editionYear);

const heroTitle = (blocks: readonly Block[]): string | undefined => {
  const hero = blocks.find((block) => block.type === 'hero');
  return hero?.type === 'hero' ? hero.props.title : undefined;
};

/* ------------------------------------------------------ Self-approval */

describe('self-approval', () => {
  it('is refused on a direct publish request, even for an admin', async () => {
    const page = await createDraft(admin, 'Self-approval');
    expect((await submit(admin, page.id)).status).toBe(200);

    const result = await publish(admin, page.id);

    expect(result.status).toBe(403);
    expect(result.json.error.code).toBe('self_approval');
    const after = await detail(admin, page.id);
    expect(after.status).toBe('in_review');
    expect(after.isLive).toBe(false);
    expect(await publicPage(page)).toBeNull();
  });

  it('does not block another publisher from publishing an admin’s submission', async () => {
    const page = await createDraft(admin, 'Admin submission');
    expect((await submit(admin, page.id)).status).toBe(200);

    // The refusal is about who submitted, not about the page.
    const result = await publish(publisher, page.id);
    expect(result.status).toBe(200);
    expect(result.json.page.isLive).toBe(true);
  });

  it('only the publisher role may publish', async () => {
    const page = await createDraft(editor, 'Roles');
    expect((await submit(editor, page.id)).status).toBe(200);

    for (const client of [editor, reviewer]) {
      const result = await publish(client, page.id);
      expect(result.status).toBe(403);
      expect(result.json.error.code).toBe('forbidden');
    }
    expect((await detail(admin, page.id)).status).toBe('in_review');
  });
});

/* ------------------------------------------------- Public visibility */

describe('public visibility', () => {
  it('drafts and in-review pages are never returned', async () => {
    const page = await createDraft(editor, 'Never public');
    expect(await publicPage(page)).toBeNull();

    expect((await submit(editor, page.id)).status).toBe(200);
    expect(await publicPage(page)).toBeNull();

    const routes = await listPublishedRoutes();
    expect(routes.map((route) => route.editionYear)).not.toContain(
      page.editionYear,
    );

    // The public reader token itself cannot see the row either.
    const direct = await directus(
      `/items/cms_pages?filter[id][_eq]=${page.id}&fields=id`,
      { token: READER_TOKEN },
    );
    expect(direct.status).toBe(200);
    expect(direct.json.data).toEqual([]);
  });

  it('serves the published revision, and an edit stays private until republished', async () => {
    const page = await createDraft(editor, 'Revision one');
    expect((await submit(editor, page.id)).status).toBe(200);
    const published = await publish(publisher, page.id);
    expect(published.status).toBe(200);
    const firstRevision = published.json.page.publishedRevisionId;

    const live = await publicPage(page);
    expect(live).not.toBeNull();
    expect(live?.revisionId).toBe(firstRevision);
    expect(heroTitle(live!.blocks)).toBe('Revision one');
    expect(revalidateTag).toHaveBeenCalledWith(
      cmsTags.page(DEPT, PROKER.slug, page.editionYear),
      expect.anything(),
    );

    // Editing the live page: the working copy changes, the public does not.
    await setHeroTitle(editor, page.id, 'Revision two (draft)');
    const working = await detail(editor, page.id);
    expect(working.status).toBe('draft');
    expect(working.isLive).toBe(true);
    const stillLive = await publicPage(page);
    expect(stillLive?.revisionId).toBe(firstRevision);
    expect(heroTitle(stillLive!.blocks)).toBe('Revision one');

    // Republishing switches the public page to the new revision.
    expect((await submit(editor, page.id)).status).toBe(200);
    const republished = await publish(publisher, page.id);
    expect(republished.status).toBe(200);
    const next = await publicPage(page);
    expect(next?.revisionId).toBe(republished.json.page.publishedRevisionId);
    expect(next?.revisionId).not.toBe(firstRevision);
    expect(heroTitle(next!.blocks)).toBe('Revision two (draft)');
  });

  it('an unpublished page is gone from the public, and its cache is dropped', async () => {
    const page = await createDraft(editor, 'Unpublish me');
    expect((await submit(editor, page.id)).status).toBe(200);
    expect((await publish(publisher, page.id)).status).toBe(200);
    expect(await publicPage(page)).not.toBeNull();
    (revalidateTag as jest.Mock).mockClear();

    const result = await unpublish(publisher, page.id);

    expect(result.status).toBe(200);
    expect(result.json.page.isLive).toBe(false);
    expect(await publicPage(page)).toBeNull();
    const routes = await listPublishedRoutes();
    expect(routes.map((route) => route.editionYear)).not.toContain(
      page.editionYear,
    );
    expect(revalidateTag).toHaveBeenCalledWith(
      cmsTags.page(DEPT, PROKER.slug, page.editionYear),
      expect.anything(),
    );
  });

  it('an archived page is gone from the public', async () => {
    const page = await createDraft(editor, 'Archive me');
    expect((await submit(editor, page.id)).status).toBe(200);
    expect((await publish(publisher, page.id)).status).toBe(200);

    expect((await archive(publisher, page.id)).status).toBe(200);

    expect(await publicPage(page)).toBeNull();
    expect((await detail(admin, page.id)).status).toBe('archived');
  });

  it('a year without a page is a miss, not another year’s page', async () => {
    const page = await createDraft(editor, 'Only this year');
    expect((await submit(editor, page.id)).status).toBe(200);
    expect((await publish(publisher, page.id)).status).toBe(200);

    const otherYear = await fixtures.freeYear(PROKER.id);
    expect(otherYear).not.toBe(page.editionYear);
    expect(await getPublishedPage(DEPT, PROKER.slug, otherYear)).toBeNull();
    expect(
      (await getPublishedPage(DEPT, PROKER.slug, page.editionYear))
        ?.editionYear,
    ).toBe(page.editionYear);
  });
});
