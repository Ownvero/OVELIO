# Native verification on the shared AMD64 host

## Scope

The local trial used synthetic addresses under .test, a fresh Mailpit inbox, isolated Compose networks and a PostgreSQL database. The test host used the VFS driver with four CPU cores and 16 GiB of memory shared with compiler, browser and scanning jobs. The full workload does not represent a dedicated production server.

The 62-migration application ran first. The candidate migration container applied all 13 pending SQL files and exited with status 0. The exact application target was b7b5a5f38831e62ca6605a97824dcce048a8ba41. The health endpoint reported this commit, deployment mode, PostgreSQL storage and ready status before acceptance.

The native run used the pinned Node 22.24.0 Bookworm slim image as a non-root user with read-only mounts for the archived runtime source, compiled Next.js output and lockfile installation. PostgreSQL 17.9 Alpine, MariaDB 11.8.5, Caddy 2.11.2, Listmonk 6.2.0 and Mailpit 1.28.4 used the Compose image digests. To fit VFS, the Mautic 7.2.2 Apache and Umami 3.5.0 AMD64 filesystems were flattened after checking the selected upstream image layers. Mautic installation, web service and message consumers shared one container. The integration test invokes Mautic console commands explicitly. Dedicated cron, normal image layer metadata, production credentials, external provider delivery and ARM64 execution remain outside this trial.

## Diagnostics

The preflight Mautic inventory tool from f396957 found zero assets and zero hooks on the empty synthetic engine. That result says nothing about existing customer data. The first production output was generated during the unused-import correction, before the PACTORA throttle change. Its parallel diagnostic suite returned four passes and four failures in engine-dependent workflows. The first campaign journey exceeded 330 seconds. The remaining duplicate diagnostics were stopped in favour of the final-source run. Production request and test deadlines were retained.

## PostgreSQL workload

A separate isolated PostgreSQL 17.12 server used 75 migrations from c867857, identical in tree to a3546942. The benchmark and migrations are unchanged in b7b5a5f. The command was `node --import tsx scripts/bench.ts --scale 0.2 --iterations 10 --audience` at scheduling priority nice 8 on the busy host. Each of ten samples followed a warmup per read. The nearest-rank p95 at this sample size is the slowest measured request.

The query selected exactly 90,000 eligible records among 100,000 projections, including 10,000 suppressions. The workload seeded 100,000 message records, 400,000 events, 60,000 activities, 12,000 tasks and 10,000 deals. Eligibility p95 was 1,334.8 ms and the indexed single-contact message lookup p95 was 98.2 ms. Open-board p95 was 8,578.2 ms, marketing p95 was 25,184.3 ms and attribution p95 was 13,005.2 ms. Eight writers achieved 49 events, 18 new deals, 19 stage changes or 65 tasks per second in separate phases. These figures describe local PostgreSQL operations. They provide no assurance about directory response times, real send capacity or a fleet of independent installations.

## Exact-source service tests

The command `node --import tsx --test --test-concurrency=1 test/integration/*.test.ts` passed 13 of 13 checks in 355.625 seconds. Coverage included booking races, protected import reversal, appointment-to-payment renewal with a signed local Stripe webhook fixture, inbound webhooks, authenticated mailbox privacy, complete newsletter and welcome sends to Mailpit, suppression, and the extended three-engine APIs. The positive external asset and webhook paths require approved destinations. Only the refusal tests ran for those two paths.

System Chromium ran `npm run test:e2e -- test/e2e/console.spec.ts --trace off` with its normal 90-second deadline per case. All three passed. The interactive CSV case took 21.1 seconds, browser visit and event proof took 12.6 seconds, and the 21 redirects, command palette and theme case took 58.2 seconds. `node --import tsx test/integration/verify-state.ts persisted` passed on the source installation.

## Inbox concurrency

With `node --import tsx scripts/bench-inbox-concurrency.ts --local-fixture`, 100,000 synthetic activities were grouped into four contact conversations. This is an aggregation benchmark with a small CSV response. The 215.636-second measured phase contained two completed one-row imports, during which two CSV reads overlapped, and ten grant/revoke cycles. Every authorised export returned the correct 100,000 total, every one of 20 revocation races refused with HTTP 403 and no fixture disclosure, and all ten subsequent member exports contained no data records. Authorised exports took 5,654 ms p50 and 13,467 ms p95. Revocation races took 9,164 ms p95, empty post-revocation responses took 9,770 ms p95 and grant changes took 241 ms p95. These results establish access correctness in the exercised cases and leave a substantial latency concern.

## Tracking and concurrent imports

`node --import tsx scripts/bench-engine-reads.ts --local-fixture --active` created and then removed 100 links and 100 pixels. There were 110 manual HTTP 307 redirects and 110 HTTP 200 pixel responses. The local client never followed the redirects. Charts recorded events on every fixture. The timed phase used ten rounds, each with ten authenticated reads and two tracking requests. The 100 console requests completed in 7.970 seconds without failures. List p95 was 1,030 ms for links and 1,024 ms for pixels. Chart p95 was 1,019 ms for links and 1,000 ms for pixels. The separate CSV reads in this phase were taken after the 100,000 inbox activity rows were removed.

