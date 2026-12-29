/**
 * Shared harness for the CMS acceptance tests (spec §12, issue #232).
 *
 * The tests call the real Route Handlers in-process, and those handlers talk to
 * a real local Directus (`pnpm directus:setup`) with its real access policies.
 * Only what needs a running Next.js server is replaced:
 *
 *  - `next/headers` → one cookie jar per signed-in client (`CmsClient`);
 *  - `next/cache`   → a `revalidateTag` spy;
 *  - `server-only`  → nothing.
 *
 * Each test file declares those mocks itself (`jest.mock` is hoisted per
 * file) and points them at the factories in `next-mocks.ts`.
 *
 * Fixtures (extra users, memberships, pages) are created with the local admin
 * account straight through Directus, tracked, and removed in `cleanup()`. The
 * seed data is never modified.
 */
import { randomUUID } from 'node:crypto';

import { resetCmsEnvForTests } from '@/lib/directus/env';
import { resetRateLimitsForTests } from '@/lib/directus/rate-limit';
import {
  CMS_ACCESS_COOKIE,
  CMS_REFRESH_COOKIE,
  resetSessionStateForTests,
} from '@/lib/directus/session';

import { setActiveCookieJar } from './next-mocks';

/* ------------------------------------------------------------------ Env */

export const SITE = 'http://localhost:3000';
export const DIRECTUS_URL = (
  process.env.DIRECTUS_URL ?? 'http://localhost:8055'
).replace(/\/+$/, '');
export const READER_TOKEN =
  process.env.DIRECTUS_READ_TOKEN ?? 'local-nextjs-reader-token';

/** Call in `beforeEach`: fresh env parse, session state and rate limits. */
export function resetAppState(): void {
  process.env.DIRECTUS_URL = DIRECTUS_URL;
  process.env.DIRECTUS_READ_TOKEN = READER_TOKEN;
  process.env.CMS_REVALIDATE_SECRET = 'integration-revalidate-secret';
  process.env.CMS_EDITING_ENABLED = 'true';
  resetCmsEnvForTests();
  resetSessionStateForTests();
  resetRateLimitsForTests();
}

/** Fails (does not skip) when Directus is down, so CI cannot pass by accident. */
export async function assertDirectusUp(): Promise<void> {
  let health: Response;
  try {
    health = await fetch(`${DIRECTUS_URL}/server/health`);
  } catch (error) {
    throw new Error(
      `Directus is not reachable at ${DIRECTUS_URL}. Run \`pnpm directus:setup\` first. (${String(error)})`,
    );
  }
  if (!health.ok) {
    throw new Error(
      `Directus at ${DIRECTUS_URL} is unhealthy (HTTP ${health.status}).`,
    );
  }
}

/* ------------------------------------------------------------ Seed data */

export const DEPARTMENTS = {
  researchTechnology: {
    id: '7870e406-aaef-430e-8df8-1c7f8d2b3682',
    slug: 'research-and-technology',
  },
  internalAffairs: {
    id: 'bcee2c03-67a3-4978-a684-c388f9a6541c',
    slug: 'internal-affairs',
  },
  studentWelfare: {
    id: 'ccbbc8b8-f2da-41c0-8ddf-e0591f968dca',
    slug: 'student-welfare',
  },
} as const;

export const PROKERS = {
  /** Research Technology. */
  bluecamp: { id: 'faf07ffb-76be-4a4f-b897-4e970dc99e00', slug: 'bluecamp' },
  /** Internal Affairs. */
  syukuranWisudawan: {
    id: '04ecbd3c-a83d-4732-a83e-6747d1f8a279',
    slug: 'syukuran-wisudawan',
  },
  /** Student Welfare. */
  academicResources: {
    id: '9b588eaa-27e2-4a53-92b5-b5bb3c27fbb6',
    slug: 'academic-resources',
  },
} as const;

export type Credentials = { email: string; password: string };

/** Seeded in `directus/seed/30-dev-users.sql`; all in Research Technology. */
export const SEED_USERS = {
  editor: { email: 'editor@example.com', password: 'editor-local' },
  reviewer: { email: 'reviewer@example.com', password: 'reviewer-local' },
  publisher: { email: 'publisher@example.com', password: 'publisher-local' },
  admin: { email: 'admin@example.com', password: 'admin-local' },
} as const satisfies Record<string, Credentials>;

