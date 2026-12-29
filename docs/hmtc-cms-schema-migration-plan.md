# HMTC CMS — Directus Schema Migration Plan

**Status:** **M1, M2, M3, M5, M6, M7, M8, M10 and M12 applied to production 2026-10-19; M9 applied 2026-11-03 (migration `003`); access policies applied 2026-12-29 (migrations `004` and `005`).** M4 is a documented no-op; M11 is superseded by R2 — `003` removes the public read on `cms_pages`.
**Deliverable:** Specification §17 item 2 ("Directus schema migration plan with rollback strategy")
**Companion:** `docs/hmtc-cms-decisions.md` (**the decision log — read this first**), `docs/hmtc-cms-phase-0-report.md`, `docs/hmtc-cms-implementation-specification.md`, `docs/audits/hmtc-cms-data-fetching-audit.md` (rev. 2)
**Target:** Directus 11.1.2 at `https://directus.hmtc-its.com`
**Date:** 2026-10-19

> **Updated 2026-12-29 — `004` and `005` are APPLIED to production.** They add the CMS roles and policies, the department-scope triggers and editor uploads to Public Assets. Preceded by `pg_dump` (`~/directus-backups/pre-004-20261229-225033.sql` on the host), followed by `docker restart directus`. The reader user now has the role `nextjs-reader`, and the older hand-made policy of the same name is deleted (backup: `~/directus-backups/pre-reader-role-20261229-225249.sql`). To undo everything, run the down files in reverse order, then give the reader user a read-only policy again: `004` down leaves it without access.
>
> **Updated 2026-11-03 — `003` is APPLIED to production.** It adds `cms_page_revisions`, `cms_preview_grants` and the `cms_pages` revision pointers, enforces M9 with CHECK constraints (vocabularies from R4/R6/R8), and deletes the public read on `cms_pages` (R2). Preceded by `pg_dump` (`~/pre-003.sql` on the host), followed by `docker restart directus`; anonymous `GET /items/cms_pages` now returns 403.
>
> **Updated 2026-10-19 — `001` and `002` are APPLIED to production.** See `scripts/directus-schema/`. M1, M2, M3, M5, M6, M7, M8, M10 and M12 are done; **M4 is a no-op; M11 already satisfied; M9 is deferred (N3).** ⚠️ **Operational rule: restart Directus after any DDL executed outside it.** Directus does **not** store `is_unique`/`is_nullable` in `directus_fields` (verified — those columns do not exist), it **introspects** Postgres — but the introspection is **cached in memory**, so out-of-band DDL is invisible until the cache rebuilds. Always `docker restart directus` and re-verify before trusting Studio or the REST API.
>
> **Scope note.** Phase 0 (Track B) was strictly read-only — no collection, field, index, relation, role, policy or permission was touched. The M2/M6/M12 changes were applied afterwards, on explicit approval, via the tracked SQL in `scripts/directus-schema/`.

---

## 1. Why this migration is cheaper now than it will ever be again

The CMS tables are empty:

| Collection                                                                                                  | Rows             |
| ----------------------------------------------------------------------------------------------------------- | ---------------- |
| `cms_departments`                                                                                           | **9** (seeded)   |
| `cms_pages`, `cms_prokers`, `cms_templates`, `cms_site_settings`, `cms_page_redirects`, `cms_review_events` | **0**            |
| All 6 `cms_form_*` collections                                                                              | **0**            |
| `cms_department_memberships`                                                                                | **0**            |
| `directus_files`                                                                                            | ≥ 1 (test asset) |
| `directus_users`                                                                                            | 1 (admin)        |

Two migrations below are trivial against an empty table and expensive against a populated one:

- **M2 (`cms_pages.slug` global uniqueness)** — a uniqueness change on a populated table requires detecting and resolving collisions first, which means a content-owner decision per collision.
- **M4 (`cms_pages.proker` required)** — making a column `NOT NULL` fails outright if any existing row is null.

**Recommendation: complete the schema migration before authoring any proker content.** The window is open now and closes on first publish.

---

## 2. Migration inventory