The mixed-load source is preserved in [bench-mixed.ts.txt](bench-mixed.ts.txt). Copy it as `scripts/bench-mixed.ts` in a disposable local checkout and run `node --import tsx scripts/bench-mixed.ts --local-fixture` concurrently with the tracking script, with two separate administrator accounts on the same Mailpit fixture. Synthetic contacts and import history remain for inspection. The script submitted five bursts of four one-row CSVs, one burst every 30 seconds. All 20 imports created one record each with zero errors or skips in a 158.380-second run. Fifteen suppression jobs also completed during the run. The elapsed time from the first request per import to observing completion was 23.691 seconds p50, 40.258 seconds p95 and 47.618 seconds maximum. In [mixed-final.json](mixed-final.json), each SQL timing array reports p50, p95 and maximum in that order. The interval from draft creation through worker start includes server processing, queueing and the second HTTP request.

This short sample does not establish long-run queue fairness, bulk-import throughput, geographic latency or stability under sustained multi-client traffic. The development host and timings are recorded to support repetition and diagnosis.

## Encrypted fresh-project recovery

The same b7b5a5f synthetic installation supplied the snapshot after acceptance and profiling. All seven payloads and their manifest were encrypted using age 1.2.1. The production scripts `deploy/encrypted-backup.sh backup`, `verify` and `restore` were each run with a temporary test recipient or its matching identity. Temporary keys, configuration, credentials, raw backups and test login receipts are excluded from this evidence. The source restarted and passed `test/integration/verify-state.ts persisted` with its existing non-bootstrap account. The source project was then brought down without deleting volumes. All 13 named volumes remained available and the restore used a different, empty Compose project.

[Recovery output](recovery.log) records checksum and transaction results. The backup invocation took 79 seconds including the service pause and automatic restart. Decryption, checksum verification and restoration of the four databases and engine files ran without interruption from 22:21:07 to 22:22:27 UTC. This 80-second interval excludes the subsequent application startup. Separate checks read the original Mautic configuration and both nested media volumes, compared the two synthetic canaries and checked file ownership as UID and GID 33. All 26 inventory counts matched across the source and restored PostgreSQL, Listmonk, Umami and Mautic stores. Three counts were zero on both sides. The [comparison](recovery-counts.tsv) includes those rows explicitly.

The remaining 14 rows of that comparison are authority checks taken before any restored login. The source had 32 console sessions plus one synthetic record in each other class. None was active after restoration. An independent SQL assertion checked that approvals and stale provider authorisations were withdrawn, pending sample and publication work was stopped, the sample lists were cleared, and historical records remained. The restored trial is evidence for a local AMD64 recovery only. Production key custody, operator takeover on a second host, dedicated Mautic cron and worker containers, interrupted-send recovery and ARM64 recovery are separate release checks.

The fresh application's health, restored database connections and engine health checks all passed by 22:26:55 UTC. The persistence test passed again on the new project at 22:27:04 UTC using the original non-bootstrap user's credentials. Its assertions covered identity, contact, campaign, workflow, website, conversion goal, tracked page view, deal, email design, published page, published automation flow and uploaded PNG response type. Including VFS container creation, the interval from beginning the fresh restore to passing this authenticated check was 357 seconds. Public delivery and background jobs remained disconnected through this verification.

The restored application showed exactly one enabled Listmonk SMTP route through the policy gateway. All four prior campaigns had finished. After confirming those conditions, the separate worker, policy gateway and Mailpit container were started. The running gateway pointed at the local Mailpit listener on port 1025 with local-only transport settings. The new Mailpit inbox had zero messages at startup. All twelve running services were healthy by 22:27:36 UTC. Settings reported the audience, delivery, tracking and worker connections ready before any additional synthetic campaign check.

## Mautic directory test on the restored clone

After the separate local campaign trial ended, the restored synthetic clone had 54 identified contacts. All queued sample work was finished. The gateway, SMTP relay, Mailpit, worker, Listmonk and Umami were stopped first. Checks confirmed that only the application, Mautic web process and databases remained up, with no published ports or Mautic message consumer.

The disposable directory used the existing [MariaDB seed](../../completion/bench-directory.sql), with the exact prior-count guard changed from 24 to 54. A separate check counted 100,000 unique synthetic email addresses under the benchmark prefix. The source volumes and encrypted snapshot were unchanged. Inside the application container, the [read script](../../completion/bench-directory.mjs) ran against the local application listener with `VISIBLE_TOTAL=100054` and `--synthetic-copy`.

All 80 timed requests and four warmups passed. Each row below uses 20 samples. See [individual timings](directory.json) and [run output](directory.log).

| Request | p50 in ms | p95 in ms | Maximum in ms |
| --- | ---: | ---: | ---: |
| First 25 contacts | 876.5 | 1,055.6 | 1,501.8 |
| Page 3,900 | 1,594.5 | 2,130.6 | 2,228.7 |
| Exact email | 2,605.3 | 3,496.1 | 3,651.7 |
| Exact email, four concurrent requests | 5,755.3 | 7,820.3 | 7,921.4 |

Exact search slowed under concurrency. Further tests should include simultaneous directory updates and representative customer data distributions before defining a service target. Both disposable projects had no running containers after this check. Test identity files, credentials and encrypted payloads were permission-checked and excluded from the published evidence.
