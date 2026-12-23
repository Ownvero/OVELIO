# CRM imports and recovery

| Start here | What changes | Recovery |
| --- | --- | --- |
| **CRM → Contacts → Import CSV or XLSX** (`/crm`) | Create contacts or update mapped fields | Review eligible fields within seven days of completion |
| **CRM → Contacts** or **Companies** | Bulk edits to selected records | Check current values and correct individual records |
| **Sales → Import deals** (`/sales/import`) | Create open deals for existing contacts | Archive unchanged, unlinked deals once per batch |
| **CRM → Companies → Prospects** (`/crm/prospects`) | Research privately, then link or create a company | Reconcile uncertain transfers by exact domain |

## Before the first import

Use an active marketer or administrator account. For a deployment, run the normal Compose upgrade on the selected release, including migrations `085_contact_import_changes`, `095_crm_deal_imports` and `099_crm_prospects`. Check the commit, deployment mode and PostgreSQL storage at `/api/health`. Verify the worker is running and the Mautic and Listmonk connections are healthy. Preview uses sample records and processes contact files synchronously.

Keep the same `CONTACT_HMAC_KEY` on the app and worker and with the protected backup configuration. It ties contact identity and suppression checks to email addresses. Follow the [operator runbook](RECOVERY.md) for backup and isolated recovery. After a database restore, reconcile any later withdrawals, erasures and suppressions before enabling delivery.

Use a small synthetic file first. Keep the source file and reports private. Give columns unique headers. For Excel, paste values into the first worksheet, make it visible and format telephone numbers and dates as text. Formulas, encrypted workbooks and oversized expanded sheets can fail validation.

## Contact files and consent

1. Choose **Download CSV template** or supply a UTF-8 CSV or XLSX up to 25 MB. CSV supports up to 200,000 contacts. XLSX supports up to 50,000 data rows, 128 columns and 500,000 cells including the header.
2. Select **Continue** and check the suggested mapping. Map email once. Blank cells are ignored. Separate tags with `|`. Repeated addresses use the first well-formed row after trimming and lowercasing the address. Turn off **Update contacts that already exist** to skip existing addresses.
3. Map `opted_in` only for documented email permission. Supply the source and date per row or use **Consent evidence** for rows sharing the same evidence. Other consent values do not record an unsubscribe. Record withdrawals through the consent controls. Erasure blocks reimport. A file cannot override a suppression or supply fresh permission following a withdrawal.
4. Select **Dry run**. Inspect counts and **Download skipped and failed rows**. This report may contain email addresses. Correct the input before selecting **Import contacts**. The worker rechecks access and current records, so outcomes can differ from the dry run. A failed job can leave successful rows in place.

The server stores the converted contact file for mapping and processing. A completed real run clears the uploaded CSV. A dry run keeps it for the next step. Choose **Discard upload** if abandoning a draft or completed dry run.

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
