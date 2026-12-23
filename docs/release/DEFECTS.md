# Defect register · 14 December 2026

The [capability register](CAPABILITIES.md) tracks missing product features separately. Only the stated scope of a VERIFIED row is closed. Open items need fresh evidence before closure. Historical DEF-01–06 remain in the [original tracker](../rebuild/Ownvero-CRM-3-TRACKER.md#5-defect-register).

## V3.1 reassessment

The [current decision and measurements](V31.md) take precedence over earlier results. C11, C12, C14–C19 and C28–C31 here denote defects. In the older tables C28 and C29 also denote two unrelated closed interface issues. The product matrix reuses C numbers for website features.

| ID | Status | New evidence and remaining work |
|---|---|---|
| C11 | PARTIAL | [Mailbox benchmark](evidence/v31/native/inbox-final.json) passed all 20 revocation races and ten post-revocation checks. Authorised p95 was 13.467 s across 100,000 activities on four contacts. Require sustained large exports with greater contact diversity and concurrent imports. |
| C12 | PARTIAL | [Candidate charts](evidence/v31/native/read-final.json) returned 100 successful console reads against 200 active IDs. List and chart p95 reached 1.030 s. A larger hot population and tail latency across multiple concurrent operators remain open. |
| C14 | PARTIAL | CRM mutation checks, scoped session termination, workflow and sequence authority retirement, inbox disconnects and restoration controls. Verify every list, detail, export, media path, engine grant and delayed action with independent users, including during handoff. |
| C15 | PARTIAL | [Field recovery](IMPORTS.md) preserves later edits. No safe automatic reversal after arbitrary partial writes or prior imports. Validate crash, uncertain engine write, restore and withdrawal reconciliation. |
| C16 | EXTERNALLY BLOCKED | [Provider matrix](evidence/ownvero-crm-3/live-providers.md), [new channels](PROVIDER-INBOX.md) and [agency media](AGENCY-MEDIA.md). No authorised credentials, verified domains or live decisions supplied. Fixture evidence remains local. |
| C17 | PARTIAL | [Acceptance plan](ACCEPTANCE-31.md). Require native clean installations and rollback, real mobile devices, accessibility and human acceptance on the same build. |
| C18 | EXTERNALLY BLOCKED | Owner and counsel must decide terms, notices, third-party distribution and source delivery, including proposed PR 5. [Handover](COMMERCIAL-HANDOVER.md). |
| C19 | PARTIAL | [Priority review](V31.md) covers the historical and fresh matches. Critical blockers remain. Require replacement builds and scans or signed evidence on every unresolved match. |
| C28 | PARTIAL | [Worker tests](../../test/unit/worker-fairness.test.ts) exercise rotating classes and separate consumers. [All 20 single-row imports](evidence/v31/native/mixed-final.json) finished alongside suppression jobs. Completion p95 reached 40.258 s. Test sustained throughput, restart and larger backlog recovery. |
| C29 | VERIFIED | [Three PostgreSQL upgrade and restore trials](V31.md#engineering-outcomes), [encryption checks](evidence/v31/age.log) and [nested volumes](evidence/recovery-31/README.md). [Uninterrupted local encrypted recovery](evidence/v31/native/recovery.log) passed with 26 matched counts and 14 authority checks. The [standard Compose restore](V31.md#verified-build) also passed. Encryption was exercised on the local AMD64 topology. Native ARM64, old-image rollback and independent recovery operations remain C17 gates. |
| C30 | VERIFIED | F18-07 passed after the dated-source correction across four CI previews, including [the single green run](evidence/v31/results-2f3091b.txt). Keep the prior cold-start timeout as a timing risk. |
| C31 | VERIFIED | IQ-11 and IQ-20 passed in [the full 243-case preview](evidence/v31/results-2f3091b.txt) and the three prior CI previews. The original baseline had a viewport failure. Preserve [its history](V31.md#regression-history) for testing on slower devices. |

## Additional blockers for template publication

| ID | Status | Impact and next check |
|---|---|---|
| G11-31 | PARTIAL | [Review list](evidence/v31/catalogue/followups.tsv). Check the 317 buttons pointing to missing destinations, sample homepages, privacy links and the unverified report preheader. Replace claims only with owner-verified copy. Inspect final web, keyboard and inbox rendering. |
| D12-31 | PARTIAL | [Kit review](evidence/v31/catalogue/kit-copy.tsv). Seven event kits can invite an already registered contact. Five booking kits use a promotion and win-back follow-up. Require appropriate consent, confirmed timing relative to actual events and owner review before activation. |

## Fixed or bounded by regression tests

| ID | Finding | Resolution and evidence |
|---|---|---|
| C01 | The December launch fixture had fallen into the past. The actual baseline was 483 of 484. | 2ff5958 sets future test dates across the year boundary. JRN-34 is green in the 513-test suite. The scheduler’s validation remains in place. |
| C02 | A preview identity could be configured alongside production markers or a real engine. | 5f0c122, O3F-01. Production modes and configured services take precedence. Developer login is constrained to the local environment. |
| C03 | UI evidence could record a sign-in page or redirected path as an audited screen. | 961c628 checks mode and embedded storage, authenticates, verifies status and pathname and waits for loading to end. |
| C04 | Import access and duplicate handling differed across the CRM and legacy paths. | ac96083, O3B-09–14. Read and job ownership are shared. Only the creator can discard their own uncommitted import. |
| C05 | Form branch validation and confirmation consent could diverge from the actual answers. | 2980541, O3D-10–13. Validate visible answers on the server and require a current opt-in for the confirmation. |
| C06 | The canvas reported a drop without reliably saving the section. | a648fbb reproduced the drag. 3c22b3c handles the native drop. O3D-18 reloads the saved page. |
| C07 | Removing the required marker could leave its sample claim unchanged. | 34d9202, O3D-19–21. The publish and rollback checks look for retained samples. The tests do not certify author-supplied facts. |
| C08 | The engine kept a scheduled timestamp on a send-now change. Two tracking pixels appeared in an early split-send probe. | [Local Listmonk probe](evidence/continuation/listmonk.md) verifies cleared timing, unique recipients, one tracking pixel and matching subject and body. |
| C09 | At 390 px, 29 emails measured 440 px because two divider layouts used fixed horizontal padding. | 3f2cac1, [O3E-16](../../test/audit/catalogue.mjs). A 30% divider resolved all 29. [2,151 measurements](evidence/continuation/catalogue.tsv) include the two intentionally image-only sections. |
| C10 | The original lock returned one critical and 43 moderate affected entries. | 5f0c122 and 678baa5. Both audits are clean. Track override compatibility and OS findings [separately](security_best_practices_report.md). |
| C20 | “Deal created” and “Deal won” offered records but did nothing. | ccda337, BI-05a and o3f-funnel.spec.ts. The records and counts share one query for qualifying deals. All three drawers matched the displayed totals on keyboard activation. |
| C21 | The third browser sign-in stalled after the first V3 stack run reached the configured administrator login budget. | e837be9 reuses one authenticated integration session across the two new checks. The login threshold and browser assertions are unchanged. All three passed on the final build. See [stack checks](evidence/continuation/compose/README.md). |
| C22 | Large pipelines and busy mailboxes could understate totals in My work. | ef89a43 and 1d64c32 separate aggregate queries from list limits. O3A-11 and O3A-15 cover mixed currencies, more than 500 deals, more than 100 threads, individual receipts and revoked access. |
| C23 | The spoken form submission link omitted visible text at all four sizes and a narrow sales report table lacked keyboard access. | 25235d1 restores the visible name and makes overflow tables focusable. O3D-23, O3E-21 and [axe results](evidence/experience/axe.json). |
| C24 | A page name could peek out at the edge of the tab row. | 6fad3d6 keeps both edges clear and tests the active link and every partially visible tab in [all four views](evidence/experience/captures.tsv). The menu retains all pages. |
| C25 | A low-value deal past its close date could disappear behind 500 healthy, higher-value deals. | c4c4f22, O3A-16 reproduces this with 501 larger deals. The server ranks risks before limiting the preview. |
| C26 | Searches, rankings and totals for large page and form libraries could silently exclude earlier records. | 34587a3, O3D-25–27 test 503 records, ties, stale pages, URLs and lists without thumbnails. |
| C27 | Visible links and email thumbnails started dozens of unused background requests. | c4c4f22, 732bf04 and abbc17d. PERF-02 and O3C-26–28 check intent, batching, brand separation, retries and reuse. [Measured effects](evidence/performance/README.md). |
| C13 | Listmonk accepted a scheduled issue’s archive URL before send. | 3efc6ca checks completion, positive handoff count and publication permissions. The app and proxy must upgrade together. Tested on 254 eligible synthetic issues including historical aliases and access withdrawal. |
| C28 | The five inbox views became unreadable abbreviations on 390 px screens. | 367920d and c43c7ae use a labelled phone picker. O3B-27, IQ-26 and CHN-10–17 exercise full choices, switching, text messages and the response report. |
| C29 | Three preview journeys sent an empty body to the deal archive endpoint and ignored the rejected cleanup. | 6eca254 supplies the archive flag and checks success. The corrected journeys passed at the same revision. |

## Historical diagnosis · 12 December

The table below preserves the 12 December diagnosis. Use the reassessment above for current status.

| ID | Priority | Evidence, exposure and closure test |
|---|---|---|
| C11 | High | INB-01–04 passed after correcting the revoked-session assertion. Twenty concurrent-mix exports returned CSV without HTTP failures. Query and directory batching retain a final access check. Open until simultaneous imports, permission changes and sustained high-volume exports are profiled. |
| C12 | Medium | The native browser deep-link case passed within 90 seconds. [HTTP measurements](evidence/completion/engine-reads.json) show p95 of 1,053–1,236 ms for list and chart paths on five items per type. Repeat with a large active tracking population. |
| C14 | High | Role changes now revoke sessions. Negative tests cover job authority, scoped records, invitations, portal, candidate snapshots and network targets. Universal record isolation, restored rights, inherited engine hooks and external review remain open. |
| C15 | High | [Seven-day conflict-aware recovery](IMPORTS.md) is implemented. The native integration preserved later field edits and withdrawal. New contact identities remain. Exercise partial engine outages, ambiguous writes, older imports and restore reconciliation before widening use. |
| C16 | High | Live accounts, verified domains and payment credentials remain unavailable. Signed receipts and payment fixtures verify protocol behaviour only. Follow the [provider register](evidence/ownvero-crm-3/live-providers.md). |
| C17 | High | [AMD64 evaluation and responsive checks](evidence/completion/README.md) passed in bounded configurations. Repeat on clean production hosts, with native ARM64, human accessibility review, destructive and permission states and business UAT. |
| C18 | Blocker | Owner-approved root terms absent. PR 5 remains separate. Verify rights, source completeness, notices, trademarks and distribution with counsel. |
| C19 | Blocker | [Both architectures](evidence/completion/IMAGES.md) have 26 critical and 907 high package matches each including the sink. No automatic dismissal. Patch or obtain signed dispositions and retest exact replacements. |
| C28 | High | Under shared CPU load, two segment waits and one interactive import missed their deadlines. The worker now avoids duplicate engine reads and pauses between complete reconciliation passes. Native retries passed. Prove queue fairness and p95 with sustained traffic. |
| C29 | High | VFS exceeded 32 GB during fresh-project recovery. Resumed restore preserved six count checks and the AMD64 application accepted the restored login. A clean uninterrupted multi-engine recovery is still required. |
| C30 | Medium | F18-07 originally rejected dated source receipts. The correction passed unit and browser checks, with one intermediate cold-start timeout. Keep the timing failure visible. |
| C31 | Medium | IQ-11 relied on a seed contact staying in the latest sample and IQ-20 reached the 60 s limit. Explicit synthetic sample contacts and the focused run passed. Confirm a single clean full browser run before release. |