| ID      | Item                                                              | Origin           | Blocking decision        | Risk |
| ------- | ----------------------------------------------------------------- | ---------------- | ------------------------ | ---- |
| **M1**  | `field_type_snapshow` → `field_type_snapshot`                     | S1               | ✅ **APPLIED**           | —    |
| **M2**  | `cms_pages.slug` unique constraint                                | S2               | ✅ **APPLIED**           | —    |
| **M3**  | `cms_pages.slug` / `department` / `proker` / `status` nullability | S6 (generalised) | ✅ **APPLIED**           | —    |
| **M4**  | `cms_pages.proker` required semantics                             | S3               | ✅ Q8/Q12 → **no-op**    | —    |
| **M5**  | `cms_prokers.department` nullability                              | Q12              | ✅ **APPLIED**           | —    |
| **M6**  | `cms_department_memberships` grant uniqueness                     | B5               | ✅ **APPLIED** (N7 open) | —    |
| **M7**  | Department slug canonicalisation                                  | F14              | ✅ **APPLIED**           | —    |
| **M8**  | Field interfaces for Directus Studio                              | S4               | ✅ **APPLIED** (partial) | —    |
| **M9**  | Enum enforcement for status vocabularies                          | S5               | ✅ **APPLIED** (`003`)   | —    |
| **M10** | `cms_site_settings` singleton enforcement                         | S7               | ✅ **APPLIED**           | —    |
| **M11** | Public-role row-level rule for published content                  | Q9               | ✅ **superseded** (R2)   | —    |
| **M12** | Page FK delete semantics → `ON DELETE RESTRICT`                   | FK review        | ✅ **APPLIED**           | —    |

---

## 3. Migration detail

### M1 — `field_type_snapshow` typo ✅ **APPLIED**

**Problem.** `cms_form_answers.field_type_snapshow` should read `field_type_snapshot`. Confirmed to be the live API field name, so any generated TypeScript type inherits the misspelling.

**Change.** Rename the field to `field_type_snapshot`.

**Why now.** Zero rows in `cms_form_answers`. Once form submissions exist, the rename becomes a data migration plus a coordinated code change.

**Forward (Directus).** Directus has no field-rename endpoint. The safe sequence is: create `field_type_snapshot` → copy values → drop `field_type_snapshow`. With zero rows, this is two metadata operations.

**Rollback.** Recreate `field_type_snapshow` and drop `field_type_snapshot`. Lossless while empty.

**Verify.** `directus_read-fields` on `cms_form_answers` shows `field_type_snapshot` and not `field_type_snapshow`.

**Note.** Forms are deferred (specification §15), so this is **not** a first-release blocker — but it is a one-minute fix while the table is empty. Doing it later costs more.

---

### M2 — `cms_pages.slug` uniqueness ✅ **APPLIED**

**Problem.** `cms_pages.slug` is **globally unique** (`is_unique: true`, indexed), while content is year-scoped (`edition_year` is required and indexed). A slug such as `welcome-party` therefore cannot exist in both the 2026 and 2027 editions — which contradicts the edition model in `DESIGN.md` §14 and `src/lib/config.ts`.

**Decision (Q8): one page per proker-year.** The route stays three segments. `parent_page` remains in the schema but is not part of the URL model for the first release.

```text
Route:   /{department.slug}/{proker.slug}/{edition_year}
Change:  drop  UNIQUE (slug)
         add   UNIQUE (department, proker, edition_year)
         slug becomes non-unique display/SEO metadata (or is dropped)
```

**Consequence for the route builder.** `cms_departments.slug` and `cms_prokers.slug` are **already globally unique**, so the tuple is constructible from those two slugs plus `edition_year` — no page-level slug is needed in the URL. Note this makes the department segment decorative for _uniqueness_ purposes; it is kept for readabability and canonical structure.

**✅ APPLIED 2026-10-19** via `scripts/directus-schema/001-page-identity-and-grants.up.sql`.

```sql
ALTER TABLE cms_pages DROP CONSTRAINT cms_pages_slug_unique;
CREATE UNIQUE INDEX cms_pages_department_proker_year_unique
  ON cms_pages (department, proker, edition_year);
```

`cms_pages_slug_index` (plain btree on `slug`) was intentionally kept — slug is still the lookup key for redirects and breadcrumbs, it is just no longer unique.

