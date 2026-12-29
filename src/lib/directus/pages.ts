/**
 * HMTC CMS — page reads and creation for the editor (`/api/cms/pages*`).
 *
 * Every call uses the acting user's token (`directusAsUser`), so Directus
 * policies stay the second layer beneath the checks made here:
 *  - a page is readable when the user is a Directus admin or holds an
 *    editor, reviewer or publisher membership in its department;
 *  - a page the user may not read is reported as `not_found`, never
 *    `forbidden`, so its existence is not revealed;
 *  - only editors of the proker's department (or admins) may create a page.
 *
 * Rows are validated with Zod on the way in and mapped to the wire DTOs in
 * `src/lib/cms/dto.ts`; raw Directus shapes never leave this module.
 *
 * Server-only: a client component importing this fails the build.
 */
import 'server-only';

import { revalidateTag } from 'next/cache';
import { z, ZodError } from 'zod';

import type { CmsRequestBody } from '@/lib/cms/api-contract';
import { cmsTags } from '@/lib/cms/cache-tags';
import type {
  PageDetail,
  PageSummary,
  ReviewEventDto,
  RevisionSummary,
  SessionUser,
} from '@/lib/cms/dto';
import { CmsError, toValidationIssues } from '@/lib/cms/errors';
import {
  type MembershipRole,
  nextStatus,
  type PageAction,
  type PageStatus,
  pageStatusSchema,
  pageTypeSchema,
  type ReviewAction,
  reviewActionSchema,
} from '@/lib/cms/vocab';
import {
  allowedActions,
  authorize,
  type AuthzDenial,
  roleInDepartment,
} from '@/lib/directus/authz';
import {
  BLOCK_LIMITS,
  BLOCKS_SCHEMA_VERSION,
  createBlock,
  type InvalidBlock,
  type PageBlocks,
  parseBlocksForRead,
  parseBlocksForWrite,
} from '@/lib/directus/blocks';
import { directusAsUser, DirectusRequestError } from '@/lib/directus/client';
import { logError, logWarn } from '@/lib/directus/logger';
import type { CmsSession } from '@/lib/directus/session';

const LOG_SCOPE = 'directus/pages';

/** Membership roles whose Directus policies grant read on `cms_pages`. */
const READ_ROLES: readonly MembershipRole[] = [
  'editor',
  'reviewer',
  'publisher',
];

/** Shown for review events by other users: members may only read their own user row. */
const OTHER_ACTOR_NAME = 'Anggota CMS';

export const NOT_FOUND_MESSAGE = 'Halaman tidak ditemukan.';
const INTERNAL_MESSAGE = 'Terjadi kesalahan pada server.';

/* ------------------------------------------------------------ Row shapes */

const timestamp = z.string().min(1);

const pageSummaryRowSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  slug: z.string(),
  page_type: pageTypeSchema,
  status: pageStatusSchema,
  department: z.object({ id: z.uuid(), slug: z.string() }),
  proker: z.object({ id: z.uuid(), slug: z.string() }),
  edition_year: z.number().int(),
  published_revision: z.uuid().nullable(),
  published_at: timestamp.nullable(),
  date_created: timestamp.nullable(),
  date_updated: timestamp.nullable(),
});
type PageSummaryRow = z.infer<typeof pageSummaryRowSchema>;

const pageDetailRowSchema = pageSummaryRowSchema.extend({
  blocks: z.unknown(),
  excerpt: z.string().nullable(),
  featured_image: z.uuid().nullable(),
  seo_title: z.string().nullable(),
  seo_description: z.string().nullable(),
  template: z.number().int().nullable(),
  current_revision: z.uuid().nullable(),
});
type PageDetailRow = z.infer<typeof pageDetailRowSchema>;

const SUMMARY_FIELDS = [
  'id',
  'title',
  'slug',
  'page_type',
  'status',
  'department.id',
  'department.slug',
  'proker.id',
  'proker.slug',
  'edition_year',
  'published_revision',
  'published_at',
  'date_created',
  'date_updated',
];

const DETAIL_FIELDS = [
  ...SUMMARY_FIELDS,
  'blocks',
  'excerpt',
  'featured_image',
  'seo_title',
  'seo_description',
  'template',
  'current_revision',
];

/** Lenient on purpose: legacy rows without an actor or status are skipped, not fatal. */
const reviewEventRowSchema = z.object({
  id: z.number().int(),
  action: z.string().nullable(),
  from_status: z.string().nullable(),
  to_status: z.string().nullable(),
  comment: z.string().nullable(),
  actor: z.string().nullable(),
  date_created: timestamp.nullable(),
});
type ReviewEventRow = z.infer<typeof reviewEventRowSchema>;

const prokerRowSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  is_active: z.boolean(),
  department: z.object({ id: z.uuid(), slug: z.string() }),
});

const templateRowSchema = z.object({
  id: z.number().int(),
  blocks: z.unknown(),
  department: z.uuid().nullable(),
  is_global: z.boolean().nullable(),
});

export const itemSchema = <T extends z.ZodType>(schema: T) =>
  z.object({ data: schema });

