/**
 * Route tests for GET …/revisions and POST …/revisions/:revId/restore (task B8).
 *
 * Handlers run through the real `defineCmsRoute` pipeline (response-schema
 * check in test mode). `requireSession` exercises the real session flow
 * against the in-memory Directus routing below.
 *
 * `jest.mock()` paths are relative: the SWC transform rewrites `@/` in imports
 * but not in mock specifiers.
 *
 * @jest-environment node
 */
import { POST as restore } from '@cms-page-routes/revisions/[revisionId]/restore/route';
import { GET as list } from '@cms-page-routes/revisions/route';

import { createBlock } from '@/lib/directus/blocks';
import { resetCmsEnvForTests } from '@/lib/directus/env';
import {
  CMS_ACCESS_COOKIE,
  resetSessionStateForTests,
} from '@/lib/directus/session';

jest.mock('server-only', () => ({}));
jest.mock('../../../../../lib/directus/logger', () => ({
  logError: jest.fn(),
  logWarn: jest.fn(),
  logInfo: jest.fn(),
}));

const mockJar = new Map<string, string>();
jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      mockJar.has(name) ? { name, value: mockJar.get(name) } : undefined,
    set: (name: string, value: string, options: { maxAge?: number } = {}) => {
      if (options.maxAge === 0) mockJar.delete(name);
      else mockJar.set(name, value);
    },
  }),
}));

/* ------------------------------------------------------------ Fixtures */

const SITE = 'http://localhost:3000';

