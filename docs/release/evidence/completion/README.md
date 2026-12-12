# V3 integration evidence · 12 December 2026

[Consolidated draft](https://github.com/Ownvero/OVELIO/pull/7) · [Scope](../../CAPABILITIES.md) · [Defects](../../DEFECTS.md) · [Image review](IMAGES.md) · [Provenance](../../COMPARISON.md)

**Hold the release.** Runtime source `c0de032a07d4b2e20b16d18c93f6b7f2c2331d5b` includes the worker update. Next output was built from `3fa8fd1`. Only a worker script, browser fixture and progress notes changed between them. Later documentation commits do not alter this runtime. Evidence was collected across the revisions below. No CI, live-provider acceptance or independent audit is claimed.

## Regression record

| Run | Outcome | Qualification |
|---|---|---|
| Recovered 7558dd2 | npm ci, production build, 540/540 units in 143.047 s, 218/219 preview browser checks in 19.6 min | Previous reports of 518 and 209 apply to earlier checkpoints. The UX-24 compact-table test timed out at 60 seconds here. The 44 → 54 migration rehearsal passed. |
| Baseline native services | 10/12 tests including nested assertions after local proxy correction | First attempt hit gateway proxy errors. Native workflow queue consumption was missing. Mautic rejected the internal asset address. |
| Integrated application | Full lint, type check and build succeeded. 592/592 unit tests in 322.490 s. | F18-08 added later. All six company prospect tests passed separately. Final focused lint, type and 38 delivery and consent checks passed. Do not add overlapping checks to the full-suite count. |
| Integrated embedded browser at e639f50 | 226/229 first pass in 19.6 min, including UX-24 at 390 px | F18-07 rejected an ISO date, IQ-11 lost its sample contact after prior imports, IQ-20 timed out. The date validator and test recipients were corrected. A cold-start single-prospect retry still missed the dialog deadline. F18-05, F18-07, IQ-11 and IQ-20 passed together on the revised build in 24.3 s, unchanged timeouts. All 229 cases have a passing observation across runs. |
| Native engines | 13 distinct passing tests across the integrated and targeted runs, including three nested mailbox assertions | First pass stopped five top-level cases at the login throttle. Separate local test operators, no relaxed limits. Changing a role now yields 401 for the old session and 403 for a freshly signed-in analyst. Extended engine run verified private destination refusal only. Approved remote asset and hook creation were not exercised. |
| Queue and native browser | Two of three browser cases passed initially. CSV import missed its 60 s wait and passed in 34.8 s on retry. Native browser tracking and deep links including links/pixels passed. | Two newsletter checks exceeded the segment wait under load. After removing repeated directory reads, the real workflow completed in 185.654 s with local SMTP, list membership, bulk mail, unsubscribe and welcome automation. The final five-minute complete-pass pause was added before the CSV retry. No sustained-load guarantee. |
| UX and catalogue | [18 route/viewport checks](accessibility.json) across 1440, 820 dark and 390 px. No reported axe violations or horizontal overflow. | Public access uses branded HTML with no console theme. The initial harness expected a theme there and returned nonzero. The scope check was corrected. No manual WCAG certification. The offline gallery rendered 313 emails, 252 pages and 152 sections at three widths, 2,151 renders with zero flagged overflow, empty content or broken images. All 50 campaign kits remain present. Real mail clients were not tested. |

Commands included `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e:preview`, `npm run test:integration`, `npx playwright test test/e2e/console.spec.ts`, `node --import tsx scripts/check-rc-ui.ts` and `node --import tsx test/audit/catalogue.mjs test-results/catalogue`. Set `OVELIO_TEST_CHROMIUM` to a suitable Chromium executable. Use only fresh synthetic environments. The attached evidence set retains the failure records.

## Journeys and limits

- IQ-25 exercises captured lead, booking, proposal, payment, onboarding and renewal. Payment confirmation uses a signed Stripe fixture. IQ-20 verifies proposal and deposit interactions in the browser.
- Synthetic Mautic contacts and segments reached Listmonk and Mailpit. A withdrawal excluded the recipient on the next send. Tracking and attribution were tested separately. No proof of a full campaign-to-paid-conversion join.
- ORD-01–11 cover repeated orders, trial, fulfilment, access, delayed lessons, refunds, moderation, referrals and erasure. ORD-06 exercises a customer on a phone-sized browser. The site-to-live-checkout-to-course chain remains open.
- F02, F03 and F07 verify no session in client links, invitation controls and pipeline transfer. Provisioning, two independent customer browsers, transfer and full snapshot transport remain open.
- [Local data volume](PERF-01.json), [engine HTTP measurements](engine-reads.json) and [100,024 Mautic contacts](bench-directory.json) have different populations. The exact AMD64 package passed 80 timed directory reads on the isolated engine copy. See [performance notes](../../PERFORMANCE.md).

## Installation and recovery boundaries

On Linux AMD64, rootless Docker VFS required flattened copies of the upstream Mautic and Umami filesystems and a Node container mounting the build. The stack ran real MariaDB, PostgreSQL, Mautic 7.2.2, Listmonk 6.2.0, Umami 3.5.0, Caddy and Mailpit. Proxy exclusions covered local checks and service names. The Mautic consumer ran in the web container and tests invoked its console jobs. No stock cron or dedicated Mautic worker container. Real deployment checks ran on e639f50 and 627ad7c with the subsequent worker correction. No unmodified multi-architecture production installation was proven.

PostgreSQL 17.12 passed [44 → 62](upgrade-v2.txt) and [54 → 62](upgrade-v3.txt) including failed migration rollback, checksum rejection, restart and restoration to the source schema. The first incremental rehearsal had a V2-only assertion about the setup table. The replacement compares the complete source table-name inventory and ledger checksums. Both rehearsals then passed.

Age 1.2.1 packaging tested wrong key, swapped, damaged and incomplete payloads and overwrite refusal. Real encrypted backup and verification passed with a lightweight tar helper using the same Mautic volumes. The reduced stack needed a manual restart because the installer container was absent. The original stack then passed `verify-state.ts persisted`. The fresh restore exhausted disk after database restoration. After freeing temporary build space, we checked the restored database, decrypted and verified the same snapshot again and resumed the volume and credential steps from the restore script. Before and after, counts were 62 migrations, 11 users, 4 deals, 24 contact states, 7 imports and 7 suppressions. Console sessions, unused active invitations and active portal credentials counted zero before signing in. There were no active invitation or portal fixtures to invalidate in that copy.

The packaged AMD64 image itself loaded with the expected config ID and ran against the restored application database. Health returned deployment mode, PostgreSQL and c0de032. Restored login, manifest and both PNG icons returned HTTP 200. This did not start a complete second set of engines. Repeat a full clean, uninterrupted restore including post-snapshot suppression and payment reconciliation on the production host before approval.

## Synthetic preview captures

[Client links on desktop](screens/workspaces-1440-light.png) · [Pipeline review on mobile](screens/settings-workspaces.png) · [Orders on tablet](screens/orders-820-dark.png) · [Deal import on mobile](screens/import-390-light.png) · [Course completion on mobile](screens/portal-access.png)

The final 18-page viewport check passed on the corrected build. All records and payment amounts shown are synthetic.

[Per-case observations](test-results.tsv) include repeated checks, failures and nested tests. Count distinct cases within their named suite only.