export const listSchema = <T extends z.ZodType>(schema: T) =>
  z.object({
    data: z.array(schema),
    meta: z
      .object({ filter_count: z.coerce.number().int().nonnegative() })
      .optional(),
  });

/* --------------------------------------------------------------- Helpers */

export function parseRow<T>(
  schema: z.ZodType<T>,
  input: unknown,
  what: string,
): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    logError(LOG_SCOPE, `Directus response does not match schema: ${what}`, {
      issues: result.error.issues.map(
        (i) => `${i.path.join('.')}: ${i.message}`,
      ),
    });
    throw new DirectusRequestError('internal', INTERNAL_MESSAGE);
  }
  return result.data;
}

export function query(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    search.set(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  return search.toString();
}

/** Directus timestamps → ISO-8601 with offset, as the DTOs require. */
export function iso(value: string): string {
  return new Date(value).toISOString();
}

/** Departments whose pages `user` may read; `null` means every department. */
export function readableDepartmentIds(user: SessionUser): string[] | null {
  if (user.isAdmin) return null;
  return user.memberships
    .filter((m) => READ_ROLES.includes(m.role))
    .map((m) => m.departmentId);
}

export function canRead(user: SessionUser, departmentId: string): boolean {
  if (user.isAdmin) return true;
  const role = roleInDepartment(user, departmentId);
  return role !== null && READ_ROLES.includes(role);
}

/** Public route: `/{department}/{proker}/{year}`. */
export function pagePath(
  departmentSlug: string,
  prokerSlug: string,
  editionYear: number,
): string {
  return `/${departmentSlug}/${prokerSlug}/${editionYear}`;
}

function toSummary(row: PageSummaryRow): PageSummary {
  const updated = row.date_updated ?? row.date_created;
  if (!updated) {
    logError(LOG_SCOPE, 'page has neither date_updated nor date_created', {
      id: row.id,
    });
    throw new DirectusRequestError('internal', INTERNAL_MESSAGE);
  }
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    pageType: row.page_type,
    status: row.status,
    departmentId: row.department.id,
    prokerId: row.proker.id,
    editionYear: row.edition_year,
    isLive: row.published_revision !== null,
    publishedAt: row.published_at ? iso(row.published_at) : null,
    updatedAt: iso(updated),
    path: pagePath(row.department.slug, row.proker.slug, row.edition_year),
  };
}

function toReviewEvents(
  rows: ReviewEventRow[],
  user: SessionUser,
): ReviewEventDto[] {
  return rows.flatMap((row) => {
    const action = reviewActionSchema.safeParse(row.action);
    const to = pageStatusSchema.safeParse(row.to_status);
    const from =
      row.from_status === null
        ? { success: true as const, data: null }
        : pageStatusSchema.safeParse(row.from_status);
    if (
      !action.success ||
      !to.success ||
      !from.success ||
      row.actor === null ||
      row.date_created === null
    ) {
      logWarn(LOG_SCOPE, `skipping malformed review event ${row.id}`);
      return [];
    }
    return [
      {
        id: row.id,
        action: action.data,
        fromStatus: from.data as PageStatus | null,
        toStatus: to.data,
        comment: row.comment,
        actorId: row.actor,
        actorName: row.actor === user.id ? user.name : OTHER_ACTOR_NAME,
        createdAt: iso(row.date_created),
      },
    ];
  });
}

/** Missing or hidden by Directus policy — both are a plain 404 to the caller. */
export function isHidden(error: unknown): boolean {
  return (
    error instanceof DirectusRequestError &&
    (error.code === 'forbidden' || error.code === 'not_found')
  );
}

/* ------------------------------------------------------------------ List */

export type ListPagesQuery = {
  departmentId?: string;
  status?: PageStatus;
  editionYear?: number;
  q?: string;
  page: number;
  limit: number;
};

/** Pages in the departments `session.user` may read, newest change first. */
export async function listPages(
  session: CmsSession,
  input: ListPagesQuery,
): Promise<{ items: PageSummary[]; total: number }> {
  const readable = readableDepartmentIds(session.user);

  let departments: string[] | null = readable;
  if (input.departmentId) {
    if (readable !== null && !readable.includes(input.departmentId)) {
      return { items: [], total: 0 };
    }
    departments = [input.departmentId];
  }
  if (departments !== null && departments.length === 0) {
    return { items: [], total: 0 };
  }

  const and: Record<string, unknown>[] = [];
  if (departments !== null) and.push({ department: { _in: departments } });
  if (input.status) and.push({ status: { _eq: input.status } });
  if (input.editionYear !== undefined)
    and.push({ edition_year: { _eq: input.editionYear } });
  if (input.q) and.push({ title: { _icontains: input.q } });

  const path = `/items/cms_pages?${query({
    fields: SUMMARY_FIELDS.join(','),
    filter: and.length > 0 ? { _and: and } : undefined,
    sort: '-date_updated,-date_created',
    limit: String(input.limit),
    page: String(input.page),
    meta: 'filter_count',
  })}`;

  const raw = await directusAsUser<unknown>(session.accessToken, path);
  const { data, meta } = parseRow(
    listSchema(pageSummaryRowSchema),
    raw,
    'cms_pages list',
  );

  return {
    items: data.map(toSummary),
    total: meta?.filter_count ?? data.length,
  };
}

