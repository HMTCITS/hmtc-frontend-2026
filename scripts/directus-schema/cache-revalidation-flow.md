# Directus Flow: cache revalidation

This runbook configures the non-SQL Directus Studio Flow that notifies both
frontend environments when an editor updates CMS content. It complements the
handler in `src/app/api/cms/revalidate/route.ts` and the contract in
`src/lib/cms/api-contract.ts`.

## Prerequisites

- Directus 11.1.2 Studio access as an administrator.
- A strong random `CMS_REVALIDATE_SECRET` configured at runtime on **both**
  frontend deployments. Use the same secret in the Directus sender.
- The public base URLs for the staging and production frontends. Read these
  from the deployment configuration; do not guess them.
- The self-contained Run Script in
  [`cms-revalidate-run-script.js`](./cms-revalidate-run-script.js). Directus
  11.1.2's sandbox has neither Node `crypto` nor Web Crypto/TextEncoder; this
  script computes HMAC-SHA256 using vanilla JavaScript over the ASCII JSON
  contract. Its signature was checked inside the local Directus sandbox
  against Node's `node:crypto` implementation.

Do not store the secret in a public URL, log message, request body, or this
repository. Restrict Flow editing and export access to Directus administrators.

## Configure in Studio

Create an **Action (Non-Blocking)** Event Hook for each collection below. Keep
each target environment in its own Flow so a failure delivering to one frontend
does not prevent the other Flow from running.

| Flow                                              | Event                             |
| ------------------------------------------------- | --------------------------------- |
| `CMS cache revalidation — pages — staging`        | `cms_pages.items.update`          |
| `CMS cache revalidation — pages — production`     | `cms_pages.items.update`          |
| `CMS cache revalidation — redirects — staging`    | `cms_page_redirects.items.update` |
| `CMS cache revalidation — redirects — production` | `cms_page_redirects.items.update` |
| `CMS cache revalidation — settings — staging`     | `cms_site_settings.items.update`  |
| `CMS cache revalidation — settings — production`  | `cms_site_settings.items.update`  |

For each Flow:

1. Choose **Event Hook → Action (Non-Blocking)**, the collection and the
   `items.update` event. Do not use a blocking hook: cache delivery must not
   roll back an editor's saved change.
2. Add a **Run Script** operation. Paste the contents of
   `cms-revalidate-run-script.js` into the code editor. In the script, set
   `COLLECTION` to the collection selected by this Flow, then replace
   `REPLACE_WITH_SHARED_RANDOM_SECRET` with the same secret used by both
   frontend deployments. For an update event the script reads `$trigger.keys`,
   preserves UUIDs as strings and integer keys as numbers, and constructs the
   strict `{ collection, keys }` body. Give this operation the key `signer`.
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

The collection is fixed in the script and by each Event Hook; do not accept an
arbitrary collection name from a user-supplied field. Do not add `tags` or
other properties to the request body: the endpoint rejects them. The script
uses only sandbox-safe JavaScript built-ins, and the real secret must only be
entered in Studio; never commit it or export the Flow with the secret.

## Verify

1. Confirm both runtime environments have `CMS_REVALIDATE_SECRET` set to the
   same value used by the signer. Restart/redeploy the frontend containers if
   their runtime environment changed.
2. In each Flow, use the Studio test/run controls if available and inspect the
   operation result. A successful delivery returns HTTP `200` with
   `{ "revalidated": <count> }`. A `401` means the signature or secret differs;
   a `422` means the body does not match the contract.
3. In Studio, edit and save a published `cms_pages` item. Confirm both target
   Flow logs show a `200` response.
4. Request the corresponding published page on both frontend environments
   before and after changing a visible field in Studio. Confirm both responses
   show the new content without a deployment. Also edit one redirect and one
   site setting and confirm their corresponding Flow runs succeed.
5. If either delivery fails, correct the Flow and save the item again (or
   replay the Flow with its original event data). Action hooks do not undo the
   CMS update when a frontend is unavailable.

The handler expires page-ID plus route tags for `cms_pages`, redirect tags for
`cms_page_redirects`, and settings tags for `cms_site_settings`. Tags are
derived server-side; the Flow must never send tag names.