/** Directus role every CMS member holds (`30-dev-users.sql`). */
const CMS_MEMBER_ROLE = '829aced6-5422-402f-bbe1-18bb3212967f';

/* ----------------------------------------------------- Route handlers */

type NextHandler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

export type ApiResult = {
  status: number;
  json: any;
  /** Raw body text, for leak checks. */
  text: string;
};

export type CallOptions = {
  method?: string;
  params?: Record<string, string>;
  body?: unknown;
  headers?: Record<string, string>;
};

/**
 * A browser: its own cookie jar. Every call swaps the jar in, runs the
 * handler, and keeps whatever cookies the handler set (login, refresh,
 * logout).
 */
export class CmsClient {
  readonly cookies = new Map<string, string>();

  constructor(readonly label: string) {}

  async call(
    handler: NextHandler,
    path: string,
    { method = 'GET', params = {}, body, headers = {} }: CallOptions = {},
  ): Promise<ApiResult> {
    setActiveCookieJar(this.cookies);
    const init: RequestInit = {
      method,
      headers: {
        origin: SITE,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
    };
    if (body !== undefined) init.body = JSON.stringify(body);

    const response = await handler(new Request(`${SITE}${path}`, init), {
      params: Promise.resolve(params),
    });
    const text = await response.text();
    return {
      status: response.status,
      json: text ? JSON.parse(text) : null,
      text,
    };
  }

  /** Run server code (e.g. a Server Component guard) with this jar. */
  run<T>(fn: () => Promise<T>): Promise<T> {
    setActiveCookieJar(this.cookies);
    return fn();
  }

  get accessToken(): string | undefined {
    return this.cookies.get(CMS_ACCESS_COOKIE);
  }

  get refreshToken(): string | undefined {
    return this.cookies.get(CMS_REFRESH_COOKIE);
  }
}

/** Sign in through `POST /api/cms/auth/login`; throws unless it returns 200. */
export async function signIn(
  login: NextHandler,
  credentials: Credentials,
): Promise<CmsClient> {
  const client = new CmsClient(credentials.email);
  const result = await client.call(login, '/api/cms/auth/login', {
    method: 'POST',
    body: credentials,
  });
  if (result.status !== 200) {
    throw new Error(
      `sign-in as ${credentials.email} failed: ${result.status} ${result.text}`,
    );
  }
  return client;
}

/* --------------------------------------------------- Direct Directus */

/** Plain request to Directus, bypassing the app. */
export async function directus(
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${DIRECTUS_URL}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  return {
    status: response.status,
    json: text ? JSON.parse(text) : null,
    text,
  };
}

export async function directusToken(credentials: Credentials): Promise<string> {
  const { status, json, text } = await directus('/auth/login', {
    method: 'POST',
    body: { ...credentials, mode: 'json' },
  });
  if (status !== 200) {
    throw new Error(`Directus login ${credentials.email} failed: ${text}`);
  }
  return json.data.access_token as string;
}

/* ------------------------------------------------------------ Fixtures */

/**
 * Creates fixtures as the local admin and removes them in `cleanup()`, in
 * reverse dependency order. Pages are torn down completely (grants, the
 * published-revision pointer, revisions, review events), which the FK
 * `RESTRICT`s require.
 */
export class Fixtures {
  private adminToken = '';
  private readonly pages: string[] = [];
  private readonly users: string[] = [];
  private readonly memberships: string[] = [];

  async init(): Promise<void> {
    this.adminToken = await directusToken(SEED_USERS.admin);
  }