/* ------------------------------------------------------------------- Get */

/**
 * The editor view of one page: working copy (validated blocks plus what was
 * invalid), review history newest first, and the actions this user may take.
 * Throws `not_found` when the page is missing or not readable by the user.
 */
export async function getPageDetail(
  session: CmsSession,
  id: string,
): Promise<PageDetail> {
  return (await readPage(session, id)).page;
}

/** Public route identity of a page, for cache tags. */
type PageRoute = {
  departmentSlug: string;
  prokerSlug: string;
  editionYear: number;
};

async function readPage(
  session: CmsSession,
  id: string,
): Promise<{ page: PageDetail; route: PageRoute }> {
  let pageRaw: unknown;
  try {
    pageRaw = await directusAsUser<unknown>(
      session.accessToken,
      `/items/cms_pages/${encodeURIComponent(id)}?${query({
        fields: DETAIL_FIELDS.join(','),
      })}`,
    );
  } catch (error) {
    if (isHidden(error)) throw new CmsError('not_found', NOT_FOUND_MESSAGE);
    throw error;
  }

  const row: PageDetailRow = parseRow(
    itemSchema(pageDetailRowSchema),
    pageRaw,
    'cms_pages item',
  ).data;

  // First layer: Directus already filtered by policy, but the app decides too.
  if (!canRead(session.user, row.department.id)) {
    throw new CmsError('not_found', NOT_FOUND_MESSAGE);
  }

  const eventsRaw = await directusAsUser<unknown>(
    session.accessToken,
    `/items/cms_review_events?${query({
      fields: 'id,action,from_status,to_status,comment,actor,date_created',
      filter: { page: { _eq: row.id } },
      sort: '-date_created,-id',
      limit: '-1',
    })}`,
  );
  const history = toReviewEvents(
    parseRow(listSchema(reviewEventRowSchema), eventsRaw, 'cms_review_events')
      .data,
    session.user,
  );

  const submitted = history.find((event) => event.action === 'submitted');
  const lastSubmission = submitted
    ? { actorId: submitted.actorId, at: submitted.createdAt }
    : null;

  const summary = toSummary(row);
  const { blocks, invalid } = parseBlocksForRead(row.blocks ?? []);

  const page: PageDetail = {
    ...summary,
    blocks,
    invalidBlocks: invalid,
    excerpt: row.excerpt,
    featuredImageId: row.featured_image,
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
    templateId: row.template,
    publishedRevisionId: row.published_revision,
    currentRevisionId: row.current_revision,
    lastSubmission,
    history,
    allowedActions: allowedActions(session.user, {
      departmentId: summary.departmentId,
      status: summary.status,
      isLive: summary.isLive,
      lastSubmission,
    }),
  };
  return {
    page,
    route: {
      departmentSlug: row.department.slug,
      prokerSlug: row.proker.slug,
      editionYear: row.edition_year,
    },
  };
}

/* ---------------------------------------------------------------- Create */

export type CreatePageInput = CmsRequestBody<'createPage'>;

function invalidField(path: string, message: string): CmsError {
  return new CmsError('validation_failed', 'Data tidak valid.', {
    issues: [{ path, message }],
  });
}

async function loadProker(session: CmsSession, prokerId: string) {
  let raw: unknown;
  try {
    raw = await directusAsUser<unknown>(
      session.accessToken,
      `/items/cms_prokers/${encodeURIComponent(prokerId)}?${query({
        fields: 'id,slug,is_active,department.id,department.slug',
      })}`,
    );
  } catch (error) {
    if (isHidden(error))
      throw invalidField('prokerId', 'proker tidak ditemukan');
    throw error;
  }
  const proker = parseRow(itemSchema(prokerRowSchema), raw, 'cms_prokers').data;
  if (!proker.is_active) throw invalidField('prokerId', 'proker tidak aktif');
  return proker;
}

/** Blocks copied from an approved template usable in `departmentId`. */
async function loadTemplateBlocks(
  session: CmsSession,
  templateId: number,
  departmentId: string,
): Promise<unknown[]> {
  // A list query, not /items/:id: the status filter must also bind admins,
  // who bypass the policy that limits members to published templates.
  const raw = await directusAsUser<unknown>(
    session.accessToken,
    `/items/cms_templates?${query({
      fields: 'id,blocks,department,is_global',
      filter: {
        _and: [{ id: { _eq: templateId } }, { status: { _eq: 'published' } }],
      },
      limit: '1',
    })}`,
  );
  const [template] = parseRow(
    listSchema(templateRowSchema),
    raw,
    'cms_templates',
  ).data;

  if (!template) throw invalidField('templateId', 'template tidak ditemukan');
  if (template.is_global !== true && template.department !== departmentId) {
    throw invalidField(
      'templateId',
      'template tidak tersedia untuk departemen ini',
    );
  }

  try {
    return parseBlocksForWrite(template.blocks ?? [], 'draft');
  } catch (error) {
    if (error instanceof ZodError) {
      logWarn(
        LOG_SCOPE,
        `template ${templateId} has invalid blocks: ${toValidationIssues(error)
          .map((i) => i.path)
          .join(', ')}`,
      );
      throw new CmsError('invalid_blocks', 'Blok template tidak valid.');
    }
    throw error;
  }
}

