# OVELIO 3.0 verification · 11 December 2026

**Development evidence. External release and redistribution are on hold.** [Capability register](../../CAPABILITIES.md) · [Competitive and upstream review](../../COMPARISON.md) · [Defects](../../DEFECTS.md) · [Security and distribution](../../security_best_practices_report.md) · [Operator runbook](../../RECOVERY.md) · [Checkpoint log](../../../rebuild/OVELIO-3-TRACKER.md#7-continuation--11-december-2026)

The results here cover the 11 December stack. See [12 December workspace verification](../experience/README.md) for the later application build, browser checks and PostgreSQL restart.

## Release decision

| Gate | Decision | Basis |
|---|---|---|
| Internal engineering evaluation | **GO in an isolated ARM64 lab** | The tested application can run locally with synthetic accounts, Mailpit and a separate Compose project. Continue engineering and controlled acceptance on this branch. No customer trial is cleared. |
| Commercial use or redistribution | **NO-GO** | The owner has yet to approve distribution terms. Component findings, tenant access boundaries, provider approvals and missing agency capabilities remain open. |
| Stable release or production deployment | **NO-GO** | Address the [open defects](../../DEFECTS.md), reproduce the stack gates on native AMD64, check final distribution digests, complete provider and load testing, and obtain manual accessibility and user acceptance. |

The [register](../../CAPABILITIES.md) scores 61 verified, 32 partial, 17 missing and six externally blocked product outcomes. Two exclusions leave 116 applicable outcomes. Equal weighting gives 52.6% local coverage. No complete vendor-wide equivalence has been established. Including operations, the full 127-row register contains 65 verified, 35 partial, 17 missing, eight blocked and two excluded checks.

## Scope and provenance

Local Apple Silicon, Node 22.23.4, npm 10.9.9 and Playwright Chromium. The Linux stack uses a disposable ARM64 Linux VM with hardware virtualisation, Docker Engine and the repository’s Compose services. The V2 comparator is [0e6318a](https://github.com/Ownvero/OVELIO/tree/0e6318a6498879cbf0eb2730e0ab1d1a0958f207). The V3 continuation starts at [d4eb8e9](https://github.com/Ownvero/OVELIO/tree/d4eb8e962862cb495eedd3d59c32038217207544). External services were never used to deliver mail, charge cards, deploy a demo or publish a release. No hosted CI result is counted here.

| Revision | Local checks and results |
|---|---|
| d4eb8e9 | Lint, typecheck and production build passed. Unit suite 483 passed, one failure JRN-34 because the test scheduled a campaign in the past. Browser suite 184 passed and one intentional skip. See C01 in the defect register. |
| [3c22b3c](https://github.com/Ownvero/OVELIO/tree/3c22b3caffea777d984cb97b3d062b340b291c13) | Lint, typecheck and production build passed. All 513 unit tests passed. Preview suite 192 passed, one intentional skip for the desktop-only Create menu on mobile. No browser retries in that run. [Named results](test-results.tsv) and [source index](test-index.tsv). |
| [3f2cac1](https://github.com/Ownvero/OVELIO/tree/3f2cac1c2fbaf963f9ada041280994ae61da0b82) | Runtime delta from the full preview pass is confined to MJML divider rendering. After the fix, affected lint, typecheck, all eight O3E-03–10 tests and all 2,151 independent catalogue renders passed. Figures below distinguish the complete earlier suite from these targeted rechecks. |
| [ccda337](https://github.com/Ownvero/OVELIO/tree/ccda337cd47569a2c3baeb94b3f4e7fecca6272d) | Final image. Lint, types, host production build and the clean Compose build passed. Nine affected BI tests and one keyboard browser test passed. The [deployment record](compose/README.md) covers all 12 integration assertions, all three console browser journeys and a marketer CSV comparison. |

## Browser evidence

- The signed-in preview reported developer_preview and embedded storage before auditing. Authentication, success status and exact route matching are mandatory. The current navigation exposes 56 unique destinations across seven workspaces. Empty or hidden routes outside the navigation require separate journeys.
- Axe ran at [1440 × 900](axe-1440x900.json), [768 × 1024](axe-768x1024.json) and [390 × 844](axe-390x844.json). All 168 scans completed without a reported violation or timeout. The script applies WCAG A/AA rule tags through WCAG 2.2 AA, excluding embedded frames. It covers the loaded state of each destination. Keyboard shortcuts and several keyboard journeys also have named tests. Manual focus, assistive technology, zoom, client rendering, errors and user acceptance remain open.
- [Catalogue measurements](catalogue.tsv) cover 313 emails, 252 pages and 152 sections at all three widths. The [offline browser script](../../../../test/audit/catalogue.mjs) renders sandboxed frames without network access. Two media-only sections were inspected as graphics. The first run found 29 mobile overflows. After the divider change, zero renders overflowed, failed to show text or graphics, or reported broken image elements. Representative contact sheets were visually reviewed. This does not certify every variant, email client, sample claim or recipient-specific merge. The 50 campaign kits have independent O3E-11–15 checks.
- [Listmonk and local SMTP evidence](listmonk.md) includes a corrected 27-recipient campaign, deterministic A/B membership, observed redirect counts and the opt-in archive timing caveat. The first unconfirmed test subscription attempted the engine’s default SMTP connection. That connection timed out before SMTP exchange. A local-only sink was configured and checked before sending any campaign.

The [interaction inventory](interaction-inventory.csv) groups 9,498 visible control instances into 3,160 route, name, role and target combinations. All 168 captures returned 200. No document overflow, page errors or missing names were recorded. The static spec matcher found 42 potential action matches and 3,118 render-only entries. Name matching is a discovery aid and does not prove execution or persistence. [Capture counts](capture.tsv) include each viewport separately.

### Button exercise and follow-up

The [desktop exercise](control-exercise.json) covers all 56 navigation destinations in two runs. After an interruption, the first run contributed only 38 completed routes. A fresh preview covered the other 18. The exercise samples the first three instances of a repeated role and name. It is limited to the button-like selector in [the runner](../../../../scripts/exercise-controls.ts). Links and form fields have separate checks.

| Initial result | Count |
|---|---:|
| Dialog, list, menu or expansion | 364 |
| API request observed | 84 |
| DOM or selection change | 13 |
| Navigation | 2 |
| No effect detected | 26 |
| Could not click reliably | 20 |
| Excluded by destructive or external-action name filter | 53 |
| Total | 562 |

All 46 uncertain cases received [individual follow-ups](control-rechecks.json). The evidence retains the first follow-up failures. Six lead buttons had punctuation spacing in their accessible names and the favourites filter gained a count. The corrected selectors passed. Two lifecycle bars genuinely had no action. The [keyboard regression](../../../../test/e2e/preview/o3f-funnel.spec.ts) now checks all three drawer counts, linked contacts and Escape. BI-05a checks deduplication, secondary contacts and deal timing. The affected nine BI tests, lint, typecheck, production build and the new Playwright journey passed at ccda337. The recheck also confirms search values, switched radio choices, keyboard drag activation and cancellation, clipboard changes, saved favourites and draft navigation.

Of 126 unique internal non-API links, 123 returned 200 directly. The three legacy audience and campaign routes returned 307. Each resolved to the exact expected local destination with status 200. The [targeted state check](axe-funnel-states.json) also visited the funnel and its three open drawers at all three widths. No automated violations or document overflow were reported in 12 states. The default page overlaps the earlier sweep. A response, DOM change or open panel alone cannot establish successful persistence. Neither the 53 exclusions nor every role and nested action has exhaustive coverage.

## Database and supply chain

The [Compose record](compose/README.md) preserves the initial V2 and V3 failures, the runtime fix and the final deployment checks separately. See [eight image scans](IMAGES.md) for the runtime change and operating system findings. The [database ledgers](compose/migrations.tsv) show V2 with 44 entries, upgraded V3 with 53, recovered V2 with its original 44, and a clean isolated V3 with 53. [Restart, restore and isolation](compose/health.json) passed. Review both application and engine components before distribution.

[PostgreSQL recovery](postgres-recovery.txt) exercised 44 V2 and 53 candidate migrations, a failed migration with ledger rollback, retry, checksum rejection and restore to a fresh database. The separate PostgreSQL 17.3 server reports an x86_64 Darwin build. This cannot establish native Linux AMD64 support. [Snapshot packaging](snapshot-tests.txt) covers key mismatch, payload substitution, corruption, missing files, overwrite refusal, successful verification and staged file cleanup. These tests are separate from full image recovery.

See the [CycloneDX SBOM](sbom.cdx.json), [804 licence declarations](licenses.tsv), [full audit](npm-audit.json), [production audit](npm-audit-production.json), [third-party notices](../../../../NOTICE.md) and [external-provider requirements](../ovelio-3/live-providers.md). An unauthorised root licence, live account success or human acceptance must never be inferred from these files.

## Reproduce locally

Use an isolated clean checkout. In the console directory, install Node 22, PostgreSQL command-line tools, age and Playwright Chromium. The database failure rehearsal needs Git history. Run Compose verification only with disposable credentials and test data.

```sh
npm ci
npm run lint
npm run typecheck
node --import tsx --test --test-concurrency=2 test/unit/*.test.ts
npm run build
npm run test:e2e:preview
node --import tsx test/audit/catalogue.mjs test-results/catalogue
sh scripts/test-pg-recovery.sh
sh scripts/test-encrypted-backup.sh
npm audit --json
npm audit --omit=dev --json
```

For the three viewport checks start a separate preview with `OVELIO_DEV_PREVIEW=true node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3216`. Keep all engine and production variables unset. In another terminal run the following commands. Stop the sample server when finished.

```sh
base=http://127.0.0.1:3216
for size in 1440x900 768x1024 390x844; do
  node --import tsx scripts/axe-sweep.ts --base "$base" --viewport "$size" --out "test-results/axe-$size.json"
done
node --import tsx scripts/capture-ui.ts --base "$base" --out test-results/capture
node --import tsx scripts/interaction-inventory.ts test-results/capture/controls.json test-results/inventory.csv
node --import tsx scripts/exercise-controls.ts --base "$base" --out test-results/exercise.json
# Start a fresh embedded preview on the same port before these context-sensitive checks.
node --import tsx test/audit/control-recheck.mjs "$base" test-results/capture/controls.json test-results/recheck.json
node --import tsx test/audit/funnel-state.mjs "$base" test-results/funnel-states.json
```
