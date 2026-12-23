# V3.1 integration record · 14 December 2026

**Internal.2 remains on hold.** The [remediation register](docs/release/REMEDIATION.md) records the baseline rerun, permission boundaries, interrupted-import journal, fairness measurements, installation and rollback checks, publication inventory and remaining security work. The migration ledger adds 118–124 after all 75 original files. The 97-row product register remains a separate scope assessment. No merge, tag or public release.

**HOLD.** Use [the current decision](docs/release/V31.md), [outcome matrix](docs/release/MISSION.md), [defects](docs/release/DEFECTS.md) and [acceptance procedure](docs/release/ACCEPTANCE-31.md) before the historical records below. Dedicated branch `codex/ovelio-v3.1-completion-20261214` extends PR 7. No changes to main, root terms or applied migrations.

| Lane | Integrated changes | Verification boundary |
|---|---|---|
| CRM and access | 101 delegation, 110 departments, 115 estimates, 117 access retirement | Active-owner checks, revocation and billing tests cover selected paths. Universal read isolation still open. |
| Studio | 100 audience holdback, 112 shared navigation | Local click and publication checks. [B11 Mailpit run](docs/release/evidence/v31/b11/METHOD.md) passed with a shortened deadline. Verify the full waiting period and cross-client rendering. |
| Delivery | 102 inbox channels, 105 client delivery, 111 Page and ad records, 113 snapshots | Local contracts and [structural import across two databases](docs/release/CLIENT-SNAPSHOTS.md#verification). Provider grants and independently deployed capacity remain open. |
| Commerce | 107 order items, lessons, assessments and activity | Local entitlement tests. Payment and operational review required. |
| Platform | 109 queue classification, 116 partner receipts, native clients, recovery | PostgreSQL upgrade and restore passed for 44, 54 and 62 migration sources. An [uninterrupted encrypted rehearsal](docs/release/evidence/v31/native/native-summary.md) passed on AMD64 with deployment overrides. Native rollback and clean installations remain open. |

[Acceptance and performance](https://github.com/Ownvero/Ownvero-CRM/actions/runs/49408695979) passed on 2f3091b with 643 unit cases, 243 preview cases, 13 service cases, three deployed browser journeys, restart, isolation and backup restoration. The application matches b7b5a5f. Rehearse the supplied archives independently and repeat on native ARM64. The [decision](docs/release/V31.md) distinguishes CI, overrides, fixtures and unverified gates.

The earlier backlog remains traceable. Resolve the current blocker list against the exact code and package digests before changing status.

# V3 integration record · 12 December 2026

Release remains on hold. Work is on `codex/ovelio-v3-completion-20261212`. Use synthetic records and local sinks. Preserve independent installations, no shared customer database, no credentials or backup data in Git.

## Recovery and ownership

Read all 24 remote branch tips, six PRs and the 345-commit graph. `7558dd24451420f912c633f87d704b5f0a451d4e` contains main, PR 6 and the previous V3 changes. Nine non-ancestor engineering branches have no unmatched right-side patches under `git log --cherry-pick --right-only HEAD...REF`. PR 5 remains distinct. Preserve its proposed terms for owner review separately. The current tree has newer notices, dependency evidence and runtime packaging. Do not apply its proposed root grant automatically.

Principal owns integration, security, measurement and release evidence. Reserved additive migrations 081 platform, 085 import journal, 089 delivery, 095 opportunity batches, 096–097 commerce, 098+ integration. Reference engines are read-only. Do not edit applied migrations. The original [tracker](docs/rebuild/Ownvero-CRM-3-TRACKER.md), [capabilities](docs/release/CAPABILITIES.md) and [defect register](docs/release/DEFECTS.md) remain the evidence ledger.

## Acceptance backlog

Each item requires an authorised path and denial tests, persistence across reload, a usable empty/error state and the named evidence. These are closure conditions, not claims of delivery.

| IDs | Acceptance |
|---|---|
| Defects C11, C12 | Parallel mailbox export during writes without failure or unauthorised rows. Measure links/pixels on native stack with timing and errors. |
| Defects C14, C15 | Recheck actors on reads, writes and jobs. Exercise connection-time egress, session revocation, import conflicts and current consent. Verify across real engines. |
| Defects C16–C19 | Record provider approvals, human UAT and hardware separately. Obtain distribution approval and independent review. Inventory and resolve exact platform image findings. Keep prior fixes under regression. |
| A06–09, A16, A22 | Round-trip typed fields, bulk tags/stages, joined segment predicates, scoring actions, inline edits and cross-channel timeline with permissions. |
| A13–14, A30 | Preview mapped records, commit once, preserve provenance, reverse changed and unchanged batches safely. Deny foreign records, stale sessions and jobs. |
| A25, A29 | Version estimates through accepted invoices, verify signed checkout/refund replay and reconcile actual balances. |
| B02, B08, B11 | Verify editor history and responsive clients, recurring feed approval, disjoint sample, winner timing and single remainder. |
| B13–16 | Signed events, suppressions, ambiguous handoff holds, auditable retries, attributed reporting and real relay acceptance. |
| C02, C06, C12–14 | Exercise nested layout and reusable site navigation, publish rollback, canonical/sitemap, custom TLS and controlled media on real domains. |
| D05, D08, D12 | Exercise consent at execution, re-entry races, versioned exits, deterministic logs, outcomes and retry boundaries. |
| E01, E04–05, E07–09, E12, E14 | Cross-channel triage with per-thread rights, revocation, call/recording consent, inbox load, approved provider round trips, calendar conflicts and review moderation. |
| F01–04, F07–08 | Isolate client stacks, exercise switched login and revoked invitations, verify erasure, portable configuration without secrets or customer data, idempotent selective remap and branding. |
| F10, F12–16 | Separate orders, paid access, revoked customer sessions, lesson progress, moderated discussions and refund-safe referral ledger. |
| F11, F17–18 | Test approved posts with receipts, budget reads, reviewed actions and consent-safe prospect imports with documented source rights. No live publication or spending. |
| G06, G09–12 | Trace attributable results, review catalogue and four viewport/theme states, keyboard, screen reader, installation and native device checks. |
| H02–04, H08–09 | Session lifecycle, real OIDC, media/network restrictions, native AMD64 stack recovery, source inventory, scans and rights disposition. |

## Checkpoints

* Baseline at 7558dd2 on Linux AMD64, Node 24.22.3. Clean npm install, 540/540 unit tests (143.047 s), 219 Playwright cases discovered. Historical 518 and 209 counts describe an earlier run. Baseline production build and Compose acquisition started separately.
* PostgreSQL 17.12 AMD64 reproduced 44 → 54, injected failure, retry, checksum rejection, restart and V2 restore. Workflow security checks reproduced five overlapping enrolments, a still-active demoted publisher and an unsafe address classification. The first targeted suite passed 41 checks. Expanded journey checks passed 39/40, then 12/12 in the corrected file after connecting the test wait to its required exit. Mautic adapter suite passed 26/26. See C11, SEC-C03–04 and D08. Guarded DNS lookup and production HTTPS origin approval are independent checks. Egress policy is a deployment change.
* The Docker VFS driver copies whole layers. Stopped the initial concurrent image pull before exhausting storage. Using flattened evaluation layers with original commands and filesystem for local runtime checks. Scan original registry manifests separately. Do not redistribute these evaluation images.
* Integrated 58c88b0, 4a99219, 3e031b2, f9af56e, 4cee5b1, c77c397, 144343f and 7488ada. F02/F03/F07 add personal client links, independent login, expiring single-use non-admin invitations and one-pipeline snapshots with reviewed stage remapping. Three targeted access tests pass. Client links confer no access and cannot suspend another installation. Snapshots do not yet cover the other asset types.

## Integrated checkpoint on 12 December

- Recovered 7558dd2 and ran 540/540 unit tests, 218/219 browser checks (UX-24 timeout), 44 → 54 migration rehearsal. After the gateway proxy correction, INB-01 through INB-04 passed on the baseline. The Mautic welcome queue and internal URL fixture failed. Retain these failures.
- Integrated A07/A13/A14/A30, B13–15, F01–04/07, F10/12–16/18 and C11/C14/D08 changes. Operator notes cover imports, uncertain delivery, portal and commission boundaries. The integrated build at e639f50 compiled, with 229 preview checks running.
- PostgreSQL 17.12 rehearsed 44 → 62 and 54 → 62 with a failed migration, retry, checksum failure, restart and restore. The first incremental harness assumed setup_steps did not exist in the source. Compare the original table inventory instead. Both rehearsals now pass. Local age envelope negatives passed. [PERF-01](docs/release/evidence/completion/PERF-01.json) measures local projections, not Mautic volume.
- Captured seven [upstream image indexes](docs/release/evidence/completion/pins.tsv) and both platform manifests. Generated fourteen vulnerability-enabled CycloneDX inventories. Distribution remains blocked.

## Integration corrections

The 627ad7c deployment reports PostgreSQL mode. Mixed HTTP reads completed with 100 successes, ten in flight and five fixtures per analytics type. INB-03 had expected a live session after role change. The revised assertions require a 401 from the revoked session, a 403 after fresh analyst login and another forced login on promotion. All four real mailbox checks then passed.

Initial browser checks found an observed date in the Ownvero Leads receipt looked like a phone number to the server. F18-08 checks origin and calendar validity separately and still refuses phone numbers and paths. The six prospect unit checks pass. Re-run the failing browser journey on the corrected build. The original UX-24 baseline timeout passed integrated at 6.5 s. Eighteen viewport snapshots with automated accessibility checks found no reported violations or overflow. Public access uses its own branded light page. The tablet search hint was shortened after visual inspection.

Seven upstream service images are now pinned to multi-platform indexes. H09 still blocks release. Ordered deployment scripts and operator documents are under review.

## Worker and browser follow-up

* The full integrated unit run passed 592/592 in 322.490 s. Focused prospect checks including F18-08 passed 6/6. A cold preview took over ten seconds on the first write. F18-05 and F18-07 passed together with normal timeouts after the validator fix. ORD-06 and F02/F07 passed on both builds.
* Under parallel load, newsletter synchronisation missed its 60 s check twice and the production browser import timed out. Removed repeated directory reads from the reconciliation scheduler, left the current suppression checks inside syncContact, and paced complete directory passes separately from suppression polling. Consent and prelaunch tests passed 38/38. The live integration and import retries are recorded in the final evidence.
* IQ-11 depended on Daniel Patel remaining in a bounded recent sample after prior imports. Create two explicit synthetic recipients with and without the relevant tag. Keep the same assertions and runner timeout.

## Evaluation handover · 12 December

[PR 7](https://github.com/Ownvero/Ownvero-CRM/pull/7) remains draft against main. Runtime c0de032, prior Next compilation 3fa8fd1. Read [commercial handover](docs/release/COMMERCIAL-HANDOVER.md) and [run evidence](docs/release/evidence/completion/README.md). Status is 67 verified, 36 partial, 7 missing, 6 blocked, 2 excluded product outcomes. Historical ARM64 evidence remains available. Current H07 and H08 are partial.

The integrated preview recorded 226/229 on its first pass. F18-07, IQ-11 and IQ-20 passed together after targeted work. Native newsletter/withdrawal/welcome and CSV import retries passed. Native restart persistence and an interrupted, resumed encrypted restore passed the stated checks. Packaged AMD64 booted against the restored database. Both OCI manifests and both platform digests for every service were scanned. The critical matches prohibit a release recommendation. No scope, live acceptance, legal approval, CI, store review or parity claim is implied.

### Final package checks

The isolated AMD64 image, PostgreSQL, Mautic and MariaDB served [80 of 80 authenticated reads](docs/release/evidence/completion/bench-directory.json) against 100,024 distinct identified contacts. [Performance notes](docs/release/PERFORMANCE.md) separate these from the earlier local SQL measurements. [Both packaged zlib libraries](docs/release/evidence/completion/ZLIB.md) match their package records. No MiniZip file or package was found. Retain both critical scanner rows pending independent disposition. No runtime changes.