function initialHero(title: string) {
  const hero = createBlock('hero');
  hero.props.title = title.slice(0, BLOCK_LIMITS.heroTitleChars);
  return [hero];
}

const DUPLICATE_MESSAGE =
  'Halaman untuk proker ini pada tahun tersebut sudah ada.';

/**
 * Create a draft page. Department and slug come from the proker; blocks come
 * from the template, or start as a single hero carrying the page title.
 * Throws `duplicate` when a page already exists for (proker, year).
 */
export async function createPage(
  session: CmsSession,
  input: CreatePageInput,
): Promise<PageDetail> {
  const proker = await loadProker(session, input.prokerId);
  const departmentId = proker.department.id;

  if (
    !session.user.isAdmin &&
    roleInDepartment(session.user, departmentId) !== 'editor'
  ) {
    throw new CmsError(
      'forbidden',
      'Hanya editor departemen ini yang dapat membuat halaman.',
    );
  }

  const existingRaw = await directusAsUser<unknown>(
    session.accessToken,
    `/items/cms_pages?${query({
      fields: 'id',
      filter: {
        _and: [
          { proker: { _eq: proker.id } },
          { edition_year: { _eq: input.editionYear } },
        ],
      },
      limit: '1',
    })}`,
  );
  const existing = parseRow(
    listSchema(z.object({ id: z.uuid() })),
    existingRaw,
    'cms_pages duplicate check',
  ).data;
  if (existing.length > 0) throw new CmsError('duplicate', DUPLICATE_MESSAGE);

  const blocks =
    input.templateId === undefined
      ? initialHero(input.title)
      : await loadTemplateBlocks(session, input.templateId, departmentId);

  let createdRaw: unknown;
  try {
    createdRaw = await directusAsUser<unknown>(
      session.accessToken,
      `/items/cms_pages?${query({ fields: 'id' })}`,
      {
        method: 'POST',
        body: {
          title: input.title,
          slug: proker.slug,
          page_type: input.pageType,
          department: departmentId,
          proker: proker.id,
          edition_year: input.editionYear,
          blocks,
          template: input.templateId ?? null,
          status: 'draft',
        },
      },
    );
  } catch (error) {
    // Lost a race with a concurrent create: the unique index caught it.
    if (error instanceof DirectusRequestError && error.code === 'duplicate') {
      throw new CmsError('duplicate', DUPLICATE_MESSAGE);
    }
    throw error;
  }

  const { id } = parseRow(
    itemSchema(z.object({ id: z.uuid() })),
    createdRaw,
    'cms_pages create',
  ).data;

  return getPageDetail(session, id);
}

/* ------------------------------------------------------- Workflow actions */

const STALE_WRITE_MESSAGE =
  'Halaman sudah diubah sejak terakhir kamu melihatnya. Muat ulang.';

const DENIAL_MESSAGE: Record<AuthzDenial, string> = {
  not_found: NOT_FOUND_MESSAGE,
  forbidden: 'Peranmu tidak diizinkan melakukan aksi ini.',
  invalid_transition: 'Aksi ini tidak tersedia pada status halaman saat ini.',
  self_approval: 'Pengajuan ini dibuat oleh akunmu. Minta reviewer lain.',
};

function assertAuthorized(
  user: SessionUser,
  action: PageAction,
  page: PageDetail,
): void {
  const denial = authorize(user, action, {
    departmentId: page.departmentId,
    status: page.status,
    isLive: page.isLive,
    lastSubmission: page.lastSubmission,
  });
  if (denial !== null) throw new CmsError(denial, DENIAL_MESSAGE[denial]);
}

function assertFresh(page: PageDetail, expectedUpdatedAt: string): void {
  if (page.updatedAt !== expectedUpdatedAt) {
    throw new CmsError('stale_write', STALE_WRITE_MESSAGE);
  }
}

/**
 * Directus filter that matches the row only while it is still the version the
 * client saw. `updatedAt` is `date_updated ?? date_created`, so a page that
 * was never edited is matched on `date_created`.
 *
 * Postgres keeps microseconds but `updatedAt` carries milliseconds, so the
 * timestamp is matched within its millisecond rather than with `_eq`.
 */
function unchangedSinceFilter(
  id: string,
  expectedUpdatedAt: string,
): Record<string, unknown> {
  const from = new Date(expectedUpdatedAt);
  const within = {
    _gte: from.toISOString(),
    _lt: new Date(from.getTime() + 1).toISOString(),
  };
  return {
    _and: [
      { id: { _eq: id } },
      {
        _or: [
          { date_updated: within },
          {
            _and: [{ date_updated: { _null: true } }, { date_created: within }],
          },
        ],
      },
    ],
  };
}

