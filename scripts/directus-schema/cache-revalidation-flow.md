# Directus Flow: cache revalidation

This runbook configures the non-SQL Directus Studio Flow that notifies both
frontend environments when an editor updates CMS content. It complements the
handler in `src/app/api/cms/revalidate/route.ts` and the contract in
`src/lib/cms/api-contract.ts`.

## Prerequisites

- Directus 11.1.2 Studio access as an administrator.
- A strong random `CMS_REVALIDATE_SECRET` configured at runtime on both
  frontend deployments and on the Directus container. All three must use the
  same value.
- Directus container setting `FLOWS_ENV_ALLOW_LIST=CMS_REVALIDATE_SECRET`.
  Restart Directus after changing its environment.
- The public base URLs for the staging and production frontends. Read these
  from the deployment configuration; do not guess them.
- The self-contained Run Script in
  [`cms-revalidate-run-script.js`](./cms-revalidate-run-script.js). Directus
  11.1.2's Run Script operation passes allow-listed variables as `data.$env`
  and exposes them to the isolated script as `process.env`; the versioned
  source confirms the allow-list is included in Flow data and copied into the
  Run Script sandbox. The same source confirms Flow action events pass their
  event metadata as `$trigger`. The script computes HMAC-SHA256 using vanilla
  JavaScript over the ASCII JSON contract because the sandbox has no Node
  `crypto` or Web Crypto/TextEncoder. Local signer checks against Node's
  `node:crypto` implementation passed 6/6 before this change; the updated
  script's standalone smoke checks pass 8 cases. Directus 11.1.2 source:
  [`api/src/flows.ts`](https://github.com/directus/directus/blob/v11.1.2/api/src/flows.ts)
  and
  [`api/src/operations/exec/index.ts`](https://github.com/directus/directus/blob/v11.1.2/api/src/operations/exec/index.ts).
  Event metadata shapes are defined in
  [`api/src/services/items.ts`](https://github.com/directus/directus/blob/v11.1.2/api/src/services/items.ts):
  create emits `key`; update/delete emit `keys`.

Do not store the secret in a public URL, log message, request body, or this
repository. Restrict Flow editing and export access to Directus administrators.

## Configure in Studio

Create an **Action (Non-Blocking)** Event Hook for each collection below. Keep
each target environment in its own Flow so a failure delivering to one frontend
does not prevent the other Flow from running.

| Flow                                              | Collection           | Events                                         |
| ------------------------------------------------- | -------------------- | ---------------------------------------------- |
| `CMS cache revalidation — pages — staging`        | `cms_pages`          | `items.create`, `items.update`, `items.delete` |
| `CMS cache revalidation — pages — production`     | `cms_pages`          | `items.create`, `items.update`, `items.delete` |
| `CMS cache revalidation — redirects — staging`    | `cms_page_redirects` | `items.create`, `items.update`, `items.delete` |
| `CMS cache revalidation — redirects — production` | `cms_page_redirects` | `items.create`, `items.update`, `items.delete` |
| `CMS cache revalidation — settings — staging`     | `cms_site_settings`  | `items.create`, `items.update`, `items.delete` |
| `CMS cache revalidation — settings — production`  | `cms_site_settings`  | `items.create`, `items.update`, `items.delete` |

For each Flow:

1. Choose **Event Hook → Action (Non-Blocking)**, the collection and all three
   event scopes: `items.create`, `items.update`, and `items.delete`. Do not use
   a blocking hook: cache delivery must not roll back an editor's saved change.
2. Add a **Run Script** operation. Paste the contents of
   `cms-revalidate-run-script.js` into the code editor unchanged. It reads the
   collection from the event metadata, validates it against the three allowed
   collections, reads `CMS_REVALIDATE_SECRET` from `$env`, and constructs the
   strict `{ collection, keys }` body. Create supplies `$trigger.key` (one key);
   update and delete supply `$trigger.keys` (an array). The script normalizes
   both forms and preserves UUIDs as strings and integer keys as numbers. Give
   this operation the key `signer`.
3. Keep the returned `body` and `signature` together in the Flow data chain. The
   script serializes once and signs those exact bytes; do not reconstruct the
   body after signing.
4. Add a **Webhook / Request URL** operation:
   - Method: `POST`
   - URL: `<environment-base-url>/api/cms/revalidate`
   - Header `Content-Type`: `application/json`
   - Header `X-CMS-Signature`: `{{ signer.signature }}`
   - Request body: `{{ signer.body }}` as the raw body string
5. Save and activate the Flow. Repeat for all six rows, using the staging URL
   in staging Flows and the production URL in production Flows.

Set `CMS_REVALIDATE_SECRET` and `FLOWS_ENV_ALLOW_LIST=CMS_REVALIDATE_SECRET`
in the Directus container's runtime environment. Set the same secret in both
frontend containers. Restart Directus and redeploy/restart the frontends after
changing their environments. Do not put the secret in Flow script code,
operation options, request URLs, request bodies, or logs. `$env` is available to
Flow scripts, so restrict Flow editing/export permissions to administrators.
Do not add `tags` or other properties to the request body: the endpoint rejects
them. The script uses only sandbox-safe JavaScript built-ins.

## Verify

1. Confirm both runtime environments have `CMS_REVALIDATE_SECRET` set to the
   same value used by the signer. Restart/redeploy the frontend containers if
   their runtime environment changed.
2. In each Flow, use the Studio test/run controls if available and inspect the
   operation result. A successful delivery returns HTTP `200` with
   `{ "revalidated": <count> }`. A `401` means the signature or secret differs;
   a `422` means the body does not match the contract. Confirm the Run Script
   input contains `$env.CMS_REVALIDATE_SECRET` without logging or displaying
   its value.
3. In Studio, edit and save a published `cms_pages` item. Confirm both target
   Flow logs show a `200` response.
4. Create, edit, and delete a redirect in Studio; confirm the staging and
   production redirect Flows each return `200` for all three operations. Also
   create, edit, and delete a page and a site setting and confirm their Flow
   runs succeed. Request the corresponding published page and redirect on both
   frontend environments before and after each change; confirm the new state
   appears without a deployment.
5. If either delivery fails, correct the Flow and save the item again (or
   replay the Flow with its original event data). Action hooks do not undo the
   CMS update when a frontend is unavailable.

The handler expires page-ID plus route tags for `cms_pages`, redirect tags for
`cms_page_redirects`, and settings tags for `cms_site_settings`. Tags are
derived server-side; the Flow must never send tag names.