function jwt(exp: number): string {
  const enc = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${enc({ alg: 'HS256' })}.${enc({ exp })}.sig`;
}
const AT = jwt(Math.floor(Date.now() / 1000) + 900);

const USER_ID = 'd0000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = 'd0000000-0000-4000-8000-000000000002';
const RT_DEPT = '7870e406-aaef-430e-8df8-1c7f8d2b3682';
const BLUECAMP = 'faf07ffb-76be-4a4f-b897-4e970dc99e00';
const PAGE_ID = '5f0a2f52-9c6e-4c31-9d47-1a2b3c4d5e02';
const LIVE_REV = '6a0b3c63-0d7f-4d42-8e58-2b3c4d5e6f03';
const OLD_REV = '6a0b3c63-0d7f-4d42-8e58-2b3c4d5e6f01';
const SIBLING_PAGE_ID = '5f0a2f52-9c6e-4c31-9d47-1a2b3c4d5e07';
const SIBLING_REV = '6a0b3c63-0d7f-4d42-8e58-2b3c4d5e6f07';

type Membership = { role: string; deptId: string; deptSlug: string };
let memberships: Membership[];
let isAdmin: boolean;
let currentRow: Record<string, unknown>;

function validHero(title: string) {
  const block = createBlock('hero');
  return { ...block, props: { ...block.props, title } };
}

const pageRow = (overrides: Record<string, unknown> = {}) => ({
  id: PAGE_ID,
  title: 'Bluecamp 2026',
  slug: 'bluecamp',
  page_type: 'event',
  status: 'published',
  department: { id: RT_DEPT, slug: 'research-and-technology' },
  proker: { id: BLUECAMP, slug: 'bluecamp' },
  edition_year: 2026,
  published_revision: LIVE_REV,
  published_at: '2026-11-10T08:00:00.000Z',
  date_created: '2026-11-01T08:00:00.000Z',
  date_updated: '2026-11-09T10:12:00.000Z',
  blocks: [validHero('Bluecamp 2026 (working copy)')],
  excerpt: null,
  featured_image: null,
  seo_title: null,
  seo_description: null,
  template: null,
  current_revision: LIVE_REV,
  ...overrides,
});

const reviewEvents = () => [
  {
    id: 2,
    action: 'approved',
    from_status: 'in_review',
    to_status: 'published',
    comment: null,
    actor: OTHER_USER_ID,
    date_created: '2026-11-10T08:00:00.000Z',
  },
];

const REVISION_ROWS: Array<Record<string, unknown>> = [
  {
    id: LIVE_REV,
    page: PAGE_ID,
    revision_number: 3,
    title: 'Bluecamp 2026',
    author: OTHER_USER_ID,
    change_note: 'rilis kedua',
    date_created: '2026-11-10T08:00:00.000Z',
    blocks: [validHero('Bluecamp 2026 (live)')],
  },
  {
    id: OLD_REV,
    page: PAGE_ID,
    revision_number: 1,
    title: 'Bluecamp 2026',
    author: USER_ID,
    change_note: 'rilis pertama',
    date_created: '2026-11-05T08:00:00.000Z',
    blocks: [validHero('Bluecamp (edisi lama)')],
  },
];

// Same department, different page: readable under the department policy.
const SIBLING_REVISION_ROW: Record<string, unknown> = {
  id: SIBLING_REV,
  page: SIBLING_PAGE_ID,
  revision_number: 2,
  title: 'Halaman lain',
  author: USER_ID,
  change_note: null,
  date_created: '2026-11-06T08:00:00.000Z',
  blocks: [validHero('Konten halaman lain')],
};

/* ------------------------------------------------------- Fetch routing */

/**
 * ISO timestamp → microseconds since epoch. Postgres keeps microseconds, which
 * `Date` would drop, so the digits after the milliseconds are added back.
 */
function micros(value: string): number {
  const match = /^(.*\.\d{3})(\d*)Z$/.exec(value);
  if (!match) return Date.parse(value) * 1000;
  const extra = (match[2] + '000').slice(0, 3);
  return Date.parse(`${match[1]}Z`) * 1000 + Number(extra);
}

/** Evaluates the subset of Directus filter operators `restoreRevision` sends. */
function matches(row: Record<string, unknown>, filter: unknown): boolean {
  const f = filter as Record<string, unknown>;
  if (Array.isArray(f._and)) return f._and.every((x) => matches(row, x));
  if (Array.isArray(f._or)) return f._or.some((x) => matches(row, x));
  return Object.entries(f).every(([field, ops]) => {
    const value = row[field];
    return Object.entries(ops as Record<string, unknown>).every(([op, arg]) => {
      if (op === '_null') return (value === null) === arg;
      if (op === '_eq') return value === arg;
      if (value === null || typeof value !== 'string') return false;
      if (op === '_gte') return micros(value) >= micros(String(arg));
      if (op === '_lt') return micros(value) < micros(String(arg));
      throw new Error(`unsupported filter operator: ${op}`);
    });
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type Call = { key: string; url: URL; init: RequestInit; auth?: string };
type Handler = (call: Call) => Response;
let routes: Record<string, Handler>;
let fetchCalls: Call[];

const fetchMock = jest.fn(async (input: string, init: RequestInit = {}) => {
  const url = new URL(input);
  const key = `${init.method ?? 'GET'} ${url.pathname}`;
  const headers = (init.headers ?? {}) as Record<string, string>;
  const call = {
    key,
    url,
    init,
    auth: headers.Authorization?.replace(/^Bearer /, ''),
  };
  fetchCalls.push(call);
  const handler = routes[key];
  if (!handler) throw new Error(`unexpected fetch: ${key}`);
  return handler(call);
});

const callsTo = (key: string) => fetchCalls.filter((c) => c.key === key);
const pagePatchCalls = () => callsTo('PATCH /items/cms_pages');
const patchData = () =>
  (
    JSON.parse(String(pagePatchCalls()[0]?.init.body)) as {
      data: Record<string, unknown>;
    }
  ).data;

function defaultRoutes(): Record<string, Handler> {
  return {
    'GET /users/me': () =>
      json({
        data: {
          id: USER_ID,
          email: 'editor@example.com',
          first_name: 'Local',
          last_name: 'Editor',
        },
      }),
    'GET /policies/me/globals': () => json({ data: { admin_access: isAdmin } }),
    'GET /items/cms_department_memberships': () =>
      json({
        data: memberships.map((m) => ({
          membership_role: m.role,
          department: { id: m.deptId, slug: m.deptSlug },
        })),
      }),
    [`GET /items/cms_pages/${PAGE_ID}`]: () => json({ data: currentRow }),
    'GET /items/cms_review_events': () =>
      json({ data: [...reviewEvents()].sort((a, b) => b.id - a.id) }),
    'GET /items/cms_page_revisions': () =>
      json({
        // Simulates the `-revision_number` sort Directus applies.
        data: [...REVISION_ROWS].sort(
          (a, b) => Number(b.revision_number) - Number(a.revision_number),
        ),
      }),
    [`GET /items/cms_page_revisions/${LIVE_REV}`]: () =>
      json({ data: REVISION_ROWS[0] }),
    [`GET /items/cms_page_revisions/${OLD_REV}`]: () =>
      json({ data: REVISION_ROWS[1] }),
    [`GET /items/cms_page_revisions/${SIBLING_REV}`]: () =>
      json({ data: SIBLING_REVISION_ROW }),
    // Update by query: only a row that still matches the filter is written.
    'PATCH /items/cms_pages': (call) => {
      const { query, data } = JSON.parse(String(call.init.body)) as {
        query: { filter: unknown };
        data: Record<string, unknown>;
      };
      if (!matches(currentRow, query.filter)) return json({ data: [] });
      currentRow = {
        ...currentRow,
        ...data,
        date_updated: '2026-11-11T08:00:00.000Z',
      };
      return json({ data: [{ id: PAGE_ID }] });
    },
  };
}

/* ------------------------------------------------------------ Requests */

const UPDATED_AT = '2026-11-09T10:12:00.000Z';

const listRequest = (id: string) =>
  list(new Request(`${SITE}/api/cms/pages/${id}/revisions`), {
    params: Promise.resolve({ id }),
  });

const restoreRequest = (id: string, revisionId: string, body?: unknown) =>
  restore(
    new Request(`${SITE}/api/cms/pages/${id}/revisions/${revisionId}/restore`, {
      method: 'POST',
      headers: { origin: SITE, 'content-type': 'application/json' },
      body: JSON.stringify(body ?? { expectedUpdatedAt: UPDATED_AT }),
    }),
    { params: Promise.resolve({ id, revisionId }) },
  );

beforeEach(() => {
  process.env.DIRECTUS_URL = 'https://directus.test';
  process.env.DIRECTUS_READ_TOKEN = 'read-token';
  process.env.CMS_REVALIDATE_SECRET = 'secret';
  process.env.CMS_EDITING_ENABLED = 'true';
  resetCmsEnvForTests();
  resetSessionStateForTests();

  mockJar.clear();
  mockJar.set(CMS_ACCESS_COOKIE, AT);
  isAdmin = false;
  memberships = [
    { role: 'editor', deptId: RT_DEPT, deptSlug: 'research-and-technology' },
  ];
  currentRow = pageRow();
  routes = defaultRoutes();
  fetchCalls = [];
  fetchMock.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  jest.restoreAllMocks();
});

/* ---------------------------------------------------------------- List */

describe('GET /api/cms/pages/:id/revisions', () => {
  it('lists snapshots newest first and marks the live one', async () => {
    const res = await listRequest(PAGE_ID);

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: Array<{
        id: string;
        revisionNumber: number;
        isPublished: boolean;
        authorName: string;
      }>;
    };

    expect(body.items.map((r) => r.revisionNumber)).toEqual([3, 1]);
    expect(body.items[0]).toEqual(
      expect.objectContaining({ id: LIVE_REV, isPublished: true }),
    );
    expect(body.items[1]).toEqual(
      expect.objectContaining({ id: OLD_REV, isPublished: false }),
    );
    // The user's own revision shows their real name; others are anonymised.
    expect(body.items[1]?.authorName).toBe('Local Editor');
    expect(body.items[0]?.authorName).toBe('Anggota CMS');
  });

  it('hides a page outside the department as 404', async () => {
    routes = {
      ...defaultRoutes(),
      [`GET /items/cms_pages/${PAGE_ID}`]: () =>
        json(
          {
            errors: [
              { message: 'no access', extensions: { code: 'FORBIDDEN' } },
            ],
          },
          403,
        ),
    };

    const res = await listRequest(PAGE_ID);
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(404);
    expect(body.error.code).toBe('not_found');
  });

  it('lets an editor (not just publisher) read the history', async () => {
    memberships = [
      { role: 'editor', deptId: RT_DEPT, deptSlug: 'research-and-technology' },
    ];

    const res = await listRequest(PAGE_ID);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: unknown[] };
    expect(body.items).toHaveLength(2);
  });
});

/* ------------------------------------------------------------- Restore */

describe('POST /api/cms/pages/:id/revisions/:revisionId/restore', () => {
  it('copies the snapshot into the working copy as a draft without touching the live pointer', async () => {
    const res = await restoreRequest(PAGE_ID, OLD_REV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      page: {
        status: string;
        blocks: Array<{ props: { title: string } }>;
        publishedRevisionId: string | null;
        isLive: boolean;
      };
    };

    // Working copy now carries the restored content…
    expect(body.page.blocks[0]?.props.title).toBe('Bluecamp (edisi lama)');
    // …as a draft (nextStatus('restore')), so it can be submitted again…
    expect(body.page.status).toBe('draft');
    // …while the live page is untouched (C8: never publishes).
    expect(body.page.isLive).toBe(true);
    expect(body.page.publishedRevisionId).toBe(LIVE_REV);

    const patch = patchData() as {
      blocks?: Array<{ props: { title: string } }>;
      status?: unknown;
    };
    // createBlock mints a fresh id per call, so compare content, not identity.
    expect(patch.blocks?.map((b) => b.props.title)).toEqual([
      'Bluecamp (edisi lama)',
    ]);
    expect(patch.status).toBe('draft');
    expect(patch).not.toHaveProperty('published_revision');
    // Restore writes no review event.
    expect(callsTo('POST /items/cms_review_events')).toHaveLength(0);
  });

  it('moves an archived page back to draft', async () => {
    currentRow = pageRow({ status: 'archived', published_revision: null });

    const res = await restoreRequest(PAGE_ID, OLD_REV);
    const body = (await res.json()) as { page: { status: string } };

    expect(res.status).toBe(200);
    expect(body.page.status).toBe('draft');
    expect(patchData().status).toBe('draft');
  });

  it('leaves the status field out when the page is already a draft', async () => {
    currentRow = pageRow({ status: 'draft' });

    const res = await restoreRequest(PAGE_ID, OLD_REV);

    expect(res.status).toBe(200);
    expect(patchData()).not.toHaveProperty('status');
  });

  it('rejects a stale expectedUpdatedAt with 409 stale_write', async () => {
    const res = await restoreRequest(PAGE_ID, OLD_REV, {
      expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
    });
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.error.code).toBe('stale_write');
    expect(pagePatchCalls()).toHaveLength(0);
  });

  it('does not overwrite a save that lands between the read and the write', async () => {
    const base = defaultRoutes();
    routes = {
      ...base,
      // A concurrent save bumps date_updated after assertFresh passed.
      [`GET /items/cms_page_revisions/${OLD_REV}`]: (call) => {
        currentRow = {
          ...currentRow,
          date_updated: '2026-11-10T09:00:00.000Z',
        };
        return base[`GET /items/cms_page_revisions/${OLD_REV}`]!(call);
      },
    };

    const res = await restoreRequest(PAGE_ID, OLD_REV);
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.error.code).toBe('stale_write');
    expect(pagePatchCalls()).toHaveLength(1);
    const blocks = currentRow.blocks as Array<{ props: { title: string } }>;
    expect(blocks.map((b) => b.props.title)).toEqual([
      'Bluecamp 2026 (working copy)',
    ]);
  });

  it('rejects a readable revision of another page as 404', async () => {
    const res = await restoreRequest(PAGE_ID, SIBLING_REV);
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(404);
    expect(body.error.code).toBe('not_found');
    expect(pagePatchCalls()).toHaveLength(0);
  });

  it('rejects a reviewer with 403 forbidden', async () => {
    memberships = [
      {
        role: 'reviewer',
        deptId: RT_DEPT,
        deptSlug: 'research-and-technology',
      },
    ];

    const res = await restoreRequest(PAGE_ID, OLD_REV);
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(403);
    expect(body.error.code).toBe('forbidden');
    expect(pagePatchCalls()).toHaveLength(0);
  });

  it('rejects restore of an in_review page, even for an admin', async () => {
    isAdmin = true;
    memberships = [];
    currentRow = pageRow({ status: 'in_review' });

    const res = await restoreRequest(PAGE_ID, OLD_REV);
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.error.code).toBe('invalid_transition');
    expect(pagePatchCalls()).toHaveLength(0);
  });

  it('hides a revision Directus does not let us read as 404', async () => {
    routes = {
      ...defaultRoutes(),
      [`GET /items/cms_page_revisions/${OLD_REV}`]: () =>
        json(
          {
            errors: [
              { message: 'no access', extensions: { code: 'FORBIDDEN' } },
            ],
          },
          403,
        ),
    };

    const res = await restoreRequest(PAGE_ID, OLD_REV);
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(404);
    expect(body.error.code).toBe('not_found');
    expect(pagePatchCalls()).toHaveLength(0);
  });

  it('rejects restore onto a hidden page with 404', async () => {
    routes = {
      ...defaultRoutes(),
      [`GET /items/cms_pages/${PAGE_ID}`]: () =>
        json(
          {
            errors: [
              { message: 'no access', extensions: { code: 'FORBIDDEN' } },
            ],
          },
          403,
        ),
    };

    const res = await restoreRequest(PAGE_ID, OLD_REV);
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(404);
    expect(body.error.code).toBe('not_found');
  });

  it('maps a Directus policy rejection to 409 invalid_transition', async () => {
    routes = {
      ...defaultRoutes(),
      'PATCH /items/cms_pages': () =>
        json(
          {
            errors: [
              {
                message: 'forbidden by policy',
                extensions: { code: 'FORBIDDEN' },
              },
            ],
          },
          403,
        ),
    };

    const res = await restoreRequest(PAGE_ID, OLD_REV);
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.error.code).toBe('invalid_transition');
  });
});
