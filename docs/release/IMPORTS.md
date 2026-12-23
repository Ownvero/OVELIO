# CRM imports and recovery

| Start here | What changes | Recovery |
| --- | --- | --- |
| **CRM → Contacts → Import CSV or XLSX** (`/crm`) | Create contacts or update mapped fields | Review eligible fields within seven days of completion |
| **CRM → Contacts** or **Companies** | Bulk edits to selected records | Check current values and correct individual records |
| **Sales → Import deals** (`/sales/import`) | Create open deals for existing contacts | Archive unchanged, unlinked deals once per batch |
| **CRM → Companies → Prospects** (`/crm/prospects`) | Research privately, then link or create a company | Reconcile uncertain transfers by exact domain |

## Before the first import

Use an active marketer or administrator account. For a deployment, run the normal Compose upgrade on the selected release, including migrations `085_contact_import_changes`, `095_crm_deal_imports`, `099_crm_prospects` and `120_import_recovery`. Finish active uploads and stop older workers before the upgrade. Deploy the app and worker together. Jobs from an earlier schema lack proof of the operator’s access version and fail on claim or during worker maintenance. This includes abandoned jobs that already exhausted their retries. Review their journal before submitting any remaining rows. Check the commit, deployment mode and PostgreSQL storage at `/api/health`. Verify the worker is running and the Mautic and Listmonk connections are healthy. Preview uses sample records and processes contact files synchronously.

Keep the same `CONTACT_HMAC_KEY` on the app and worker and with the protected backup configuration. It ties contact identity and suppression checks to email addresses. Follow the [operator runbook](RECOVERY.md) for backup and isolated recovery. After a database restore, reconcile any later withdrawals, erasures and suppressions before enabling delivery.

Use a small synthetic file first. Keep the source file and reports private. Give columns unique headers. For Excel, paste values into the first worksheet, make it visible and format telephone numbers and dates as text. Formulas, encrypted workbooks and oversized expanded sheets can fail validation.

## Contact files and consent

1. Choose **Download CSV template** or supply a UTF-8 CSV or XLSX up to 25 MB. CSV supports up to 200,000 contacts. XLSX supports up to 50,000 data rows, 128 columns and 500,000 cells including the header.
2. Select **Continue** and check the suggested mapping. Map email once. Blank cells are ignored. Separate tags with `|`. Repeated addresses use the first well-formed row after trimming and lowercasing the address. Turn off **Update contacts that already exist** to skip existing addresses.
3. Map `opted_in` only for documented email permission. Supply the source and date per row or use **Consent evidence** for rows sharing the same evidence. Other consent values do not record an unsubscribe. Record withdrawals through the consent controls. Erasure blocks reimport. A file cannot override a suppression or supply fresh permission following a withdrawal.
4. Select **Dry run**. Inspect counts and **Download skipped and failed rows**. This report may contain email addresses. Correct the input before selecting **Import contacts**. The worker rechecks access and current records, so outcomes can differ from the dry run. A failed job can leave successful rows in place.

The server stores the converted file for mapping. Runs over 40 rows store the selected columns in 200-row pages with the duplicate and formatting checks. A large real run drops the original CSV when the pages are stored. The worker removes pages at completion or terminal failure. A successful dry run keeps the original file for a subsequent run. Discard abandoned drafts and dry runs. Maintenance removes those records after seven days.

### If the worker stops

- Keep the same database, secrets, worker version and files. An expired ten-minute worker lease can be reclaimed. A heartbeat normally renews the lease every minute. A recovered worker recognises previously confirmed writes and skips uncertain writes.
- Revoking the operator's authority, changing their role or resetting their credentials retires the run. Restoring the role does not restore the grant. Each profile write checks the lease, current user and ownership again. A real run that observes a provider withdrawal while checking opt-in records the restriction even when the row is rejected.
- After eight unsuccessful job attempts the worker closes the import for review. The failed job cannot be restarted from Settings. Download the issue report and check Import history. Counts describe processed rows. The rest of the file can include rows never attempted. Reconcile the original file with the engine and submit only unresolved work after correcting the underlying problem.

### Verify an unconfirmed write

