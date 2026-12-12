# Sales follow-up, inbox and performance · 12 December 2026

**GO for isolated engineering evaluation with synthetic data. Commercial distribution, stable release and production are NO-GO.** [Feature inventory](../../CAPABILITIES.md) · [Market comparison](../../COMPARISON.md) · [Remaining defects](../../DEFECTS.md) · [Previous image and rollback evidence](../continuation/README.md)

## Try the daily workflow

Open **My work → Review deals** or search for **Follow-up queue**. It covers your open, unarchived deals with no open task for anyone. Past close dates are first, followed by other risks, date, currency, value and a stable ID. Skip or go back without writing. Choose a time, then use **Save and next** or Ctrl+Enter / ⌘Enter. Confirm the task on the deal. Completion brings an otherwise eligible deal back into review. No customer is contacted.

The server issues ten rows per page. Each write rechecks the locked deal, derives its links and current owner, rejects another open task and records a task, audit entry and event together. The browser removes a row only on confirmation, reloads at a boundary and offers refresh on a conflict. The dashboard refreshes when review closes. The separate risk list uses elapsed stage age, close date and 14 days of inactivity. It excludes mailbox-only activity. O3A-16 failed on the earlier capped implementation with a low-value overdue deal behind 501 larger healthy ones.

## Measurements

[Raw samples, profiles and route medians](benchmarks.json) · Node 22.23.4 · Chromium 159.0.8154.6 · local production builds using isolated, seeded embedded PostgreSQL. The tests compare OVELIO revisions only. No provider time, remote server, concurrent customer traffic, sales outcome or competitor was benchmarked.

| First frame with target present | 6fad3d6 | eba1526 | Median change |
|---|---:|---:|---:|
| My work figures | 1,020 ms | 909 ms | −10.9% |
| Contacts, first linked record | 1,124 ms | 1,026.5 ms | −8.7% |
| Templates, eight browser frames attached | 1,096.5 ms | 1,048 ms | −4.4% |

Run `node --import tsx scripts/bench-navigation.ts 3218 3226` against these two production builds in embedded developer preview, using the current [measurement script](../../../../scripts/bench-navigation.ts). Port numbers can change. The script signs in first, alternates build order and creates fresh 1440 × 900 contexts with 40 ms latency, 10 Mbps down and 5 Mbps up. Discard pair zero and take six runs per build per route. A frame in the DOM can still be painting. Tail times varied. The slowest template pair took 2,630 and 3,069 ms respectively. The first instrumentation pass failed when the TypeScript loader named a helper inside browser code. cad00aa inlines the two reductions. Only the complete run is used.

| Resource entries, separate unthrottled pass | 6fad3d6 | 9f3f2ab |
|---|---:|---:|
| My work | 103 | 47 |
| Contacts | 115 | 51 |
| Templates | 94 | 44 |
| Sites | 95 | 45 |
| Analytics | 92 | 48 |
| Deals | 113 | 53 |
| Sum of page medians | 612 | 288 |

This is 52.9% fewer resource entries. Count `performance.getEntriesByType('resource')` at network idle with one warm-up and three fresh contexts per page. Hover and keyboard focus still initiate navigation prefetch. JavaScript transfer rose by roughly 2–3 KB on Sites, Analytics and Deals. Templates went from 13 to six API requests. In a separate eight-design fixture, 163,301 bytes of individual browser JSON became 105,346 bytes in one batch. Gzip sizes were 21,799 and 7,359 bytes. This excludes transport headers and does not alter the email sent to recipients. Browser and server preview caches are bounded and distinct brands are tested.

**Repeated actions.** In one 40 ms latency pass per revision, seed 12 eligible deals, review ten by clicking **Save and next**, count GETs on `/api/console/crm/my-work/follow-ups` including the initial read, verify ten distinct task IDs and two remaining deals. eba1526 made 11 reads and b084c5c made two, each with ten writes. Median click to a changed deal heading was 130 ms and 83 ms. The test excludes the rep’s decision time. Initial trial data was discarded after the archive cleanup failed. C29 records the corrected request contract. The measured runs used disposable embedded previews that were subsequently stopped.

**Database function.** Run [bench-workday.ts](../../../../scripts/bench-workday.ts) with `node --import tsx` on 58f3357 and eba1526, copying the script into the earlier checkout. Three warm-ups and 15 samples per fixture. A small dataset took 5.01 vs 5.25 ms. Adding 2,000 deals, 1,000 tasks and 6,000 activities took 27.08 vs 14 ms, a 48.3% reduction. This measures the My work service on PGlite, not the queue, live PostgreSQL or page rendering.

## Data and publication checks