**Verified after applying:** `cms_pages_slug_unique` is gone, `cms_pages_department_proker_year_unique` exists, and `directus_read-fields` reports `slug.is_unique = false` — **but only after `docker restart directus`**, confirming the schema-cache behaviour described in the banner.

**Rollback.** `…down.sql` — restores `UNIQUE (slug)`. **Only safe while `cms_pages` has no duplicate slugs**, which is exactly what this migration permits.

---

### M3 — Nullability drift on `cms_pages` ✅ **APPLIED**

**Problem (generalises S6).** Four of the seven fields that Directus marks `required` are `is_nullable: true` in the database:

| Field          | `meta.required` | `is_nullable` | Consistent? |
| -------------- | --------------- | ------------- | ----------- |
| `title`        | true            | false         | ✅          |
| `page_type`    | true            | false         | ✅          |
| `edition_year` | true            | false         | ✅          |
| `slug`         | true            | **true**      | ❌          |
| `department`   | true            | **true**      | ❌          |
| `proker`       | true            | **true**      | ❌          |
| `status`       | true            | **true**      | ❌          |

Directus `required` is **application-level metadata**; it does not imply a `NOT NULL` constraint. The database therefore permits rows that the application considers invalid, and no generated type can be trusted for these fields.

**Change.** Align the database with the intended contract — `ALTER COLUMN … SET NOT NULL` for the four fields — **after** M2/M4 settle `slug` and `proker`.

**Forward.** `SET NOT NULL` per column.

**Rollback.** `DROP NOT NULL` per column. Lossless (removing a constraint cannot lose data).

**Verify.** Directus `directus_read-fields` reports `is_nullable: false` for all four.

**Interim rule until migrated.** Treat **every** Directus `required` field as possibly `null` in application types, and validate with Zod at the boundary. This is the safe default regardless of migration timing.

---

### M4 — `cms_pages.proker` required semantics ✅ **RESOLVED — no migration**

**Problem.** `cms_pages.proker` is `required: true`, so **every page must belong to a proker**. Standalone pages — landing, `/info`, About, Contact — have no valid value.

**Decision (Q8 + Q12 + specification §5): narrow the scope.** The CMS manages **proker pages only**; unrelated public content stays hardcoded. This matches the specification's own guidance — _"Avoid fake/sentinel relations without a clear need."_

**Consequence: M4 is a no-op.** Leave `proker` required. Recorded here as an **accepted limitation, not an oversight.** The constraint will bite the moment someone wants an editor-managed landing page; widening the model later means making `proker` nullable, requiring `department` + `edition_year` instead, and adding a department-only branch to the route builder.

---

### M5 — `cms_prokers.department` nullability ✅ **APPLIED**

**Problem.** `cms_prokers.department` is `is_nullable: true` and indexed, but **not required**. A proker may therefore exist with no department — in which case `/{department}/{activity}/{year}` **cannot be constructed at all**.

**Decision (Q12): make it required.** `SET NOT NULL` on `cms_prokers.department`.

**Forward.** One `SET NOT NULL`. Zero rows, so no backfill needed.

**Rollback.** `DROP NOT NULL`.

**Verify.** Attempt to insert a proker without a department (expect failure).

**Note.** Because `cms_prokers.slug` is globally unique, department-scoping is not enforced by uniqueness — only by this `NOT NULL` plus application validation. If a future requirement is "two departments may each have a proker named `open-house`", the unique constraint must also become `(department, slug)`.

---

### M6 — Department membership grants ✅ **APPLIED — constraint in place; vocabulary still open (N7)**

**Problem.** `cms_department_memberships` cannot express the specification's §4 permission matrix:

| Field             | Type             | Unique    | Indexed |
| ----------------- | ---------------- | --------- | ------- |
| `department`      | uuid             | **false** | true    |
| `user`            | uuid             | **false** | true    |
| `membership_role` | string (no enum) | false     | false   |
| `is_active`       | boolean          | false     | false   |

- **No composite unique on `(user, department)`** → the same grant can be created repeatedly. Duplicate rows make "which departments can this user edit?" ambiguous.
- **`membership_role` is an unconstrained free string** → no vocabulary to validate against.

**Change.**

