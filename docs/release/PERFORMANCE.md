# V3.1 performance · 14 December 2026

[GitHub Actions 49400651192](https://github.com/Ownvero/Ownvero-CRM/actions/runs/49400651192) passed its performance job on 63f1f06. [PostgreSQL 17.9 measurements](evidence/v31/perf-63f1f06.json) cover 50,000 deals, 150,000 moves, 2,000,000 events, 300,000 activities and 60,000 tasks. Across 15 warm reads p95 was 125 ms for the board, 177.9 ms for forecast, 430.4 ms for attribution and 826.3 ms for marketing. Eight concurrent writers produced 4,279 events, 327 new deals, 249 moves or 2,978 tasks per second in separate runs. These are short server function timings. They exclude HTTP, browser rendering and provider calls.

[Agency benchmark](evidence/agency/benchmark.json) uses 500 records in one database. [Active chart evidence](evidence/recovery-31/README.md) uses 100 links and 100 pixels on the recovered baseline. See [the current decision](V31.md) for candidate mixed-load limits and unresolved engineering gates.

The later [af940c2 performance job](https://github.com/Ownvero/Ownvero-CRM/actions/runs/49403892987/job/152060756759) passed with [a 1,264.8 ms marketing p95](evidence/v31/perf-af940c2.json) at the same volumes. [b5e9673](evidence/v31/perf-b5e9673.json) measured 120.4 ms on the open board, 193.2 ms on forecast, 415.7 ms on attribution and 792.4 ms on marketing at p95. The [2f3091b job](evidence/v31/perf-2f3091b.json) recorded respective p95 values of 208.0, 326.6, 541.7 and 1,164.2 ms. All four jobs used equivalent performance code.

## Candidate engine traffic on AMD64

[Reproduction and limits](evidence/v31/native/native-summary.md) cover the local synthetic stack with shared CPU and VFS. These runs used the b7b5a5f application and exercised authenticated HTTP routes.

| Measurement | Observation | Remaining risk |
|---|---|---|
| [C11 mailbox](evidence/v31/native/inbox-final.json) | 100,000 activities on four contacts. In 215.636 s, 30 authorised exports succeeded, all 20 revocation races returned 403 and ten subsequent exports were empty. Two exports overlapped two imports. | Authorised p95 was 13.467 s. Test long-running operations with a larger response and more distinct contacts. |
| [C12 lists and charts](evidence/v31/native/read-final.json) | 100 authenticated reads completed in 7.970 s at concurrency 12. All 100 links and 100 pixels had chart data. Link and pixel responses were 110 each. | List and chart p95 ranged from 1.000 to 1.030 s. Increase the active population and concurrent operators. |
| [C28 mixed requests](evidence/v31/native/mixed-final.json) | All 20 single-row imports succeeded across five bursts of four, 30 seconds apart. Fifteen suppression jobs also completed. | Elapsed import time was 23.691 s median, 40.258 s p95 and 47.618 s maximum. The 158.380 s trial does not establish sustained throughput, restart recovery or a bounded wait. |

## Native Mautic directory

[Measured data](evidence/v31/native/directory.json) and [fixture record](evidence/v31/native/directory.log) cover 100,054 distinct synthetic leads in the recovered AMD64 project at b7b5a5f. The fixture added 100,000 leads to 54 earlier synthetic records. Only the application, Mautic web server and databases were running. No mail worker, external traffic, imports or background sync were active. This measures warm reads on the real directory, separately from the earlier projection and mixed-load trials.

| Workload | Requests | p95 |
|---|---:|---:|
| First page | 20 | 1,055.6 ms |
| Page 3,900 | 20 | 2,130.6 ms |
| Exact email, serial | 20 | 3,496.1 ms |
| Exact email, four at once | 20 | 7,820.3 ms |

All 80 requests succeeded. The concurrent exact-search p95 exceeded twice the serial value. Check query plans and indexing against the pinned Mautic release before increasing concurrency. Do not infer support for 500 installations from these directory reads.

## Local stress during integration

[PostgreSQL 17.12, source a354694](evidence/v31/perf-shared.json) used `scripts/bench.ts --scale 0.2 --iterations 10 --audience` at reduced CPU priority while Next.js builds, browser suites, scanning and Docker VFS shared four CPUs. The schema and benchmark are unchanged at b7b5a5f. The local data comprised 100,000 contact states, 100,000 messages, 10,000 suppressions, 400,000 events, 60,000 activities, 12,000 tasks and 10,000 deals. Eligibility returned 90,000. This dataset measures application projections. The historical 100,024-record Mautic measurement below is separate.

| Query | Shared-host p95 |
|---|---:|
| Eligibility over 100,000 candidates | 1,334.8 ms |
| Messages by contact | 98.2 ms |
| Open-deal board | 8,578.2 ms |
| Attribution | 13,005.2 ms |
| Marketing | 25,184.3 ms |

Eight simultaneous writers achieved 49 events, 18 new deals, 19 moves or 65 tasks per second in their respective tests. The database measured 277 MB. The slowest report exceeded 25 seconds. These timings expose a contention risk. The different hosts, volumes and competing workloads prevent a direct regression comparison with the GitHub benchmark. Keep C11 and C28 open pending repeated sustained measurement at the intended concurrency.

## 12 December candidate measurements

Linux AMD64 was shared with build and browser jobs. Node reported five logical CPUs on an AMD EPYC 9V74 host and 19 GB host memory. The environment quota was four CPUs and 16 GiB. PostgreSQL 17.12 ran over a Unix socket. These results are observations under concurrent workload. They are unsuitable as a latency guarantee or comparison with dedicated hardware.

Run `node --import tsx scripts/bench.ts --scale 0.2 --iterations 10 --audience` only against an isolated, newly migrated database. [Raw measurements](evidence/completion/PERF-01.json) include 100,000 local contact consent projections, 10,000 deals, 100,000 unsent messages, 60 campaigns, 400,000 events, 60,000 activities and 12,000 tasks. Ten thousand suppressions left exactly 90,000 eligible keys on each iteration. Each read had one warm-up and ten timed calls, so p95 equals the maximum.

| Read | p50 ms | p95 ms |
|---|---:|---:|
| Default open deal board | 147.5 | 203.8 |
| One owner’s board | 16.6 | 25.1 |
| Quarter forecast | 162.4 | 358.5 |
| Local audience excluding suppressed keys | 23.2 | 32.5 |
| Indexed messages for one contact | 0.4 | 0.5 |
| Marketing overview, 90 days | 267.0 | 382.6 |

Eight-way writes completed 5,000 events at 2,012/s and 1,000 each of deal creation at 464/s, moves at 362/s and task creation at 1,573/s. The run finished without a failed assertion. The database occupied 276 MB. This isolates application SQL. It does not measure 100,000 engine identities, a populated shared-mailbox index, full campaign launches, attachment storage or SMTP delivery.

With the synthetic stack, run `node --import tsx scripts/bench-engine-reads.ts --local-fixture`. [100 HTTP reads](evidence/completion/engine-reads.json) across ten simultaneous requests took 7.160 s, approximately 14/s, with no failures. CSV p95 was 345 ms. Links, pixels, link charts and pixel charts had p95 of 1,211, 1,200, 1,236 and 1,053 ms respectively. Five links and five pixels were created and removed. Ordinary traffic and concurrent import latency remain uncharacterised. [C28](DEFECTS.md) records separate job deadlines missed under contention.

## Mautic directory with 100,024 identified contacts

A separate run used the packaged AMD64 app at `c0de032`, PostgreSQL, Mautic 7.2.2 and MariaDB 11.8.5 on the same host. A private copy of the stopped synthetic stack contained 24 identified contacts. A [fixture query](evidence/completion/bench-directory.sql) added 100,000 distinct synthetic identities in one transaction. The final table contained 100,024 distinct addresses. Direct fixture insertion bypassed import jobs, events and consent capture. The contacts had no additional histories. All four networks were internal. No delivery, cron, gateway or background worker was running.

[Authenticated reads](evidence/completion/bench-directory.mjs) used the production console HTTP route, Mautic API and local suppression lookup. One warm-up per group preceded 20 timed reads. The last group repeated the same 20 addresses in batches of four. Timings include response parsing and exclude sign-in. Assertions checked HTTP success, total, page size and unique IDs, plus email equality for the address searches. [All 80 timed reads passed](evidence/completion/bench-directory.json). Nearest-rank p95 is the 19th sorted observation in each group.

| Request | p50 ms | p95 ms | Maximum ms | Reads/s |
|---|---:|---:|---:|---:|
| First 25 contacts | 671.3 | 732.1 | 1,026.7 | 1.44 |
| Page 3,900 of 25 contacts per page | 906.3 | 1,131.2 | 1,258.5 | 1.07 |
| Search by full email | 1,141.5 | 1,460.3 | 1,475.1 | 0.84 |
| Four concurrent full email searches | 1,175.9 | 1,234.6 | 1,252.8 | 3.32 |

For reproduction, start only the app, its database, Mautic web and MariaDB on a disposable synthetic clone. Apply the fixture to that clone with the MariaDB client. Confirm 100,000 insertions and 100,024 distinct addresses. From the evidence directory, pipe the reader into the app container with `docker compose exec -T -e VISIBLE_TOTAL=100024 app node --input-type=module - --synthetic-copy <bench-directory.mjs`. Keep the fixture isolated from workers and all outbound channels.

The cold first page took 1,964.4 ms. Profile the Mautic search and count queries before changing pagination or matching semantics. The results do not establish sustained throughput, browser rendering speed, performance with busy histories or concurrent delivery. The 10,000-deal, 100,000-message PostgreSQL workload above ran separately.

## Earlier benchmark


`scripts/bench.ts` seeds synthetic records (names prefixed "Bench", `example.test` addresses) into an **empty, migrated**
PostgreSQL database and times the same server functions the console calls. It refuses to run on a database that holds
deals. CI repeats it on every push (job `performance`, PostgreSQL 17.12) and prints the JSON in the job summary.

```sh
DATABASE_URL=postgres://… OWNVERO_CRM_ADMIN_EMAIL=… OWNVERO_CRM_ADMIN_PASSWORD=… npm run migrate
DATABASE_URL=postgres://… node --import tsx scripts/bench.ts --scale 1 --iterations 15
```

## Measured 2026-11-30 — PostgreSQL 16.15, 4 vCPU (Intel(R) Xeon(R) Processor @ 2.10GHz), 17 GB, default PostgreSQL settings, app and database on one host

Volume: 50,000 deals, 150,000 stage changes, 2,000,000 timeline/analytics events,
300,000 activities, 60,000 tasks, 25 users, 60 campaigns. Seeding took
54 s. Raw output: [evidence/perf-01-local-pg16.json](evidence/perf-01-local-pg16.json).

### Read latency (server function, excluding HTTP and rendering; 15 warm iterations)

| Code path | p50 ms | max ms |
| --- | --- | --- |
| `crm.dealBoard (default pipeline, open)` | 187 | 252.2 |
| `crm.dealBoard (one owner)` | 135.5 | 164.1 |
| `crm.listDeals (page 1, search)` | 153.5 | 176.8 |
| `crm.forecast (quarter)` | 309 | 523.7 |
| `events.timeline (one contact)` | 0.6 | 0.9 |
| `insights.summary (90 days + comparison)` | 73.8 | 87.5 |
| `insights.sales (90 days)` | 102.6 | 127.4 |
| `insights.marketing (90 days)` | 989 | 1081.9 |
| `insights.attribution (365 days)` | 590 | 704.2 |
| `overview.home` | 36.7 | 42.4 |

### Write throughput (8 concurrent callers through the platform contracts)

| Operation | Operations | Concurrency | Per second |
| --- | --- | --- | --- |
| `events.emitEvent (idempotent insert)` | 5,000 | 8 | 2,483 |
| `records.createDeal` | 1,000 | 8 | 362 |
| `records.moveDeal (stage history + event)` | 1,000 | 8 | 266 |
| `records.createTask` | 1,000 | 8 | 2,109 |

### Resources

Database 706 MB (events table 560 MB); benchmark process peak RSS
240 MB and 10.9 s CPU for the whole run.

## Reading the numbers

- Every measured read stays under 1.1 s at this volume; CRM board, deal list, summary, sales and home stay under 0.3 s.
- The marketing report aggregates the lead events of the window (about 500,000 rows for 90 days here) into five
  breakdowns at once and is the slowest path (~1 s). Attribution over 365 days takes ~0.6 s.
- Deal creation and stage moves include stage-history rows, platform events and lane event fan-out, so they are slower
  than raw inserts; ~270–360 per second is far above interactive sales use.
- Not measured here: Mautic, Listmonk and Umami (they run their own databases and have their own sizing guidance),
  HTTP/rendering time, and email delivery throughput, which is bounded by the SMTP provider.

## V2.0 regression check

After the V2.0 slices were integrated (event waits, goals, schedules, campaign operations, reconciliation, calendar
sync, live chat, SMS and WhatsApp), the benchmark ran again on the same machine and in CI:

- CI, PostgreSQL 17.9: [evidence/perf-01-ci-pg17.json](evidence/perf-01-ci-pg17.json) is the baseline. A later run on
  a different runner CPU (AMD EPYC instead of Intel Xeon) read 20–40% slower and wrote up to 4× slower, so CI numbers
  are only compared within one runner type.
- Same local machine, full volume: every read was equal or faster than the original baseline (CRM board 135 ms,
  marketing 879 ms, attribution 540 ms p50).
- Interleaved A/B of writes at 25% volume, nothing else running, base `87cd127` vs V2.0 head, two rounds each:
  events 2,913 / 3,123 vs 3,333 / 2,912 per second; deals 708 / 700 vs 688 / 672; stage moves 582 / 604 vs 575 / 592;
  tasks 2,318 / 2,288 vs 1,584 / 2,227. No genuine regression: `emitEvent`, the `events`, `jobs` and `tasks` indexes and
  triggers are unchanged, and the spread between rounds is larger than the difference between commits.

## V3.1 worker scheduling

The production worker now drains imports and general jobs independently while a single maintenance loop polls delivery, refresh and suppression. The general consumer gives each class a turn, then falls back to the oldest due non-import job. A minute heartbeat renews only the current lease. A worker without a heartbeat can still be replaced after ten minutes. Keep the database pool large enough for four parallel import rows, the sweep lock and interactive work. Do not infer a latency guarantee from the scheduler.

C28-01 and C28-02 passed against embedded PostgreSQL with 1,000 earlier reconciliation jobs, a held import, delayed retry and expired lease. Sustained throughput, engine response and crash recovery require native measurement.
