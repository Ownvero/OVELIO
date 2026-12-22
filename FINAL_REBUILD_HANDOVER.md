# Ownvero CRM final rebuild handover

**NO-GO for founder testing and release. Development stopped on 14 December 2026.** Ownvero CRM is a read-only functional reference for the independent Go-Low-Level build. No deployment, customer data, live messages, payments, new release or further Ownvero CRM development is authorised by this record.

## Frozen source and custody

| Record | Exact identity |
|---|---|
| Repository | [Ownvero/OVELIO](https://github.com/Ownvero/OVELIO) |
| Branch | `codex/ovelio-v3.1-completion-20261214` |
| Latest source and test commit before this handover | [`de90c0c16a77caf59bbf1823d64ccd89118b3421`](https://github.com/Ownvero/OVELIO/commit/de90c0c16a77caf59bbf1823d64ccd89118b3421) at 23:51:31 UTC |
| Git tree of that snapshot | `147f8c68b0586f1627431ea09502d07ce79369bb` |
| Last application change | [`3b94e21e0f9de6f262696df9003fc2fbd7e00493`](https://github.com/Ownvero/OVELIO/commit/3b94e21e0f9de6f262696df9003fc2fbd7e00493). The following commit changed two test files. |
| Starting point for remediation | [`69f0592ed9b8bc0eab59eb3deb1688c303ca2091`](https://github.com/Ownvero/OVELIO/commit/69f0592ed9b8bc0eab59eb3deb1688c303ca2091) |

The handover commit adds documentation and retained evidence only. Its parent is the exact frozen commit above. The [change list](docs/release/evidence/final-reference/changes.txt) and [26 remote branch heads](docs/release/evidence/final-reference/branch-heads-before-handover.tsv) record the state before that commit. Branches, Git history, original migration files, installations and private working records remain in place. No merge, tag, publication, repository archive setting, branch protection or production change was made. Read-only is the project decision. Repository permissions were left as found.

This document supersedes earlier readiness wording. **Verified** means observed for the cited revision and scope. **Partial** means the implementation or evidence has a known gap. **Untested** means there is no matching acceptance result. None of the previous builds establishes a complete pass at the frozen tip.

## How to use this reference

Use the [product matrix](docs/release/MISSION.md), [defect history](docs/release/DEFECTS.md), [founder scenarios](docs/release/ACCEPTANCE-31.md) and [browser journeys](test/e2e/preview) to identify roles, intended state changes, failure paths and acceptance examples. Preserve negative cases, particularly denial after handoff, duplicate events, withdrawals, ambiguous responses and rollback. Define the new system's contracts and acceptance results independently. Treat old screenshots and seeded preview data as examples. They cannot establish live capability, compliance or permission to reuse third-party code, branding, assets or data.

The inherited assessment counted 97 overlapping outcomes, including eight integration subrows. It recorded 14 verified, 75 partial, six missing and two externally blocked. This was a scope inventory. No full rescore occurred after remediation.

## Implemented behaviour and limits

| Area | What the reference contains | Assessment at freeze |
|---|---|---|
| CRM and sales | Contacts, companies, relationships, leads, pipelines, tasks, timeline, ownership, deal conversion, forecasts, estimates, quotes, invoices and renewals. | **Partial.** Synthetic lifecycle and role cases passed on earlier builds. Cross-owner coverage and live accounting reconciliation remain incomplete. |
| Access and consent | [Request identity and engine guards](src/server/record-boundary.ts), [linked-record checks](src/server/crm/record-access.ts), scoped SQL before pagination, mailbox membership independent of CRM access, grant retirement and buffered-read rejection across ownership changes. | **Partial.** Some whole-audience operations refuse access whenever another owner exists. This can deny otherwise useful operations. The last consent, membership, bounce and Stripe changes have focused coverage only. |
| Imports and work scheduling | CSV/XLSX mapping, dry run, issue downloads, paged staging, [change journal](src/server/contact-import-changes.ts), lease recovery, reviewed reconciliation, bounded worker turns and separate short and bulk consumers. | **Partial.** Later edits and withdrawals take precedence. Field recovery has a seven-day window. An interrupted external write can require human evidence. There is no general reversal of arbitrary external changes. See [recovery semantics](docs/release/IMPORTS.md). |
| Communications | Shared and private mailboxes, threads, attachments, exports, booking types, busy calendars, reminders, inbound channels and suppression checks. Ambiguous transport results are held from automatic replay. | **Partial.** A grant change cannot recall an accepted request. External acceptance, delivery, deletion and reconciliation can diverge from local state. |
| Marketing, sites and automation | Email and page editors, drafts, personalisation, forms, funnels, quizzes, scheduling, timed samples, consent checks, workflows, publication guards, history, tracking and kit installation. | **Partial.** The [catalogue](docs/release/evidence/publication/README.md) covers 313 email designs, 252 pages and 152 sections. Automated checks cover 717 items and 50 kits with 359 steps. Of 113 kit emails, 93 are in draft workflows and 20 require separate review or scheduling. Forty-two sample countdowns need replacement or removal. |
| Agency | Client assignments, contractor restrictions, approvals, work allocation, time, service invoices, expenses and margin reporting. Publication checks hold the relevant user, client and post locks during handoff. | **Partial.** Legacy completed tasks with uncertain grants are restricted. Independent client acceptance, provider outcomes, replicated workflows and five-channel branded reports are incomplete. |
| Commerce and enterprise | Orders, portal access, memberships, revocation, course access, affiliates, reconciliation, reporting, activity and workspace controls. Stripe account statements and payouts are now restricted to administrators. | **Partial.** Bank CSV and synthetic payment paths do not validate production payment processors, tax, disputes or complete partner exchanges. |
| Experience | Business, Agency and Enterprise workspaces, responsive desktop and mobile web layouts, keyboard scenarios and [native client source](mobile/README.md). | **Partial.** Physical devices, signed mobile builds, assistive technology and independent usability acceptance are untested. |

**Missing workflows.** The product register identifies automated branded client reports across five channels, plus approved exchanges with Ownvero Automate, Ownvero Rank domain and SEO intake, Customer Service OS, Video Communication Platform and Business-Core. A reviewed upstream contract or prototype does not establish a working connector.

## Architecture and data boundaries

- Next.js, React and TypeScript run on Node. The [Compose topology](compose.yaml) places a Caddy gateway in front of the application and connects a worker, SMTP policy service and separately versioned engines. Ownvero CRM owns its PostgreSQL application data. Mautic uses MariaDB for contacts and automation. Listmonk and Umami each use their own PostgreSQL database for newsletters and analytics. Mailpit is the local sink.
- A client is an independent installation with its own database clusters, secrets, credentials, networks, storage and accounts. Simultaneous private projects were tested. Shared-database tenant isolation, shared administrative infrastructure and cross-host disaster recovery are outside that proof.
- The developer preview uses an embedded, single-connection PGlite database and sample services. Its fixtures can bypass normal publication and provider paths. It cannot supply production performance or authorisation evidence. Cold startup once waited for its own directory seed. The fix prepares the preview before binding a viewer.
- Multiple engines have separate identifiers, transactions and retry behaviour. A successful local transaction cannot guarantee an upstream outcome. Provider acceptance, consent withdrawals, imported changes and the final state of queued work need explicit reconciliation. Missing per-record engine filters force refusal of some mixed-owner features.
- The [75 original migration blobs](docs/release/evidence/final-reference/baseline-migration-blobs.txt) are preserved. The [82-file ledger](docs/release/evidence/final-reference/migration-blobs.txt) adds 118–124 for mailbox revocation, CRM visibility, import recovery, report scope, record handoffs, agency authority and notifications. The counts are file counts. Existing numbering has gaps. No migration was renumbered or replaced.
- Retain the old images, matching private configuration, encrypted data, recovery identities and media separately. Previous-image rollback uses the matching **pre-upgrade** snapshot on fresh volumes. An earlier application cannot safely be assumed to work against the newer schema. [Restoration](docs/release/RECOVERY.md) invalidates sessions and credentials. Restoring an older point in time can omit later withdrawals and transactions. No database dump, private key, bearer credential or customer backup belongs in this handover.

## Verification by revision

| Evidence | Finding |
|---|---|
| [Reproduced baseline 63fcfc1](https://github.com/Ownvero/OVELIO/actions/runs/49414029440) | **Verified.** [643 unit tests, 243 preview cases, 13 engine tests, 3 deployed browser cases and 75 migrations](docs/release/evidence/remediation/baseline/ci.txt). Historical reference only. |
| [3189b70](https://github.com/Ownvero/OVELIO/actions/runs/49419467315) | **Verified for recovery.** [Native AMD64](docs/release/evidence/final-reference/3189b70/recovery-amd64.txt) and [native ARM64](docs/release/evidence/final-reference/3189b70/recovery-arm64.txt) installed the earlier image, upgraded the same four databases from 75 to 82 migrations, encrypted and restored into fresh projects and rolled back using the old images and data. Media, image identity, stale-session denial and fresh login were checked. Other jobs failed on this revision. |
| [471f725](https://github.com/Ownvero/OVELIO/actions/runs/49421139212) | **Verified for deployment.** [13 engine tests and 3 Chromium checks](docs/release/evidence/final-reference/471f725/deployment.txt) passed. Simultaneous projects checked credentials, sessions, concurrent writes, storage and local delivery in both directions. Both native recovery jobs passed. A calendar fixture crossed midnight and the cold preview stalled. These were corrected later. |
| [7c153b0](https://github.com/Ownvero/OVELIO/actions/runs/49422325233) | **Partial.** [706 unit tests](docs/release/evidence/final-reference/7c153b0/acceptance.txt), dependency audit, performance and both native inventory jobs passed. [Preview passed 241 of 243](docs/release/evidence/final-reference/7c153b0/preview.txt). UX-11 selected two elements and UX-12 tried to publish guarded sample content. Both native first-install jobs passed initial health and failed the post-restart fetch with a closed socket. See [AMD64](docs/release/evidence/final-reference/7c153b0/installer-amd64.txt) and [ARM64](docs/release/evidence/final-reference/7c153b0/installer-arm64.txt). |
| Frozen de90c0c | **Partial.** An already-started, isolated build ran [UX-11, UX-12 and UX-14](docs/release/evidence/final-reference/focused/de90c0c-journeys.txt) successfully on the frozen source. They cover visual edits after reload, safe publication and signed-out capture, and suppression after preview unsubscribe. The installer test now lets the event loop process socket closures. That change was **untested on native hosts**. No complete run, new image scan or installer qualification occurred on this tip. |

The [job snapshot at 00:00:57 UTC on 15 December 2026](docs/release/evidence/final-reference/verification.tsv) records outcomes separately. The last full workflow at 7c153b0 finished with failures and skipped release. Its [AMD64 deployment job](docs/release/evidence/final-reference/7c153b0/deployment.txt) passed all 13 engine and three deployed Chromium checks, restart, simultaneous installation isolation, restore and mixed load. The earlier [471f725 preview job](https://github.com/Ownvero/OVELIO/actions/runs/49421139212/job/152121562324) was still running at the snapshot and was left undisturbed. It counts as unverified. No further runs were requested after the stop instruction.

The [native AMD64](docs/release/evidence/final-reference/7c153b0/recovery-amd64.txt) and [native ARM64](docs/release/evidence/final-reference/7c153b0/recovery-arm64.txt) **recovery** jobs on 7c153b0 also passed. They exercised upgrade, encrypted recovery and previous-image rollback. The **first-install** jobs used a different entry point and test archive. Their failures occurred when the test client tried to contact the replaced gateway. A stale pooled socket is the suspected cause. There is no post-fix native observation to confirm it.

The earlier full local [preview result](docs/release/evidence/final-reference/7c153b0/local-preview.txt) showed the same two failures as CI. Its [nine captures](docs/release/evidence/final-reference/7c153b0/browser-captures) are retained separately from the original historical screenshots. Local PostgreSQL rehearsals also recorded rollback of a failing migration, checksum rejection, a successful retry and restoration on both the [44-file](docs/release/evidence/final-reference/7c153b0/pg-0e6318a.log) and [75-file](docs/release/evidence/final-reference/7c153b0/pg-69f0592.log) starting points.

The [focused records](docs/release/evidence/final-reference/focused) include a cold concurrent directory test, a bounded calendar fixture and 24 consent and directory checks. Earlier test identifiers were subsequently disambiguated. Separate local checks on the last changes covered six reconciliation/visibility cases and seven studio/catalogue cases. These are narrow results. Deferred external jobs, provider credentials, devices and legal decisions cannot be counted as passes.

## Performance evidence and limitations

Timings are milliseconds at p95 unless noted. Each measurement is specific to its environment and workload. The [earlier observations](docs/release/PERFORMANCE.md) include a 13.467-second authorised export and a 40.258-second short-import p95. Neither workload is interchangeable with the later isolated query timings.

| Workload | Observed | Finding |
|---|---|---|
| [PostgreSQL 17.12 at 7c153b0](docs/release/evidence/final-reference/7c153b0/performance.json) | 50,000 deals, two million events, 300,000 activities, 60,000 tasks. Open board 158, forecast 259, attribution 535.7, marketing 982.5, contact timeline 0.6. Eight writers achieved 216 new deals, 169 moves, 2,202 tasks and 3,071 events per second in separate tests. | **Verified for the measured windows.** Budgets were 3,000 for marketing, 150 for timeline, 1,500 for other reads and floors of 75 deal operations or 500 tasks/events per second. |
| [Mailbox access at 7c153b0](docs/release/evidence/final-reference/7c153b0/inbox.json) | 100,000 activities over 100 contacts with 1,000 additional writes. Authorised 387, denied 36. All 20 revocation overlaps returned empty and ten subsequent checks remained denied. | **Verified for the database fixture.** Budgets were 3,000 authorised and 1,000 denied. Large end-to-end HTTP exports under sustained churn remain partial. |
| [Import queue at 7c153b0](docs/release/evidence/final-reference/7c153b0/import-queue.json) | Staged 100,000 rows in 337.2 and revoked permission before dispatch. Four 1,000-row batches, 60 short imports, 60 suppressions and one reclaimed lease drained in 46.5 seconds. Short import 648.9, suppression 730.1, 4,060 confirmed rows. | **Verified with synthetic engines.** Limits were 20 seconds for staging, five seconds for short work, three seconds for suppression and six minutes overall. A complete 100,000-row real-engine import was **untested**. |
| [Concurrent HTTP reads](docs/release/evidence/final-reference/471f725/active-read.json) and [engine imports](docs/release/evidence/final-reference/471f725/live-import.json) at 471f725 | 600 reads at concurrency 12 across 100 active links and 100 pixels. Highest read p95 199. All 24 single-row imports completed in six bursts. Import p95 4,621, maximum 4,719. | **Verified on a disposable restored AMD64 deployment.** Budgets were three seconds for reads, 30 seconds for import p95 and 60 seconds maximum. Longer overload, restart during backlogs and capacity across many simultaneous users remain **partial**. |

The subsequent 7c153b0 deployment also completed [600 mixed reads](docs/release/evidence/final-reference/7c153b0/active-read.json) with a highest p95 of 210 ms and [24 single-row imports](docs/release/evidence/final-reference/7c153b0/live-import.json) at 4,693 ms p95 and 4,868 ms maximum. These measurements exclude the later access-control changes.

The worker separates short and bulk work, yields between bounded turns and rechecks authority. These samples establish useful comparison workloads for Go-Low-Level. They provide no throughput guarantee or sustained production capacity estimate.

## Security disposition

**Release blocker C19 remains open.** Trivy 0.77.0 with the 14 December 2026 19:30 UTC database recorded 27 critical and 906 high matches per architecture before remediation. The older 12 December inventory counted 26 and 907. Treat the dated inventories separately. The [comparison by component](docs/release/evidence/v31/remediation/summary.tsv), [exposure notes](docs/release/evidence/v31/remediation/exposure.tsv), [routes](docs/release/evidence/v31/remediation/routes.tsv), [advisories](docs/release/evidence/v31/remediation/advisories.tsv) and per-service trace files preserve the earlier investigation at 3189b70. The later [native scan receipts](docs/release/evidence/v31/remediation/clean-builds.tsv) identify 7c153b0. The latest code changes have **no fresh scan**.

| Image or role | Critical | High | Evidence and risk |
|---|---:|---:|---|
| Mautic | 6 | 228 | Updated to 7.2.4 with four checksum-locked Apache packages. Outstanding library and header matches include libaom, SQLite, libxml2, Linux headers and zlib. |
| PostgreSQL | 1 | 25 | Shared database image counted once per architecture. The gosu helper carries a Go standard-library match. |
| MariaDB | 1 | 27 | The same helper family appears in the Mautic database image. |
| Listmonk | 1 | 63 | Echo and Go-related dependencies need supplier and route-level review. |
| Umami | 0 | 34 | Analytics service and bundled dependencies. |
| Caddy | 0 | 10 | The edge service remains in the request path. |
| Ownvero CRM app and Mailpit | 0 | 0 | Zero scanner matches on these builds. This does not establish application security. |
| **Per architecture** | **9** | **387** | [AMD64](docs/release/evidence/final-reference/7c153b0/findings-amd64.tsv) and [ARM64](docs/release/evidence/final-reference/7c153b0/findings-arm64.tsv). |

The detailed comparison identified **792 occurrences across both architectures and 245 advisory IDs**. Supplier data listed fixes for 322 occurrences and no fix for 470. A listed fix can require a different distribution, a rebuilt binary or upstream support. A package match alone does not prove runtime reachability. An apparently unreachable path does not constitute an independent exception. Keep every unresolved occurrence open. The [critical review](docs/release/evidence/v31/remediation/CRITICAL.md) includes upstream findings before the [Apache patch](docs/release/evidence/v31/remediation/APACHE.md). The derivative's counts above govern the later deployment.

The production and full npm audits recorded zero known issues for the checked lockfile. Native Docker app scans listed 413 packages compared with 376 in the separately assembled application archives. The 37 extra optional packages per platform and different build identities preclude treating the two paths as byte-equivalent. No independent per-finding dispositions, supplier risk acceptance, penetration assessment or release approval were provided.

## Retained artifacts

These workspace paths identify the original engineering materials. The large files remain outside Git. The repository contains the small manifests, checksums, selected observations and references needed to distinguish versions. Actions artifacts can expire. Treat raw logs, credentials, customer data and backup material as private.

| Location | Contents and limits |
|---|---|
| `/workspace/delivery/` | Existing **internal.1** AMD64 and ARM64 install kits, application archives, source, reports and checksums. [Manifest](docs/release/evidence/final-reference/internal.1/manifest.json) records source `69f0592ed9b8bc0eab59eb3deb1688c303ca2091` and runtime `b7b5a5f38831e62ca6605a97824dcce048a8ba41`. [Original checksums](docs/release/evidence/final-reference/internal.1/SHA256SUMS) are retained. |
| `/workspace/delivery-r2/` | Two **internal.2** application image archives for `7c153b02d2a3bb27d42a32b5a7c9ee7357c6e768`. [AMD64 receipt](docs/release/evidence/final-reference/7c153b0/assembled-amd64.json) and [ARM64 receipt](docs/release/evidence/final-reference/7c153b0/assembled-arm64.json) contain file sizes, SHA-256 hashes, config IDs and layer details. Both were assembled and scanned. Only the AMD64 archive has a local [standalone startup receipt](docs/release/evidence/final-reference/7c153b0/amd64-smoke.txt). Native CI exercised separate builds. No final internal.2 installation kits or packages for de90c0c were completed. |
| `/workspace/reports/` and `/workspace/remediation/` | Original reports, updated reports and SBOMs under `reports/`, downloaded scanner artifacts and native inventories under `native-6bc4aa7/`, `native-3189b70/` and `native-7c153b0/`, plus trial records, build receipts and local test logs. The local security working copy retains separate staged comparison records and unfinished analysis. Its newest draft verifier has no matching final ledger. |
| [Frozen evidence directory](docs/release/evidence/final-reference) | Selected sanitised logs, measurements, branch inventory, migration identities and package receipts. [Publication inventory](docs/release/evidence/publication) and [security records](docs/release/evidence/v31/remediation) remain separate. Checksums identify bytes. They do not authenticate a supplier or grant permission to deploy. |

## Open decisions and blockers

| Responsibility | Unresolved issue and classification |
|---|---|
| Engineering, C11, C12 and C28 | **Partial.** Sustained large exports, high-cardinality reads, genuine large imports, priority fairness through outages and repeated backlog recovery lack complete joint evidence. |
| Engineering, C14 and C15 | **Partial.** Universal access enforcement is unproven across all records, exports, jobs, engine grants, media and restored sessions. Shared-engine capabilities can be denied wholesale. Concurrent owner changes, interrupted writes, subsequent consent changes and provider acknowledgements still need independent end-to-end evidence. |
| Engineering, C17 and C29 | **Partial.** Successful source-based upgrade and rollback results are revision-specific. The native installer restart failures, exact archive parity and full regression at the frozen tip remain unresolved. No complete installation or rollback of the frozen tip is claimed. |
| Engineering and content owners, G11 and D12 | **Partial.** Draft links, claims, booking types, unsubscribe behaviour, recipient eligibility, manual campaign steps and dates require review. Seed pages and automated sanitisation cannot verify external destinations or every control in every rendering environment. |
| Independent security review, C19 | **Open.** No reviewed disposition for every remaining critical and high occurrence, no exact-tip scan, and no independent record-permission and restoration sign-off. |
| Account owners and providers, C16 | **Externally blocked.** Approved test tenants, credentials, domains, sender authentication, provider scopes and signed external decisions were unavailable. Gmail, Microsoft 365, calendars, public channels, payments, social/ads and partner exchanges lack complete live acceptance. Keep live actions disabled. |
| Devices, accessibility and founder | **Untested.** Real mail clients, physical mobile builds, assistive technologies, independent operator recovery and observed founder journeys have no complete signed acceptance. The founder checklist remains open. |
| Owner and counsel, C18 | **Externally blocked.** Privacy, retention, third-party terms, licensing, distribution rights, source obligations and commercial approval remain undecided. See [commercial handover](docs/release/COMMERCIAL-HANDOVER.md). |

**Final disposition.** Preserve this as a record of behaviour and known failures for Go-Low-Level. The independent build inherits no security clearance, customer authorisation, deployment approval or readiness claim from Ownvero CRM.