```text
add    UNIQUE (user, department)
add    CHECK / application-level validation for membership_role
       (proposed vocabulary: 'editor' | 'reviewer' | 'publisher' | 'template_maintainer')
```

**Q11 — resolved and applied.** Directus has no native composite-unique support, so this went in as direct SQL (`001-…up.sql`) rather than a migration extension — the extension added plumbing without adding durability, since `extensions/` is an empty persisted volume and the DB is a persisted volume too.

**App-side handling is still required.** A composite-constraint violation surfaces as a generic `400`; map it to a field-specific message in the Route Handler. Confirmed live: the violation reports as

```text
ERROR: duplicate key value violates unique constraint
       "cms_department_memberships_user_department_unique"
```

**✅ APPLIED 2026-10-19.** Verified by a rolled-back negative test: inserting the same `(user, department)` twice fails with the constraint name above, and the transaction leaves zero rows.

**Still open (N7).** `membership_role` remains a free string. The permission matrix cannot be validated against it until a vocabulary is agreed.

**Rollback.** Drop the index; revert `membership_role` to a free string. **Check for duplicates before rolling back a unique index.**

---

### M7 — Department slug canonicalisation ✅ **APPLIED**

**Problem (F14).** `cms_departments.slug` is documented as the route segment (_"Contoh: /internal-affairs"_) but does not match the repository's routes:

| `cms_departments.slug`         | Repo route under `src/app/`    | Status                                             |
| ------------------------------ | ------------------------------ | -------------------------------------------------- |
| `internal-affairs`             | `internal-affairs/`            | ✅                                                 |
| `student-welfare`              | `student-welfare/`             | ✅                                                 |
| `student-social-development`   | `student-social-development/`  | ✅                                                 |
| **`research-technology`**      | **`research-and-technology/`** | ❌ **404 generator**                               |
| `creative-media-information`   | —                              | ⚠️ no route yet                                    |
| `external-affairs`             | —                              | ⚠️ no route yet                                    |
| `student-talent-interest`      | —                              | ⚠️ no route yet                                    |
| `student-resource-development` | —                              | ⚠️ no route yet                                    |
| `enterpreneurship-development` | —                              | ⚠️ **misspelled** — should be `entrepreneurship-*` |

**Change.** Correct `research-technology` → `research-and-technology`, and `enterpreneurship-development` → `entrepreneurship-development`. Decide whether the four route-less departments should exist yet.

**Forward.** Two field-value updates on 9 rows.

**Rollback.** Revert the two values. Capture the pre-migration values first.

**Verify.** `grep` the corrected slugs against `src/lib/config.ts` `PROKER_BASE_PATHS` and the `src/app/` directory list — all must resolve.

**Note.** This is a **content** change to a seeded table, not a structural one. Because `cms_prokers` is empty, no cascade is needed. `DESIGN.md` §14 and `src/lib/config.ts` remain the routing source of truth (B4); this migration only makes the database agree with them.

---

### M8 — Directus Studio field interfaces ✅ **APPLIED** (status vocabularies only)

**Problem (S4).** Every `cms_*` field has `"interface": null`, so Directus Studio renders raw inputs — including `cms_pages.blocks` as a **plain JSON textarea**.

**Change.** Configure sensible interfaces: `select-dropdown` for the status vocabularies, `input-multiline` for descriptions, `file-image` for `featured_image` (already set), relation display templates for `department`/`proker`/`template`.

**Important.** Setting an interface on `blocks` **does not** create a visual block editor, and must not be mistaken for one. Per the specification, the typed block editor lives in Next.js and the app owns the block schema. A raw JSON textarea in Studio is acceptable _provided_ Studio is not treated as a page-composition tool — and app-side validation is the real guarantee.

**Forward.** Metadata-only changes via the Directus schema API.

**Rollback.** Set `interface` back to `null`. Purely presentational; no data impact.

**Verify.** Open each collection in Studio and confirm the intended control renders.

---

### M9 — Enum enforcement for status vocabularies

**Problem (S5).** `cms_pages.status`, `cms_pages.page_type`, `cms_forms.status`, `cms_form_versions.status`, and `cms_review_events.action` are plain `varchar` columns whose allowed values exist **only in the field `note`**. Nothing enforces them — not the database, not the API.

