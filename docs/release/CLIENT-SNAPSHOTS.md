# Client snapshots · configuration format 2

**Settings → Workspaces → Client snapshots** moves reusable structure between independent installations. Administrators select local assets, inspect the portable JSON and download it. Give that document to the authorised destination administrator through an approved channel. Ownvero CRM has no cross-client session, background connection or remote deployment credential for this operation.

The destination administrator pastes the document and selects which categories to install. **Review configuration** shows dependencies and omitted bindings. **Install configuration** applies that selection atomically. Each owner can install a given selection once per active deployment. The deployment number identifies new copies. A changed configuration installs separate copies. Keep the earlier set until review is complete. The tool never automatically replaces a published asset.

| Selection | What travels | Destination review |
|---|---|---|
| Pipeline | Currency, ordered outcomes, probabilities, ageing and required fields | Name the new stages. No source owners, companies or deals travel. |
| Form | Visible field types, required flags, step numbers, widths, standard CRM targets and choice counts | Replace numbered fields and choices. Restore consent copy, validation, conditions, quiz rules and notifications. Custom field targets are unmapped. |
| Page | Bundled page template key | Restore copy, navigation, metadata, assets, domain and booking choice. |
| Funnel | Linear sequence of 2–20 bundled page template keys | Every step gets a new local draft page. Branching funnels are refused. |
| Workflow | Bundled workflow template key | Review every action, audience, trigger, destination and schedule locally. |
| Email | Bundled email template key | Compiles a draft with the destination brand. Check content and rendering. |
| Overview | Personal widget order and visibility | Off by default on import. Selecting it replaces only your personal layout. Reload Overview after install or rollback. |

One item per category can travel in each document. When a form and pages are installed together, the new local form fills all template form slots. Otherwise bind a form locally. Drafts stay unpublished. A pipeline appears in Sales immediately. Existing content and custom code stay local. Earlier single-pipeline files still use **Pipeline snapshots**. New legacy exports substitute generic names for custom labels.

## Reversal

The most recent 50 receipts appear under **Your deployment history**. Select **Roll back** to archive unchanged copies and restore the prior personal layout. The service compares saved hashes, checks for later use such as deals or published versions, and rejects the operation when it finds a conflict. If blocked, inspect dependencies in each affected workspace. Keep any records with downstream activity. After rollback, review the document again before installing another copy.

The receipt and audit log remain local. They contain destination identifiers and the receipt can contain the prior layout. Never transfer database rows, backup archives or locally modified JSON in place of the exported document. Protect backups and apply the client's retention policy.

## Verification

Run `node --import tsx --test test/unit/workspace-admin.test.ts test/unit/workspace-snapshots.test.ts` for administrator denial, redaction, migration compatibility, preview changes, duplicate application, remapping, rollback and local conflict coverage. The preview journey F07-05 exercises the phone layout. Two-host production acceptance and independent content review remain separate.

The [source](evidence/v31/f07/source.json) and [destination](evidence/v31/f07/destination.json) ran in separate Node 24.22.3 processes against two fresh in-memory PostgreSQL databases. The source and migration trees matched. The only transferred application input was the 1,528-byte [structural configuration](evidence/v31/f07/portable.json). The check covered seven categories, 14 manifest entries, private marker exclusion, rejection of a non-administrator and three altered payloads, stale preview, duplicate apply, reversal, selective installation and an edit conflicting with rollback. The counts for users, deals, submissions and messages stayed unchanged at the destination.

Run `sh docs/release/evidence/v31/f07/check.sh /tmp/ownvero-crm-snapshot-check` from a Git checkout with installed development dependencies. Supply an unused output path. The [comparison](evidence/v31/f07/verify.py) checks the operator, source hashes, schema and payload between runs. These checks invoke application handlers directly. They do not exercise separate physical machines, login or network isolation.