1. Open **Import history → Review → Download rows to check**. The engine may have applied a change before the connection failed. Locate the source row, verify the exact contact ID and inspect the engine's own activity and permission history. Leave uncertain changes alone if you cannot independently establish who wrote them.
2. For a confirmed write, expand **Verify an unconfirmed row**. Enter the original row number and audience contact ID. Acknowledge the independent check and select **Confirm engine write**. This action records the review and checks current restrictions. It never sends a profile patch or records opt-in.
3. The service requires an unambiguous matching address and owner access. Identity changes, erasure, later imports or mapped fields with unrelated edits block reconciliation. Old journal entries without recorded intended values require manual review. For a partial write, only fields observed in the requested state can become eligible for undo.
4. Open the resulting undo review separately. The original issue report remains a record of the failure. **Unconfirmed undo** means the engine did not confirm a restoration. Inspect the engine again before another explicit undo. The worker preserves recorded withdrawals even if restoration fails.


### Undo a contact import

Open **Review undo** after completion or return through **Import CSV or XLSX → Import history → Review**. Marketers see their own uploads and can edit owned or unassigned contacts. Administrators can review other uploads and edit across owners. Only finished real runs with journal entries appear, including partially applied failures. Older imports without recorded changes cannot be reconstructed.

Review the counts, acknowledge that there is no redo and select **Undo eligible changes**. Keep the dialog open. Each request processes up to 100 rows, checking an eight-second time budget between rows. **Pause after this batch** stops further requests. Reopen history to continue before the seven-day window ends.

- Each mapped field must still match the confirmed imported value. A later import touching that field also protects it. If someone edited the phone, undo can still restore the city. The entire tag list counts as one field.
- New contacts keep their email and linked records. Undo clears eligible fields added by the import. Lost access, changed identity or erasure can prevent restoration.
- Undo never reinstates email permission. If the import supplied the current grant, undo suppresses email. A later direct grant takes precedence. Existing withdrawals and upstream restrictions remain effective.
- Use **Download rows to check** to reconcile source row numbers and conflict reasons against the original file. An unconfirmed engine write may have succeeded. Check the contact and its consent history before any retry. Avoid simultaneous direct engine edits because PostgreSQL and Mautic cannot commit a change atomically.

Reviewed rows lose their saved field values immediately, including fields with conflicts. Worker maintenance removes expired change records. This seven-day limit applies to undo. Audit entries, issue reports and backups have separate lifetimes.

## Bulk edits

Select records on the current page. The server accepts up to 100 contacts for stage and tag changes, or 500 records for owner changes. Assign an active team member or clear ownership on contacts or companies. Contacts also support adding or removing a tag and **Set stage**. Marketers can change their own or unassigned records. Administrators can change records across owners. Reassignment can remove your own edit access.

Choose a published lifecycle stage or **No stage**. The server compares each contact with the stage shown when selected and checks the result after writing. Review the changed, unchanged, edited elsewhere and unconfirmed counts. Refresh and inspect the remaining selection before retrying. Some changes can succeed independently. Contact import undo does not roll back these operations.

## Deal files

Choose an active pipeline with an open stage. Upload up to 250 deals in a CSV or XLSX of up to 2 MB. Only mapped columns are sent with the file name and mapping details.

1. Map **Deal name**, **Contact email** and **Stage**. Each email must resolve to one existing contact assigned to you or unassigned, including for administrators. Map every source stage to an open stage. Satisfy its required fields.
2. Use the pipeline currency, a nonnegative value with up to two decimal places, whole-number probability from 0 to 100 and a close date in `YYYY-MM-DD` format. Blank deal amounts default to zero and blank probabilities use the stage setting.
3. Choose **Preview deals**. Resolve duplicate name and contact pairs in the file or active deals in the pipeline. Correct all errors before importing. The preview expires after 30 minutes. If the data changes, preview again.

Confirmation rechecks the batch and creates the deals together under your ownership. It leaves contacts and consent unchanged and starts no workflows or sends. If the response is lost, check **Your imports** before uploading again.

Only the importer can choose **Undo import → Archive unchanged deals**. The receipt lists skipped source rows. Edited, reassigned, already archived or linked deals stay in place, including deals with tasks, appointments or invoices. A repeated undo returns the same receipt. Review skipped deals individually.