**Change.** Two layers, both recommended:

1. **Application layer (required, no migration).** Zod schemas enforcing the documented vocabularies, plus server-side legal-transition checks. This is where the specification's workflow rules must live regardless (§6, §12).
2. **Database layer (optional).** `CHECK` constraints mirroring the vocabularies.

**Recommendation:** implement (1) unconditionally; treat (2) as optional, since adding a new status later then requires a migration.

#### Canonical vocabularies (from the field notes)

```text
cms_pages.status           draft | in_review | changes_requested | published | archived
cms_pages.page_type        (unconstrained — needs its own definition)
cms_forms.status           draft | published | closed | archived
cms_form_versions.status   draft | published | retired
cms_review_events.action   submitted | approved | changes_requested | unpublished | archived
```

⚠️ **`cms_pages.page_type` has no documented vocabulary at all** — the note is empty. This must be defined before M2/M9 can be completed, and it affects routing. Added as **Q14**.

**Rollback.** Application-layer validation reverts with code. `CHECK` constraints drop cleanly.

---

### M10 — `cms_site_settings` singleton ✅ **APPLIED**

**Problem (S7).** `id` is a plain `integer` primary key with no singleton guarantee; the API can return multiple rows. Application code would then need to guess which is canonical.

**Change.** Enforce exactly one row: either a `CHECK (id = 1)` constraint, or defensive "select and validate exactly one canonical record" in the data layer.

**Recommendation.** Both — the constraint for integrity, defensive selection because the app should not silently pick a row.

**Forward.** Zero rows, so insert the canonical row as part of the same change.

**Rollback.** Drop the constraint; the row can remain harmlessly.

**Verify.** `GET /items/cms_site_settings` returns exactly one row.

---

### M11 — Public-role row-level rule for published content ✅ **RESOLVED — already configured**

**Origin:** Track B (§3.4 of the Phase 0 report), not the audit.

**The situation.** The public role can read `cms_pages` and `cms_forms` directly:

```text
GET https://directus.hmtc-its.com/items/cms_pages   →  200  {"data":[]}
```

Read is **all 23 fields** (including `status`, `blocks`, `published_by`). Create/update/delete are all **403**. Filtering on **every** probed field is **403**.

**Decision (Q9): the rule is already configured.** Confirmed by the operator in Directus Studio. **No permission change is required.**

**Why this was worth chasing.** Had no rule existed, the first draft authored in Directus would have been world-readable at `/items/cms_pages`, bypassing Next.js entirely — defeating the specification's §12 criterion _"Draft and in-review pages are never returned by public queries."_ Next.js-side status filtering remains required as **defence in depth**, but the authoritative control is the Directus policy, not the application.

⚠️ **One behavioural verification is still outstanding**, because it cannot be observed on an empty table. See below.

**Verify — must be done after the first draft exists.** An empty result is indistinguishable from a correctly filtered one, so the policy has to be confirmed by behaviour, not by reading it:

1. Inspect the rule in Studio — done (Q9).
2. **Once the first draft exists:** `curl …/items/cms_pages` must **not** return it.
3. Publish, then confirm the page **does** appear.

If step 2 returns the draft, **stop and fix before authoring more content.** This is the only §12 acceptance criterion that cannot be verified on an empty database.

**Rollback.** Removing the rule **exposes drafts** — treat it as a security-relevant revert.

---

### M12 — Page FK delete semantics → `ON DELETE RESTRICT` ✅ **APPLIED**

**Problem found during the migration.** `cms_pages.department` and `cms_pages.proker` were both `ON DELETE SET NULL`, and both columns are meant to become `NOT NULL` (M3). That combination is incoherent: once the columns are `NOT NULL`, `SET NULL` makes a delete fail with a confusing not-null violation instead of doing something sensible.

Worse, `cms_prokers.department` is `ON DELETE CASCADE`, so deleting a **department** cascades to its prokers, which then try to `SET NULL` on their pages — so department deletion would have failed transitively, with an error naming the wrong table.

**Applied.** Both page FKs switched to `ON DELETE RESTRICT`:

