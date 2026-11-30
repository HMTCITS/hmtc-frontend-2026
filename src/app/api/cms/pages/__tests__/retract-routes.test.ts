/**
 * Route tests for POST /api/cms/pages/:id/{unpublish,archive} (task B7).
 *
 * Handlers run through the real `defineCmsRoute` pipeline (Origin check, body
 * validation, response-schema check in test mode). `requireSession` exercises
 * the real session flow against the in-memory Directus routing below.
 *
 * `jest.mock()` paths are relative: the SWC transform rewrites `@/` in imports
 * but not in mock specifiers.
 *
 * @jest-environment node
 */
import { POST as archive } from '@cms-page-routes/archive/route';
import { POST as unpublish } from '@cms-page-routes/unpublish/route';
import { revalidateTag } from 'next/cache';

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

jest.mock('next/cache', () => ({ revalidateTag: jest.fn() }));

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
const REV_ID = '6a0b3c63-0d7f-4d42-8e58-2b3c4d5e6f03';

type Membership = { role: string; deptId: string; deptSlug: string };
let memberships: Membership[];
let isAdmin: boolean;
let currentRow: Record<string, unknown>;

function validHero() {
  const block = createBlock('hero');
  return { ...block, props: { ...block.props, title: 'Bluecamp 2026' } };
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
  published_revision: REV_ID,
  published_at: '2026-11-10T08:00:00.000Z',
  date_created: '2026-11-01T08:00:00.000Z',
  date_updated: '2026-11-09T10:12:00.000Z',
  blocks: [validHero()],
  excerpt: null,
  featured_image: null,
  seo_title: null,
  seo_description: null,
  template: null,
  current_revision: REV_ID,
  ...overrides,
});

let postedEvents: Array<Record<string, unknown>> = [];
const reviewEvents = () =>
  [
    ...postedEvents,
    ...([
      {
        id: 2,
        action: 'approved',
        from_status: 'in_review',
        to_status: 'published',
        comment: null,
        actor: OTHER_USER_ID,
        date_created: '2026-11-10T08:00:00.000Z',
      },
    ] as Array<Record<string, unknown>>),
  ].map((row) => ({
    id: row.id as number,
    action: row.action as string,
    from_status: row.from_status as string | null,
    to_status: row.to_status as string | null,
    comment: (row.comment as string | null) ?? null,
    actor: row.actor as string | null,
    date_created: row.date_created as string,
  }));

/* ------------------------------------------------------- Fetch routing */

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
const patchCalls = () => callsTo(`PATCH /items/cms_pages/${PAGE_ID}`);
const eventCalls = () => callsTo('POST /items/cms_review_events');

