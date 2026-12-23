# Optional Ownvero connections · 14 December 2026

No connection is required to start Ownvero CRM. Each installation should use its own credentials and database. These are inspected source contracts and local tests. No partner or provider account has been authorised for a live exchange.

## Signed agreement receipts

For an independent Ownvero Sign owner configure `OWNVERO_SIGN_OWNER_ID` and `OWNVERO_SIGN_WEBHOOK_SECRET` on this installation. Subscribe only to **envelope.completed** at `POST /api/public/v1/ownvero-sign`. The secret is the Standard Webhooks whsec_ value. Remove the secret and recreate the app to disconnect. A signed message for the configured owner must identify a completed envelope and the matching signed-file path. The five-minute clock tolerance applies to each attempt. The endpoint allows 120 requests per client IP per minute before body parsing. Keep trusted proxy identity headers under administrator control and check provider redelivery on HTTP 429. A repeated delivery ID with changed bytes is refused. The receiver keeps only references, times and a digest. It never fetches a file from a supplied URL or converts a proposal into a sale. An administrator can inspect the last 50 receipts at `GET /api/console/enterprise/receipts` with an authenticated console session. Confirm the document and signer evidence separately in Ownvero Sign.

Source: [Ownvero Sign envelope contract](https://github.com/Ownvero/PACTORA/blob/660c7b1e5b614145a998305aac671e9963788592/src/lib/api/envelope-view.ts#L45-L66), webhooks/deliver.ts lines 102–136, signing.ts lines 4–78, outbox.ts lines 90–112. Local test H04-31 covers wrong owner, changed content, bad path, clock drift, duplicate processing and disabled credentials.

## Revenue attribution to Ownvero Rank

Configure `OWNVERO_RANK_WEBHOOK_URL` to the project's exact HTTPS endpoint, include its origin in `OWNVERO_CRM_WEBHOOK_ORIGINS` and put the signing value in `OWNVERO_RANK_WEBHOOK_SECRET`. Recreate app and worker together. To share a reviewed conversion, an authenticated administrator posts a JSON object with **payment** (the UUID of a non-refunded GBP payment) and **landing** (the approved public HTTPS landing URL) to `/api/console/enterprise/signal` from the configured Origin. Ensure the path itself contains no private information. The server discards fragments and query parameters. The worker rechecks payment state, deployment URL and authorisation version, and signs the value in pence, landing path, event type and stable payment reference. A changed target stops the job. Remove both settings to disconnect. Review failed jobs and the audit log before retrying. Previous exports and subsequent refunds need manual reconciliation. This is a one-way conversion export. Incoming verified SEO data is still open.

[Ownvero Rank handler](https://github.com/Ownvero/Ownvero-Rank/blob/dd54b17dcb0600b6901db580063e6196ec676a7f/apps/api/src/app.ts#L1455-L1570) authenticates the raw request and deduplicates on externalRef per project. G06-31 checks redaction and currency conversion only. HTTP acceptance and replay need a controlled destination.

## Other inspected boundaries

| Source | Contract and state |
|---|---|
| [Conversational Automation](https://github.com/Ownvero/Ownvero-Chat/blob/e0272245bf43e38657f428c986986b9d62e0006b/src/server/integrations.ts#L120-L186) | PARTIAL. Use a dedicated revocable analytics key on /api/v1/events or a separate signed lead hook at /api/public/hooks/{id}. H04-32 verifies request shape and HMAC. A matching email is not proof of marketing consent. Restriction to one website per analytics key and live replay are open. |
| [Ownvero Leads](https://github.com/Ownvero/Ownvero-Leads/tree/a483a7dfce6726a2a875d9ad92e3fa1f608a91af) | VERIFIED for the existing company-only shortlist review. See F18 and IMPORTS.md. No individual outreach. |
| [Workforce](https://github.com/Ownvero/AI-WORKFORCE-OPERATING-SYSTEM/blob/6f8caf16df069b5cd3cb99603df928ec440e38bb/openapi.json) | MISSING. v0.2.0 declares authenticated batches, actions and tasks. Per-object review, action budgets and cross-system grants remain open. |
| [Customer Service](https://github.com/Ownvero/CUSTOMER-SERVICE-OPERATING-SYSTEM/blob/aeea44e3eca9a6f20351567e3655a23a0abbf53c/docs/openapi.json) | MISSING. v0.2.0 tickets, people and commitments require customer identity and disclosure mapping. No mailbox forwarding. |
| [Business-Core](https://github.com/Ownvero/Business-Core/blob/f5737244b4cf29265181c3d8854be8521092af85/packages/platform/src/platform/api-v2.ts) | MISSING. v2 bearer token scopes narrow current base, table and field rights. No tenant or field mapping established. |
| [Video Communication](https://github.com/Ownvero/VIDEO-COMMUNICATION-PLATFORM/blob/f1101cc39855e173eb0c04875d339e0b54d919ca/src/reviewApi.ts) | MISSING. The relative /api/ client and tokenised /s/ links do not establish permission for cross-client media disclosure. |
