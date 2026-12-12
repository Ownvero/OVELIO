# Continuation defect register · 12 December 2026

The [capability register](CAPABILITIES.md) tracks missing product features separately. Each open item below needs fresh evidence before closure. Historical DEF-01–06 remain in the [original tracker](../rebuild/OVELIO-3-TRACKER.md#5-defect-register).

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

## Open and release-relevant

| ID | Priority | Evidence, exposure and closure test |
|---|---|---|
| C11 | High | On V2 a parallel mailbox export returned HTTP 500 in INB-02 and failed its parent INB-01. All four mailbox assertions passed on an isolated retry. No disclosure was observed. Reproduce under concurrent imports and exports with server telemetry on both architectures. A serial result cannot rule out a load issue. |
| C12 | Medium | The V2 browser exceeded its 90 s suite timeout on the links and pixels view. The timed rollback rerun passed in 29.4 s with a 240 s limit. Profile response latency under representative load. Increasing the runner timeout is not a performance fix. |
| C14 | High | Universal object-level permissions and untrusted author egress controls have not been demonstrated. Close SEC-C03–04 with negative access tests and independent review. |
| C15 | High | A completed import has no isolated undo. Before widening use, retain field-level changes with consent provenance, detect later edits and test conflict-aware reversal across both engines. |
| C16 | High | Provider accounts, verified domains, payment test credentials and callback approval are unavailable. Use the [provider register](evidence/ovelio-3/live-providers.md) for consent, delivery, signature, replay and revocation exercises. |
| C17 | High | Native AMD64, full human accessibility review, product UAT and every destructive, error and permission state remain open. Automated viewport and sample action evidence is bounded to the named routes. |
| C18 | Blocker | No owner-approved root open-source terms. Resolve PR 5, rights, notices, exact source provision and distribution review before commercial or open-source publication. |
| C19 | Blocker | Resolve or formally disposition [image findings](evidence/continuation/IMAGES.md) and repeat stack acceptance on any replacement digests. See [security review](security_best_practices_report.md). |