/**
 * PATCH the working-copy status with the user's token.
 *
 * The Directus update policies (migration 004) pin the allowed *from* statuses,
 * so a rejection here means the row changed between the read above and this
 * write — the same stale-write race, caught by the second layer.
 */
async function patchStatus(
  session: CmsSession,
  id: string,
  to: PageStatus,
): Promise<void> {
  try {
    await directusAsUser(
      session.accessToken,
      `/items/cms_pages/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: { status: to },
      },
    );
  } catch (error) {
    if (error instanceof DirectusRequestError && error.code === 'forbidden') {
      throw new CmsError(
        'invalid_transition',
        DENIAL_MESSAGE.invalid_transition,
      );
    }
    throw error;
  }
}

/**
 * Record a workflow event.
 *
 * For members, `actor` is filled by the Directus preset (`$CURRENT_USER`) and
 * is not in the policy's writable fields, so it cannot be forged — it is
 * never sent. Directus admins bypass permissions, presets included, so for
 * them the preset never fires and `actor` would be stored as NULL. An
 * unattributed `submitted` event makes the page unpublishable by anyone
 * (self-approval fails closed), so for an admin the verified session user is
 * sent explicitly.
 */
async function createReviewEvent(
  session: CmsSession,
  pageId: string,
  action: ReviewAction,
  from: PageStatus,
  to: PageStatus,
  comment: string | null,
): Promise<void> {
  await directusAsUser(session.accessToken, '/items/cms_review_events', {
    method: 'POST',
    body: {
      page: pageId,
      action,
      from_status: from,
      to_status: to,
      comment,
      ...(session.user.isAdmin ? { actor: session.user.id } : {}),
    },
  });
}

async function transitionPage(
  session: CmsSession,
  action: PageAction,
  id: string,
  input: { expectedUpdatedAt: string; comment?: string | null },
  event: 'submitted' | 'changes_requested',
): Promise<PageDetail> {
  const page = await getPageDetail(session, id);
  assertAuthorized(session.user, action, page);
  assertFresh(page, input.expectedUpdatedAt);

  const to = nextStatus(action, page.status);
  await patchStatus(session, id, to);
  await createReviewEvent(
    session,
    id,
    event,
    page.status,
    to,
    input.comment ?? null,
  );

  return getPageDetail(session, id);
}

/** `draft | changes_requested → in_review`, editor only. Writes the event. */
export async function submitPage(
  session: CmsSession,
  id: string,
  input: CmsRequestBody<'submitPage'>,
): Promise<PageDetail> {
  return transitionPage(session, 'submit', id, input, 'submitted');
}

/** `in_review → changes_requested`, reviewer/publisher only. Comment required. */
export async function requestChangesPage(
  session: CmsSession,
  id: string,
  input: CmsRequestBody<'requestChanges'>,
): Promise<PageDetail> {
  return transitionPage(
    session,
    'request_changes',
    id,
    input,
    'changes_requested',
  );
}

/* ------------------------------------------------------------------ Save */

export type SavePageInput = CmsRequestBody<'savePage'>;

/** Zod issues from `parseBlocksForWrite` → one entry per offending block. */
function toInvalidBlocks(error: ZodError, blocks: unknown[]): InvalidBlock[] {
  const byIndex = new Map<number, InvalidBlock>();
  for (const issue of error.issues) {
    const [head, ...rest] = issue.path;
    const index = typeof head === 'number' ? head : -1;
    if (byIndex.has(index)) continue;
    const raw = index >= 0 ? blocks[index] : undefined;
    const type =
      typeof raw === 'object' &&
      raw !== null &&
      typeof (raw as { type?: unknown }).type === 'string'
        ? (raw as { type: string }).type
        : null;
    const where = rest.map(String).join('.');
    byIndex.set(index, {
      index,
      type,
      reason: where ? `${where}: ${issue.message}` : issue.message,
    });
  }
  return Array.from(byIndex.values()).sort((a, b) => a.index - b.index);
}

function validateDraftBlocks(blocks: unknown[]): PageBlocks {
  try {
    return parseBlocksForWrite(blocks, 'draft');
  } catch (error) {
    if (error instanceof ZodError) {
      throw new CmsError('invalid_blocks', 'Blok tidak valid.', {
        invalidBlocks: toInvalidBlocks(error, blocks),
      });
    }
    throw error;
  }
}

/* ----------------------------------------------------------------- Publish */

const INVALID_BLOCKS_MESSAGE =
  'Ada blok yang belum valid. Perbaiki sebelum menerbitkan.';
const PUBLISH_RACE_MESSAGE =
  'Halaman ini baru saja diterbitkan oleh orang lain. Muat ulang.';

const revisionNumberRowSchema = z.object({ revision_number: z.number().int() });

/** Blocks valid for publishing, or `invalid_blocks` (422). */
function blocksForPublish(page: PageDetail) {
  if (page.invalidBlocks.length > 0) {
    throw new CmsError('invalid_blocks', INVALID_BLOCKS_MESSAGE, {
      invalidBlocks: page.invalidBlocks,
    });
  }
  try {
    return parseBlocksForWrite(page.blocks, 'publish');
  } catch (error) {
    if (error instanceof ZodError) {
      throw new CmsError('invalid_blocks', INVALID_BLOCKS_MESSAGE, {
        issues: toValidationIssues(error),
      });
    }
    throw error;
  }
}

/**
 * Save the working copy. Only `cms_pages` fields are written — never
 * `published_revision` — so public output does not change. A `published`
 * working copy becomes `draft` (`nextStatus('edit')`).
 *
 * Throws `stale_write` when `expectedUpdatedAt` no longer matches. The check
 * is repeated inside the write itself, so two concurrent saves cannot
 * overwrite each other. Throws `invalid_blocks` when blocks fail draft
 * validation.
 */
export async function savePage(
  session: CmsSession,
  id: string,
  input: SavePageInput,
): Promise<PageDetail> {
  const page = await getPageDetail(session, id);
  assertAuthorized(session.user, 'edit', page);
  assertFresh(page, input.expectedUpdatedAt);

  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = input.title;
  if (input.blocks !== undefined)
    body.blocks = validateDraftBlocks(input.blocks);
  if (input.excerpt !== undefined) body.excerpt = input.excerpt;
  if (input.featuredImageId !== undefined)
    body.featured_image = input.featuredImageId;
  if (input.seoTitle !== undefined) body.seo_title = input.seoTitle;
  if (input.seoDescription !== undefined)
    body.seo_description = input.seoDescription;

  const to = nextStatus('edit', page.status);
  if (to !== page.status) body.status = to;

  if (Object.keys(body).length > 0) {
    // assertFresh above fails fast; this filter makes the check and the write
    // one operation, so a save that lands between our read and this PATCH is
    // not overwritten.
    let raw: unknown;
    try {
      raw = await directusAsUser<unknown>(
        session.accessToken,
        `/items/cms_pages?${query({ fields: 'id' })}`,
        {
          method: 'PATCH',
          body: {
            query: {
              filter: unchangedSinceFilter(id, input.expectedUpdatedAt),
            },
            data: body,
          },
        },
      );
    } catch (error) {
      // The update policy pins editable statuses: a rejection means the row
      // left an editable status after our read (same race as patchStatus).
      if (error instanceof DirectusRequestError && error.code === 'forbidden') {
        throw new CmsError(
          'invalid_transition',
          DENIAL_MESSAGE.invalid_transition,
        );
      }
      throw error;
    }
    const updated = parseRow(
      listSchema(z.object({ id: z.uuid() })),
      raw,
      'cms_pages save',
    ).data;
    if (updated.length === 0) {
      throw new CmsError('stale_write', STALE_WRITE_MESSAGE);
    }
  }
  return getPageDetail(session, id);
}

async function nextRevisionNumber(
  session: CmsSession,
  pageId: string,
): Promise<number> {
  const raw = await directusAsUser<unknown>(
    session.accessToken,
    `/items/cms_page_revisions?${query({
      fields: 'revision_number',
      filter: { page: { _eq: pageId } },
      sort: '-revision_number',
      limit: '1',
    })}`,
  );
  const [latest] = parseRow(
    listSchema(revisionNumberRowSchema),
    raw,
    'cms_page_revisions latest',
  ).data;
  return (latest?.revision_number ?? 0) + 1;
}

/** Immutable snapshot of the working copy. Harmless if a later step fails. */
async function insertRevision(
  session: CmsSession,
  page: PageDetail,
  blocks: ReturnType<typeof parseBlocksForWrite>,
  changeNote: string | null,
): Promise<string> {
  const revisionNumber = await nextRevisionNumber(session, page.id);
  let raw: unknown;
  try {
    raw = await directusAsUser<unknown>(
      session.accessToken,
      `/items/cms_page_revisions?${query({ fields: 'id' })}`,
      {
        method: 'POST',
        body: {
          page: page.id,
          revision_number: revisionNumber,
          title: page.title,
          blocks,
          blocks_schema_version: BLOCKS_SCHEMA_VERSION,
          excerpt: page.excerpt,
          featured_image: page.featuredImageId,
          seo_title: page.seoTitle,
          seo_description: page.seoDescription,
          change_note: changeNote,
        },
      },
    );
  } catch (error) {
    // (page, revision_number) is unique: a concurrent publish took this number.
    if (error instanceof DirectusRequestError && error.code === 'duplicate') {
      throw new CmsError('stale_write', PUBLISH_RACE_MESSAGE);
    }
    throw error;
  }
  return parseRow(
    itemSchema(z.object({ id: z.uuid() })),
    raw,
    'cms_page_revisions create',
  ).data.id;
}

/**
 * The one write that makes the revision public. Every published field goes in
 * a single PATCH, so the old revision stays live until it succeeds.
 */
async function pointAtRevision(
  session: CmsSession,
  pageId: string,
  revisionId: string,
): Promise<void> {
  try {
    await directusAsUser(
      session.accessToken,
      `/items/cms_pages/${encodeURIComponent(pageId)}`,
      {
        method: 'PATCH',
        body: {
          published_revision: revisionId,
          status: 'published',
          published_at: new Date().toISOString(),
          published_by: session.user.id,
        },
      },
    );
  } catch (error) {
    if (error instanceof DirectusRequestError && error.code === 'forbidden') {
      throw new CmsError(
        'invalid_transition',
        DENIAL_MESSAGE.invalid_transition,
      );
    }
    throw error;
  }
}

function revalidatePublished(pageId: string, route: PageRoute): void {
  const tags = [
    cmsTags.page(route.departmentSlug, route.prokerSlug, route.editionYear),
    cmsTags.pageId(pageId),
    cmsTags.routes,
  ];
  // Route Handlers cannot use `updateTag`; `expire: 0` drops the entry now.
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
}

/**
 * `in_review → published`, publisher only, never the last submitter (admins
 * included). Runs in an order that keeps a failure safe:
 *
 * 1. authorize (self-approval) and check `expectedUpdatedAt`;
 * 2. re-validate blocks in publish mode, or 422;
 * 3. insert the revision snapshot;
 * 4. one PATCH of `published_revision`, `status`, `published_at`, `published_by`;
 * 5. write the `approved` event;
 * 6. revalidate the page's tags.
 *
 * Nothing public changes before step 4. Once it succeeds the page is live:
 * the cache is revalidated and the request succeeds even if the event write
 * fails. That failure is only logged, because a 5xx would make the publisher
 * retry and get `invalid_transition` for a page that is already published.
 */
export async function publishPage(
  session: CmsSession,
  id: string,
  input: CmsRequestBody<'publishPage'>,
): Promise<PageDetail> {
  const { page, route } = await readPage(session, id);
  assertAuthorized(session.user, 'publish', page);
  assertFresh(page, input.expectedUpdatedAt);

  const blocks = blocksForPublish(page);
  const revisionId = await insertRevision(
    session,
    page,
    blocks,
    input.changeNote || null,
  );
  await pointAtRevision(session, id, revisionId);

  try {
    await createReviewEvent(
      session,
      id,
      'approved',
      page.status,
      'published',
      input.changeNote || null,
    );
  } catch (error) {
    logError(LOG_SCOPE, 'page published but the approved event failed', {
      pageId: id,
      revisionId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  revalidatePublished(id, route);

  return getPageDetail(session, id);
}

/* --------------------------------------------- Unpublish and archive (B7) */

/**
 * PATCH that clears the live pointer and rewrites the working-copy status.
 *
 * Clearing `published_revision` is what takes the public URL down (public reads
 * go through the published revision). `published_at` / `published_by` follow it
 * out, so the row keeps no memory of the retracted publication. The publisher
 * field list in migration 004 covers every field written here.
 */
async function retractPublication(
  session: CmsSession,
  id: string,
  to: PageStatus,
): Promise<void> {
  try {
    await directusAsUser(
      session.accessToken,
      `/items/cms_pages/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: {
          published_revision: null,
          published_at: null,
          published_by: null,
          status: to,
        },
      },
    );
  } catch (error) {
    if (error instanceof DirectusRequestError && error.code === 'forbidden') {
      throw new CmsError(
        'invalid_transition',
        DENIAL_MESSAGE.invalid_transition,
      );
    }
    throw error;
  }
}