```text
cms_pages.proker_foreign      → ON DELETE RESTRICT
cms_pages.department_foreign  → ON DELETE RESTRICT
```

**Consequence the team must know:** a proker or department that has pages **cannot be deleted**. The delete fails cleanly and the transaction rolls back. That is the intended protection — it prevents silently orphaning published pages — but retiring a proker becomes an archival operation, not a delete.

**Rollback.** `…down.sql` restores `SET NULL`.

---

## 4. Sequencing

```text
✅ DONE — 001 (scripts/directus-schema/001-page-identity-and-grants.*.sql)
  M2   slug uniqueness  → UNIQUE (department, proker, edition_year)
  M6   membership uniqueness → UNIQUE (user, department)
  M12  page FKs → ON DELETE RESTRICT

✅ DONE — 002 (scripts/directus-schema/002-nullability-slugs-interfaces.*.sql)
  M1   field_type_snapshow → field_type_snapshot (column + metadata)
  M3   SET NOT NULL on slug / department / proker / status
  M5   cms_prokers.department SET NOT NULL
  M7   department slug canonicalisation
  M8   select-dropdown + choices on the six status/action fields
  M10  cms_site_settings singleton (CHECK id = 1 + seeded row)

✅ DONE — 003 (scripts/directus-schema/003-revisions-preview-grants.*.sql), 2026-11-03
  M9   enum enforcement (CHECK constraints)
  —    cms_page_revisions, cms_preview_grants, cms_pages revision pointers
  —    public read on cms_pages removed (R2, supersedes M11)

NOT A MIGRATION
  M4   no-op — scope narrowed to proker pages
```

**M11 is deliberately outside the structural sequence.** It is a permission check, not a schema migration, and it is already satisfied (Q9) — only one _behavioural_ verification remains, and that is a **precondition for creating the first page**, not part of a rollout.

---

## 5. Global rollback strategy

### Principles

1. **Snapshot first.** Take a full logical backup of the Directus database **and** an export of Directus's own configuration (`directus_collections`, `directus_fields`, `directus_relations`, `directus_permissions`) before any migration. Directus keeps its schema metadata in those tables — a database restore that misses them leaves Directus desynchronised from the physical schema.
2. **Migrate through Directus, not around it — with one exception.** Use the Directus schema API, Studio, or a tracked migration extension, so `directus_fields`/`directus_relations` stay consistent. An ad-hoc `psql`/`ALTER TABLE` run against the database will silently desync Directus's metadata and produce a UI that disagrees with reality. **The exception is composite unique indexes (M2, M6):** Directus has no metadata representation for those, so there is nothing to desync — but they must still go through a versioned migration extension rather than a manual statement, so the change is tracked, reviewable and reversible. See `docs/hmtc-cms-decisions.md` §4.
3. **Additive before destructive.** Add the new constraint or column, verify, then remove the old one — never drop first.
4. **One migration, one commit, one rollback script.** Each of M1–M10 is independently revertible. Do not bundle.
5. **Record the "before" state in the commit message** (constraint definitions, field metadata, row values). A rollback you cannot describe is not a rollback.
6. **Rollback rehearsal on a restored copy** before applying anything to production.

### Per-migration rollback

| Migration | Mechanism                                          | Data loss risk                             |
| --------- | -------------------------------------------------- | ------------------------------------------ |
| M1        | Recreate old field, copy back, drop new            | None while empty                           |
| M2        | Drop composite index, restore single-column unique | ⚠️ **Fails if collisions were introduced** |
| M3        | `DROP NOT NULL`                                    | None                                       |
| M4        | Restore `required` metadata                        | None                                       |
| M5        | `DROP NOT NULL`                                    | None                                       |
| M6        | Drop unique index, revert to free string           | ⚠️ Check for duplicates first              |
| M7        | Restore two slug values                            | Capture originals first                    |
| M8        | Set `interface` back to `null`                     | None                                       |
| M9        | Drop `CHECK` constraints / revert Zod              | None                                       |
| M10       | Drop constraint                                    | None                                       |
| M11       | Remove rule                                        | 🔴 **Exposes drafts — security revert**    |

---

## 6. What this plan deliberately does not migrate