function defaultRoutes(): Record<string, Handler> {
  return {
    'GET /users/me': () =>
      json({
        data: {
          id: USER_ID,
          email: 'publisher@example.com',
          first_name: 'Local',
          last_name: 'Publisher',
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
    // Simulates the `-date_created,-id` sort Directus applies.
    'GET /items/cms_review_events': () =>
      json({
        data: [...reviewEvents()].sort((a, b) => b.id - a.id),
      }),
    [`PATCH /items/cms_pages/${PAGE_ID}`]: (call) => {
      const body = JSON.parse(String(call.init.body)) as { status?: string };
      currentRow = {
        ...currentRow,
        status: body.status,
        published_revision: null,
        published_at: null,
        date_updated: '2026-11-11T08:00:00.000Z',
      };
      return json({ data: { id: PAGE_ID, status: body.status } });
    },
    'POST /items/cms_review_events': (call) => {
      const body = JSON.parse(String(call.init.body)) as Record<
        string,
        unknown
      >;
      postedEvents.push({
        id: 100 + postedEvents.length,
        action: body.action,
        from_status: body.from_status,
        to_status: body.to_status,
        comment: body.comment ?? null,
        // the $CURRENT_USER preset fills actor server-side (payload has none)
        actor: USER_ID,
        date_created: '2026-11-11T08:00:00.000Z',
      });
      return json({ data: { id: 100 + postedEvents.length - 1 } });
    },
  };
}

/* ------------------------------------------------------------ Requests */

const UPDATED_AT = '2026-11-09T10:12:00.000Z';

const unpublishRequest = (id: string, body: unknown) =>
  unpublish(
    new Request(`${SITE}/api/cms/pages/${id}/unpublish`, {
      method: 'POST',
      headers: { origin: SITE, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

const archiveRequest = (id: string, body: unknown) =>
  archive(
    new Request(`${SITE}/api/cms/pages/${id}/archive`, {
      method: 'POST',
      headers: { origin: SITE, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

const PUBLIC_TAGS = [
  'cms:page:research-and-technology/bluecamp/2026',
  `cms:page-id:${PAGE_ID}`,
  'cms:routes',
];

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
    {
      role: 'publisher',
      deptId: RT_DEPT,
      deptSlug: 'research-and-technology',
    },
  ];
  currentRow = pageRow();
  postedEvents = [];
  routes = defaultRoutes();
  fetchCalls = [];
  fetchMock.mockClear();
  jest.mocked(revalidateTag).mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  jest.restoreAllMocks();
});

/* ------------------------------------------------------------ Unpublish */

describe('POST /api/cms/pages/:id/unpublish', () => {
  it('clears the live pointer, sets status to draft, and writes the event', async () => {
    const res = await unpublishRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      page: {
        status: string;
        isLive: boolean;
        publishedRevisionId: string | null;
        history: Array<{
          action: string;
          fromStatus: string | null;
          toStatus: string;
        }>;
      };
    };

    expect(body.page.status).toBe('draft');
    expect(body.page.isLive).toBe(false);
    expect(body.page.publishedRevisionId).toBeNull();
    expect(body.page.history[0]).toEqual(
      expect.objectContaining({
        action: 'unpublished',
        fromStatus: 'published',
        toStatus: 'draft',
      }),
    );

    const patch = JSON.parse(String(patchCalls()[0]?.init.body)) as Record<
      string,
      unknown
    >;
    expect(patch).toEqual({
      published_revision: null,
      published_at: null,
      published_by: null,
      status: 'draft',
    });

    const event = JSON.parse(String(eventCalls()[0]?.init.body)) as Record<
      string,
      unknown
    >;
    expect(event).toEqual(
      expect.objectContaining({
        page: PAGE_ID,
        action: 'unpublished',
        from_status: 'published',
        to_status: 'draft',
        comment: null,
      }),
    );
    expect(event.actor).toBeUndefined();
  });

  it('revalidates the page tags and cms:routes', async () => {
    await unpublishRequest(PAGE_ID, { expectedUpdatedAt: UPDATED_AT });

    for (const tag of PUBLIC_TAGS) {
      expect(revalidateTag).toHaveBeenCalledWith(tag, { expire: 0 });
    }
  });

  it('keeps the working copy blocks (only the pointer is cleared)', async () => {
    const res = await unpublishRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
    });
    const body = (await res.json()) as { page: { blocks: unknown[] } };

    expect(body.page.blocks).toHaveLength(1); // hero intact
  });

  it('rejects an editor with 403', async () => {
    memberships = [
      { role: 'editor', deptId: RT_DEPT, deptSlug: 'research-and-technology' },
    ];

    const res = await unpublishRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
    });
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(403);
    expect(body.error.code).toBe('forbidden');
    expect(patchCalls()).toHaveLength(0);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('rejects unpublishing a page that is not live with 409', async () => {
    currentRow = pageRow({ published_revision: null, published_at: null });

    const res = await unpublishRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
    });
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.error.code).toBe('invalid_transition');
    expect(patchCalls()).toHaveLength(0);
  });

  it('rejects a stale expectedUpdatedAt with 409 stale_write', async () => {
    const res = await unpublishRequest(PAGE_ID, {
      expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
    });
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.error.code).toBe('stale_write');
    expect(patchCalls()).toHaveLength(0);
  });

  it('maps a Directus policy rejection to 409 invalid_transition', async () => {
    routes = {
      ...defaultRoutes(),
      [`PATCH /items/cms_pages/${PAGE_ID}`]: () =>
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

    const res = await unpublishRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
    });
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.error.code).toBe('invalid_transition');
  });

  it('succeeds even when the event write fails (logged, not fatal)', async () => {
    routes = {
      ...defaultRoutes(),
      'POST /items/cms_review_events': () =>
        json(
          { errors: [{ message: 'x', extensions: { code: 'FORBIDDEN' } }] },
          403,
        ),
    };

    const res = await unpublishRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
    });

    expect(res.status).toBe(200);
    for (const tag of PUBLIC_TAGS) {
      expect(revalidateTag).toHaveBeenCalledWith(tag, { expire: 0 });
    }
  });
});

/* ------------------------------------------------------------- Archive */

describe('POST /api/cms/pages/:id/archive', () => {
  it('archives an unpublished page and writes the archived event', async () => {
    currentRow = pageRow({
      status: 'draft',
      published_revision: null,
      published_at: null,
    });

    const res = await archiveRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
      comment: 'edisi berakhir',
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      page: {
        status: string;
        history: Array<{ action: string; comment: string | null }>;
      };
    };

    expect(body.page.status).toBe('archived');
    expect(body.page.history[0]).toEqual(
      expect.objectContaining({
        action: 'archived',
        fromStatus: 'draft',
        toStatus: 'archived',
        comment: 'edisi berakhir',
      }),
    );

    for (const tag of PUBLIC_TAGS) {
      expect(revalidateTag).toHaveBeenCalledWith(tag, { expire: 0 });
    }
  });

  it('archives a live page: retracts and archives in one PATCH', async () => {
    const res = await archiveRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
    });

    expect(res.status).toBe(200);
    const patch = JSON.parse(String(patchCalls()[0]?.init.body)) as Record<
      string,
      unknown
    >;
    expect(patch.published_revision).toBeNull();
    expect(patch.status).toBe('archived');

    const event = JSON.parse(String(eventCalls()[0]?.init.body)) as Record<
      string,
      unknown
    >;
    expect(event.action).toBe('archived');
    expect(event.from_status).toBe('published');
    expect(event.to_status).toBe('archived');
  });

  it('rejects an editor with 403', async () => {
    memberships = [
      { role: 'editor', deptId: RT_DEPT, deptSlug: 'research-and-technology' },
    ];

    const res = await archiveRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
    });
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(403);
    expect(body.error.code).toBe('forbidden');
    expect(patchCalls()).toHaveLength(0);
  });

  it('rejects a stale expectedUpdatedAt with 409 stale_write', async () => {
    const res = await archiveRequest(PAGE_ID, {
      expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
    });
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.error.code).toBe('stale_write');
  });

  it('hides a page outside the publisher department as 404', async () => {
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

    const res = await archiveRequest(PAGE_ID, {
      expectedUpdatedAt: UPDATED_AT,
    });
    const body = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(404);
    expect(body.error.code).toBe('not_found');
  });
});