/**
 * Shared body of `unpublish` and `archive` (publisher only, comment optional):
 *
 * 1. authorize + `expectedUpdatedAt`;
 * 2. PATCH — clears `published_revision`/`published_at`/`published_by` and
 *    sets the new working-copy status;
 * 3. write the `unpublished` / `archived` event (failure logged, not fatal:
 *    the publication is already retracted, and a 5xx would make the publisher
 *    retry into `invalid_transition` — same reasoning as publish);
 * 4. revalidate the page's tags and `cms:routes`, so the public URL answers
 *    404 on the next request.
 */
async function retractPage(
  session: CmsSession,
  action: 'unpublish' | 'archive',
  id: string,
  input: CmsRequestBody<'unpublishPage'>,
): Promise<PageDetail> {
  const { page, route } = await readPage(session, id);
  assertAuthorized(session.user, action, page);
  assertFresh(page, input.expectedUpdatedAt);

  const to = nextStatus(action, page.status);
  await retractPublication(session, id, to);

  try {
    await createReviewEvent(
      session,
      id,
      action === 'unpublish' ? 'unpublished' : 'archived',
      page.status,
      to,
      input.comment ?? null,
    );
  } catch (error) {
    logError(LOG_SCOPE, `page ${action} succeeded but the event write failed`, {
      pageId: id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  revalidatePublished(id, route);

  return getPageDetail(session, id);
}

/** Take the live revision down; the working copy is kept (publisher only). */
export async function unpublishPage(
  session: CmsSession,
  id: string,
  input: CmsRequestBody<'unpublishPage'>,
): Promise<PageDetail> {
  return retractPage(session, 'unpublish', id, input);
}

/** Archive instead of delete (C6); also unpublishes (publisher only). */
export async function archivePage(
  session: CmsSession,
  id: string,
  input: CmsRequestBody<'archivePage'>,
): Promise<PageDetail> {
  return retractPage(session, 'archive', id, input);
}

/* ---------------------------------------------- Revisions: list + restore (B8) */

const REVISION_NOT_FOUND_MESSAGE = 'Revisi tidak ditemukan.';

const revisionRowSchema = z.object({
  id: z.uuid(),
  revision_number: z.number().int().positive(),
  title: z.string(),
  author: z.string().nullable(),
  change_note: z.string().nullable(),
  date_created: z.iso.datetime({ offset: true }),
});

/**
 * Snapshots of one page, newest first (DoD 1). `isPublished` marks the
 * revision the public URL currently serves (`cms_pages.published_revision`).
 *
 * Any member who can read the page can read its history — the same audience as
 * `PageDetail.history`.
 */
export async function listRevisions(
  session: CmsSession,
  id: string,
): Promise<RevisionSummary[]> {
  const { page } = await readPage(session, id);

  const raw = await directusAsUser<unknown>(
    session.accessToken,
    `/items/cms_page_revisions?${query({
      fields: 'id,revision_number,title,author,change_note,date_created',
      filter: { page: { _eq: page.id } },
      sort: '-revision_number',
      limit: '-1',
    })}`,
  );

  const rows = parseRow(
    listSchema(revisionRowSchema),
    raw,
    'cms_page_revisions list',
  ).data;

  return rows.map((row) => ({
    id: row.id,
    revisionNumber: row.revision_number,
    title: row.title,
    authorId: row.author,
    authorName:
      row.author === session.user.id ? session.user.name : OTHER_ACTOR_NAME,
    changeNote: row.change_note,
    createdAt: iso(row.date_created),
    isPublished: row.id === page.publishedRevisionId,
  }));
}

/**
 * Restore (C8): copy a snapshot's blocks into the working copy as a draft.
 *
 * The working copy gets the snapshot's blocks and `nextStatus('restore')`
 * (`draft`), so a restored page — including a `published` or `archived` one —
 * can be submitted for review again. `published_revision` is never written, so
 * a live page keeps serving its published revision until it is published
 * again. History is append-only: the restore itself writes no review event,
 * and later history stays intact (the snapshot row is immutable by trigger).
 *
 * Throws `not_found` when the revision does not exist, is hidden, or belongs
 * to another page — the department-scoped read policy alone would let an
 * editor pull blocks from a sibling page. Throws `stale_write` when
 * `expectedUpdatedAt` no longer matches; as in `savePage`, the check is
 * repeated inside the write itself.
 */
export async function restoreRevision(
  session: CmsSession,
  id: string,
  revisionId: string,
  input: CmsRequestBody<'restoreRevision'>,
): Promise<PageDetail> {
  const page = await getPageDetail(session, id);
  assertAuthorized(session.user, 'restore', page);
  assertFresh(page, input.expectedUpdatedAt);

  let raw: unknown;
  try {
    raw = await directusAsUser<unknown>(
      session.accessToken,
      `/items/cms_page_revisions/${encodeURIComponent(revisionId)}?${query({
        fields: 'id,page,blocks',
      })}`,
    );
  } catch (error) {
    if (isHidden(error)) {
      throw new CmsError('not_found', REVISION_NOT_FOUND_MESSAGE);
    }
    throw error;
  }

  const revision = parseRow(
    itemSchema(z.object({ id: z.uuid(), page: z.uuid(), blocks: z.unknown() })),
    raw,
    'cms_page_revisions item',
  ).data;

  // A revision of another page is as invisible as one that does not exist.
  if (revision.page !== page.id) {
    throw new CmsError('not_found', REVISION_NOT_FOUND_MESSAGE);
  }

  // parseBlocksForWrite validates the snapshot against the CURRENT registry;
  // a snapshot older than the schema is migrated on read (blocks.ts) or
  // rejected — restoring it verbatim into the working copy would only push the
  // failure to save time.
  const blocks = parseBlocksForWrite(revision.blocks ?? [], 'draft');

  const body: Record<string, unknown> = { blocks };
  const to = nextStatus('restore', page.status);
  if (to !== page.status) body.status = to;

  // Same update-by-query as savePage: the freshness check and the write are
  // one operation, so a save that lands after our read is not overwritten.
  let patched: unknown;
  try {
    patched = await directusAsUser<unknown>(
      session.accessToken,
      `/items/cms_pages?${query({ fields: 'id' })}`,
      {
        method: 'PATCH',
        body: {
          query: {
            filter: unchangedSinceFilter(id, input.expectedUpdatedAt),
          },
          data: body,
        },
      },
    );
  } catch (error) {
    // The update policy pins restorable statuses: a rejection means the row
    // left one after our read (e.g. it was submitted for review meanwhile).
    if (error instanceof DirectusRequestError && error.code === 'forbidden') {
      throw new CmsError(
        'invalid_transition',
        DENIAL_MESSAGE.invalid_transition,
      );
    }
    throw error;
  }
  const updated = parseRow(
    listSchema(z.object({ id: z.uuid() })),
    patched,
    'cms_pages restore',
  ).data;
  if (updated.length === 0) {
    throw new CmsError('stale_write', STALE_WRITE_MESSAGE);
  }

  return getPageDetail(session, id);
}