| Not migrated                                | Why                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Legacy `api.hmtc-its.com` resources         | Decommissioned — galleries/users/requests/uploads/repositories return 404. Nothing to migrate _to_.                                                           |
| The 5 NocoDB form handlers → `cms_forms`    | A separate workstream (specification §15). M1 only prepares the field name.                                                                                   |
| `cms_departments` beyond the two slug fixes | 9 rows are correct and in use.                                                                                                                                |
| Directus Content Versioning                 | No version data exists, and the specification has not settled whether native versioning or a hand-rolled `status` + `cms_review_events` workflow is intended. |
| Roles and policies beyond the public role   | Not enumerable with the available tooling (§7). Must be inspected in Studio.                                                                                  |
| Asset privacy                               | M11 covers page drafts. Asset visibility is **fully public today** and needs its own decision (Q10) — see §7.                                                 |

---

## 7. Decisions

Live decisions, open questions and deferrals are tracked in **`docs/hmtc-cms-decisions.md`** — deliberately in one place, so this plan, the Phase 0 report and the specification cannot drift out of sync.

Status at the time of writing:

| Migration           | Blocked by            | State                                                         |
| ------------------- | --------------------- | ------------------------------------------------------------- |
| M1, M3, M7, M8, M10 | —                     | ✅ Ready to execute                                           |
| M2                  | Q11 approach (N1, N2) | ✅ Unblocked — **Option A** chosen (one page per proker-year) |
| M4                  | —                     | ✅ **No-op** — scope narrowed to proker pages                 |
| M5                  | —                     | ✅ Ready — make `department` required                         |
| M6                  | N1, N2, N7            | 🟡 Awaiting confirmation of the extension approach            |
| M9                  | N3                    | ⛔ Deferred — `page_type` vocabulary undefined                |
| M11                 | —                     | ✅ Already satisfied — one behavioural check outstanding      |

**The single check to run before authoring content:**

```bash
curl -s https://directus.hmtc-its.com/items/cms_pages | jq '.data | length'   # must be 0 once a draft exists
```

See M11 for the full procedure.

---

## 8. Evidence

All constraints, nullability, and row counts below come from read-only MCP calls and unauthenticated HTTP probes performed in Phase 0:

```bash
# Schema (directus_read-collections, directus_read-fields — MCP, read-only)
#   cms_pages, cms_prokers, cms_departments, cms_department_memberships,
#   cms_templates, cms_form_answers

# Permission surface (unauthenticated)
curl -s https://directus.hmtc-its.com/server/specs/oas | jq -r '.info.version'   # → 11.1.2
curl -s -o /dev/null -w '%{http_code}\n' https://directus.hmtc-its.com/items/cms_pages      # → 200
curl -s -o /dev/null -w '%{http_code}\n' https://directus.hmtc-its.com/items/cms_departments # → 403
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://directus.hmtc-its.com/items/cms_pages \
     -H 'Content-Type: application/json' -d '{"title":"x"}'                                  # → 403
curl -s -o /dev/null -w '%{http_code}\n' 'https://directus.hmtc-its.com/items/cms_pages?filter[status][_eq]=draft'  # → 403
```

**No mutation of any kind was performed against Directus.** No credentials were transmitted, and none appear in this document.

---

## 9. 005 — `directus_files` create for CMS editor (task B10)

**Status: applied to production 2026-12-29.** File: `005-access-policies-files.{up,down}.sql`.

`POST /api/cms/assets` (task B10) forwards editor uploads to Directus with the
acting user's token. Migration 004 grants no `directus_files` access at all, so
Directus rejects every upload with 403 without this migration.

| Item       | Value                                                           |
| ---------- | --------------------------------------------------------------- |
| Grant      | `directus_files.create` on policy **CMS editor** (`586ae88a-…`) |
| Constraint | `folder = Public Assets` (`3141e283-…`, fixed by the seed)      |
| Fields     | `*` — the multipart `file` part is not a row field              |
| Read side  | same folder, so the upload route can read back the new record   |

Apply steps are the standing ones (AGENTS.md §13): `pg_dump` snapshot first,
apply, then `docker restart directus` (N8). Locally `pnpm directus:setup`
applies it automatically (migrations 003+ are replayed on top of the snapshot).