## Company prospects

Choose **Add prospect** and record company facts, a public domain, source reference and the licence or written permission covering research and CRM use. Confirm those rights yourself. Omit personal details and private links. Search by name, domain or city and filter by industry, country or status. **Enrich** updates industry, city and country for a ready prospect and adds a dated source entry.

**Ownvero Leads CSV** optionally reads an authorised, unmodified shortlist export in the browser, up to 250 rows and 2 MB. Project and outreach exports are unsupported. The reader skips person rows, duplicate domains and entries missing a valid website or dated source. Review each company before saving. Only company facts, source origin and observation date, plus your permission details, are submitted. This is a file exchange without live discovery or automatic enrichment.

**Add to CRM** links a company whose website domain matches exactly, or creates a company. An existing company must be yours or unassigned. Resolve competing matches or ownership conflicts in CRM first. Research notes stay private. No person or marketing permission is created. If creation is uncertain, choose **Check CRM**. It looks for an exact match without issuing another create request. Inspect CRM manually if no match appears.

**Suppress domain** permanently blocks that domain in Prospects across the installation. It leaves existing CRM companies and channel permissions unchanged.

## Worker scheduling and verification

The production worker reserves one two-row consumer for bulk uploads and two single-row consumers for short uploads of up to four rows. Idle consumers take other imports. A worker can process up to four rows concurrently. Each lease yields after 40 rows or the first group to finish after two seconds. A slow engine request can exceed that budget. The row checkpoint and lease release commit together. General jobs, including withdrawals, still have a separate consumer. See [scheduler tests](../../test/unit/worker-fairness.test.ts) and [recovery cases](../../test/unit/aud-undo.test.ts).

The [synthetic queue run](evidence/v31/import-queue.json) used native PostgreSQL 17.12 with 76 migrations on a shared AMD64 host. It staged 100,000 input rows in 3.33 s, checked a duplicate across pages and revoked access before processing. It then ran four 1,000-row imports alongside 60 single-row imports and 60 suppression jobs. One expired lease was reclaimed. All 4,060 profile changes were journalled and no pending work or staged pages remained. Elapsed time was 198.55 s. Single-row p95 reached 2.38 s and suppression p95 reached 1.03 s.

This run used real SQL with local engine fixtures and synthetic delays. It predates final changes to withdrawal handling, undo interruption and final-page recovery. It establishes neither real Mautic latency nor completed delivery for 100,000 contacts. Repeat against authorised isolated engines before closing C15 or C28. The [earlier mixed workload](PERFORMANCE.md) used different services and cannot establish a speedup here.

To reproduce the fixture, use an empty Linux test host with PostgreSQL 17 tools on PATH, no provider settings and an unprivileged account. The following creates a private socket-only cluster. Keep its directory private. After reviewing results, retire the disposable cluster according to your data-handling procedure.

```sh
set -eu
umask 077
socket=$(mktemp -d /tmp/ov-import.XXXXXXXX)
initdb -D "$socket/data" --locale=C --encoding=UTF8 --auth-local=trust --auth-host=reject
pg_ctl -D "$socket/data" -o "-k $socket -c listen_addresses=''" -l "$socket/log" -w start
trap 'pg_ctl -D "$socket/data" -m fast -w stop' EXIT
createdb -h "$socket" bulk
export DATABASE_URL="postgresql://$(id -un)@localhost/bulk?host=$socket"
export OWNVERO_CRM_ADMIN_EMAIL=owner@example.test
export OWNVERO_CRM_ADMIN_PASSWORD="$(openssl rand -hex 24)"
export CONTACT_HMAC_KEY="$(openssl rand -hex 32)"
node --import tsx scripts/migrate.ts
OWNVERO_CRM_IMPORT_BENCH=synthetic node --import tsx scripts/bench-contact-imports.ts
```

GitHub Actions uses the same fixture with a separate database named `bulk` in the temporary PostgreSQL service. Only the exact workflow loopback address and test credentials are accepted when `GITHUB_ACTIONS=true`. Do not use the populated sales benchmark database or configure providers. The runner discards the service after the job.