* PostgreSQL 17.9 Alpine ARM64 in a disposable Linux VM. Upgrade from 53 to 54 applied migrations with `084_crm_conversation_tags.sql`. Before and after counts were 20 deals and three synthetic users. All 15 focused follow-up, tag, template and library cases passed. Test copies substituted a loopback-only database check for the normal deletion of `DATABASE_URL`. A later fresh PostgreSQL database ran the six O3B tag tests including any/all matching and mailbox revocation at 3a45b51 (integrated in 110fda9).
* A 390 px Chromium context using the 9f3f2ab production build in developer preview tagged a stored synthetic email and saved a linked follow-up. After restarting PostgreSQL and the app, a new browser session found the filtered conversation and upcoming task. Completing it restored the queue count. No external provider or live mailbox was used.
* A scheduled newsletter was readable by URL on native Listmonk 6.2.0. C13 routes archive and subscriber web views through the app. The **app and Caddyfile must change together**. Direct engine access remains outside this guard. Public requests require enabled archives, a regular opted-in issue, finished status and a positive sent count. Subscriber views still require engine validation and completion, independently of public archive settings. Handoff to the messenger does not establish receipt or engagement.
* Isolated Caddy 2.11.2 and Listmonk 6.2.0 with PostgreSQL, synthetic campaign statuses and counters, no outgoing email. Of 110 final HTTP checks, 102 went through Caddy to the real route handlers loaded through a local Node bridge, four tested native pixel or CSS paths and four checked proxy isolation only. Checked historical slugs, UUIDs, withdrawal, service failure, disabled sharing, 254 eligible titles over 13 pages and zero-send campaigns on page one. An intermediate latest-link failure was corrected and retested.
* A separate Next production server at c43c7ae used a loopback Listmonk fixture. Forty GET and HEAD checks passed across the index, latest, slug, UUID and subscriber paths for scheduled, zero-send, published and withdrawn states. With the service unconfigured, public routes returned 404. This is separate evidence from the proxy test. The final combined Compose stack still needs acceptance.
* History caches identifiers for one minute and rechecks eligibility at read time. Old slug edits may take a minute to resolve. Cold lookups can return 503 after three seconds. Archive pages retain engine pagination and can be sparse. Latest checks up to 200 recent finished campaigns then up to 20 historical candidate IDs. Keep confidential issues private. Before rollback to an older proxy, suspend these public routes.

## Verification ledger

[Individual test results with revision](tests.tsv) · [Route and viewport results](viewports.json) · [Application tree](https://github.com/Ownvero/OVELIO/tree/c43c7aefe39c9e1d98bcdbd29f2bc90e36168427)

| Revision | Checks |
|---|---|
| abbc17d | Lint, typecheck and 533 unit tests passed. |
| 9f3f2ab | Production build, updated follow-up unit tests, full preview suite of 216 with no skips, 36 console scans on nine routes across desktop, dark desktop, tablet and mobile, plus the database checks above. |
| eba1526 | Production build, ten focused journeys, open review drawer in four viewports. |
| 6eca254 | Production build and 20 focused browser journeys after queue, tag matching and test cleanup changes. |
| c43c7ae | ESLint, TypeScript and production build passed. 540 unit tests passed with zero failures and skips. All 30 affected browser journeys passed, including the mobile inbox picker, tag combinations, simultaneous review conflict, selected newsletter flows and chat. Rechecked 12 page/viewport combinations and the open queue in four views. |

219 distinct browser checks passed across these builds. The table records scope by revision. The TSV gives the latest listed passing revision for each unique project, test file and name. PostgreSQL reruns are recorded separately and overlap the unit suite. Browser journeys use the embedded sample database and some provider fixtures. The provider-free packaged preview starts only on loopback. The full production stack has not been rerun at this revision.

**Retained investigations.** The first focused browser pass encountered two ambiguous selectors. Tests use the specific interactive role or heading now. A concurrent capture attempt reported one Deals browser error and an eight-second wait for Contacts on tablet. The first run stopped before preserving the precise browser message. Neither issue recurred on targeted repeat runs or the complete nine-route rerun. The capture script now writes failure details immediately. A dedicated keyboard check initially selected both the queue and deal headings. The corrected selector passed. The first picker run passed 14 of 15 and timed out on the old phone Response tab selector. c43c7ae opens the picker and checks the report content. No timeout was increased. Automated scans found no reported axe violations or horizontal overflow in the recorded samples. This covers the console, not all authored iframe content, every state or human WCAG acceptance.

**Local commands.** Use Node 22.23.4, install from the lockfile, then run `npm run lint`, `npm run typecheck`, `node --import tsx --test --test-concurrency=2 test/unit/*.test.ts`, `npm run build` and `OVELIO_PREVIEW_DB=embedded npm run test:e2e:preview`. For the final affected set, append `-- --no-deps o3a-review o3b-tags v2-channels v2-crm wave2 o3c-editions o3c-newsletter o3c-catalogue o3a-workday` to the preview command. Use a disposable directory and synthetic accounts. See [operator guidance](../../../../README.md#production) and [the earlier stack record](../continuation/README.md) before any upgrade rehearsal.

**Open gates.** Continue C11–12 and C14–19. Keep separate projects per client. Confirm ownership checks, permission and failure states, provider approvals and domains, human accessibility and UAT, native AMD64, owner-approved licensing, image remediation and final-digest installation, backup, recovery and rollback. [Previous image findings](../continuation/IMAGES.md) are historical and must be reassessed on the exact distribution images. No dependency, licence, public deployment or release change was made.