  private async admin(
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<ApiResult> {
    const result = await directus(path, { ...init, token: this.adminToken });
    if (result.status >= 400) {
      throw new Error(
        `admin ${init.method ?? 'GET'} ${path} failed: ${result.status} ${result.text}`,
      );
    }
    return result;
  }

  /** A CMS member with the given memberships; returns its credentials. */
  async createMember(
    memberships: Array<{ departmentId: string; role: string }>,
  ): Promise<Credentials & { id: string }> {
    const id = randomUUID();
    const credentials = {
      id,
      email: `cms-it-${id.slice(0, 8)}@example.com`,
      password: `it-${randomUUID()}`,
    };
    await this.admin('/users', {
      method: 'POST',
      body: {
        id,
        email: credentials.email,
        password: credentials.password,
        first_name: 'Integration',
        last_name: 'Member',
        role: CMS_MEMBER_ROLE,
        status: 'active',
      },
    });
    this.users.push(id);

    for (const membership of memberships) {
      const { json } = await this.admin('/items/cms_department_memberships', {
        method: 'POST',
        body: {
          user: id,
          department: membership.departmentId,
          membership_role: membership.role,
          is_active: true,
        },
      });
      this.memberships.push(json.data.id as string);
    }
    return credentials;
  }

  /**
   * An edition year with no page yet for `prokerId`, so repeated local runs do
   * not hit the (department, proker, year) unique index.
   */
  async freeYear(prokerId: string): Promise<number> {
    const { json } = await this.admin(
      `/items/cms_pages?${new URLSearchParams({
        'filter[proker][_eq]': prokerId,
        fields: 'edition_year',
        limit: '-1',
      })}`,
    );
    const taken = new Set(
      (json.data as Array<{ edition_year: number }>).map((p) => p.edition_year),
    );
    for (let year = 2100; year >= 2030; year -= 1) {
      if (!taken.has(year)) return year;
    }
    throw new Error(`no free edition year left for proker ${prokerId}`);
  }

  /** Register a page created through the API so `cleanup()` removes it. */
  track(pageId: string): string {
    this.pages.push(pageId);
    return pageId;
  }

  /** Patch a row as admin, e.g. to move a grant's expiry into the past. */
  async patch(collection: string, id: string, body: unknown): Promise<void> {
    await this.admin(`/items/${collection}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
    });
  }

  async create(collection: string, body: unknown): Promise<string> {
    const { json } = await this.admin(`/items/${collection}`, {
      method: 'POST',
      body,
    });
    return json.data.id as string;
  }

  async cleanup(): Promise<void> {
    const errors: string[] = [];
    const attempt = async (what: string, run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (error) {
        errors.push(`${what}: ${String(error)}`);
      }
    };
    const byPage = (pageId: string) =>
      new URLSearchParams({
        'filter[page][_eq]': pageId,
        fields: 'id',
        limit: '-1',
      }).toString();
    const ids = (result: ApiResult) =>
      (result.json.data as Array<{ id: string | number }>).map((r) => r.id);

    for (const pageId of this.pages.reverse()) {
      await attempt(`page ${pageId}`, async () => {
        const grants = ids(
          await this.admin(`/items/cms_preview_grants?${byPage(pageId)}`),
        );
        if (grants.length > 0) {
          await this.admin('/items/cms_preview_grants', {
            method: 'DELETE',
            body: grants,
          });
        }
        await this.patch('cms_pages', pageId, {
          published_revision: null,
          current_revision: null,
        });
        const events = ids(
          await this.admin(`/items/cms_review_events?${byPage(pageId)}`),
        );
        if (events.length > 0) {
          await this.admin('/items/cms_review_events', {
            method: 'DELETE',
            body: events,
          });
        }
        const revisions = ids(
          await this.admin(`/items/cms_page_revisions?${byPage(pageId)}`),
        );
        if (revisions.length > 0) {
          await this.admin('/items/cms_page_revisions', {
            method: 'DELETE',
            body: revisions,
          });
        }
        await this.admin(`/items/cms_pages/${pageId}`, { method: 'DELETE' });
      });
    }
    for (const id of this.memberships) {
      await attempt(`membership ${id}`, () =>
        this.admin(`/items/cms_department_memberships/${id}`, {
          method: 'DELETE',
        }),
      );
    }
    for (const id of this.users) {
      await attempt(`user ${id}`, () =>
        this.admin(`/users/${id}`, { method: 'DELETE' }),
      );
    }

    if (errors.length > 0) {
      throw new Error(`fixture cleanup failed:\n${errors.join('\n')}`);
    }
  }
}
