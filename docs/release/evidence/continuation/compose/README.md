# ARM64 acceptance and recovery log

11 December 2026. Docker Engine ran inside a disposable ARM64 Linux virtual machine on Apple Silicon with hardware virtualisation. These results cover the repository's default Compose stack and local mail capture. No release build was published. Native Linux AMD64, a production TLS configuration and live provider accounts remain open.

[Image identities](builds.tsv) · [Health and state assertions](health.json) · [Migration ledger](migrations.tsv) · [Named tests](assertions.tsv) · [Decrypted snapshot checks](snapshot-checks.txt) · [Runtime scan](../IMAGES.md) · [Install and recovery guide](../../../RECOVERY.md)

## Sequence and failures

1. **Original V2** at `0e6318a6498879cbf0eb2730e0ab1d1a0958f207`. Start clean, exercise the real services and capture the original fixture receipts. The concurrent integration run passed 8 of 10 assertions. A mailbox export 500 failed INB-02 and parent INB-01. All four assertions passed when run separately. Browser navigation with CSV import and actual visit tracking passed. The third test exceeded 90 seconds. A fresh sign-in verified persisted data. Keep the concurrency and latency findings open.
2. **Snapshot**. The V2 backup helper staged four database backups and three file archives. Seal with age, decrypt for verification and compare all seven payloads. Protect the original settings separately. The verification key, backups, environment files, raw browser traces and credentials are excluded here.
3. **First upgrade** to `3f2cac1c2fbaf963f9ada041280994ae61da0b82` on the original volumes. Database reached 53 migrations. Original V2 receipts passed before the new journeys. The new receipts passed again after restart. All 12 integration assertions passed serially, including the two added in f97c55a. The first two browser tests passed. The final sign-in remained on the login page after enough logins to consume the administrator login budget. The two new cases now share the session for the same actor. The deployed rate limit and browser checks remain intact.
4. **First recovery**. Stop V3. Restore the encrypted V2 snapshot into new volumes with the V2 image and configuration. The restored data passed. The earlier V2 browser case passed with all checks intact in 29.4 s using a 240 s test limit. This does not resolve the earlier timing issue.
5. **Final image** at `ccda337cd47569a2c3baeb94b3f4e7fecca6272d`. Build from a clean Git archive with the repository Dockerfile using Compose. Confirm the unprivileged node account and Node 22.24.0. Confirm that npm, npx, yarn and corepack are absent from the runtime path. The deployment health endpoint must match the full SHA. The upgrade starts from the decrypted V2 backup in a separate project. The 53 ordered migration names match the first upgraded database. Original identifiers passed before new integration fixtures were written. All 12 serial integration assertions and all three browser journeys passed with the standard browser time limits. The third took 47.8 s. The app and worker were restarted. Deployment SHA, PostgreSQL storage and new receipts passed again.
6. **Final rollback**. Take the upgraded services down. In a fresh fallback project restore all seven encrypted V2 payloads using the saved V2 secrets and the V2 Compose file. Start the original V2 image. Health returned the original full SHA, deployment mode and PostgreSQL storage. The database reported exactly the 44 V2 migration names. The original receipts and user ID passed again. No downgrade SQL was applied to the V3 volumes.
7. **Clean install and isolation**. A separately initialised V3 project on ports 3101 and 8026 returned the final SHA and all 53 migration names in exactly the same order as the upgrade. The fixture objects were absent. Login with the original administrator password and login as the original fixture user both returned HTTP 401. This verifies independent installations only.

## What is checked

[State verification](../../../../../test/integration/verify-state.ts) uses the original user's credentials and checks the user ID, contact, campaign, workflow, analytics website, deal, email design, published page and flow, media type, goal and page views. The isolated mode expects these records to be absent and rejects the previous user's and administrator's credentials. The application database, Mautic, Listmonk and Umami retain their own stores. These assertions sample linked records. They do not compare every row or test pooled tenancy.

[Integration cases](../../../../../test/integration/continuation.test.ts) exercise a discarded two-row duplicate dry run, a public quiz, server-side scoring, CRM capture without consent, draft recurrence, private variants and stale writes. IQ-25 uses a signed payment fixture. The services suite exercises delivery to a local sink and cross-engine unsubscribe. The [browser suite](../../../../../test/e2e/console.spec.ts) uses the actual gateway and local services. No customer traffic or external billing was used.

The [read-only funnel check](../../../../../test/integration/verify-funnel.ts) used the newly generated marketer account after integration. Under the same date filters it found three leads, two with a later deal and two with a win. The [observed counts](funnel.txt) and ordered contact links matched the authenticated CSV export. It also checked that each list was a subset of its predecessor and contained no duplicate links. The BI-05a fixture separately distinguishes an open deal from a win.

## Reproduction notes

Use two private clean checkouts and retain the exact V2 project credentials securely. Install dependencies with Node 22 and npm ci, plus the Playwright Chromium browser, on the test host. Follow the [operator guide](../../../RECOVERY.md) for the build, encryption, restoration and cutover steps. Set OVELIO_COMMIT from the detached checkout before building. EVIDENCE_CHECKOUT is the absolute path of the continuation branch checkout with Node dependencies installed. Run only against disposable local fixtures. The integration suite sends mail to the configured sink, writes records and changes settings.

```sh
# Generate baseline receipts in V2. Keep the entire test-results directory private.
node --import tsx --test test/integration/*.test.ts
npx playwright test test/e2e/console.spec.ts --trace off
node --import tsx test/integration/verify-state.ts persisted

# In the upgraded checkout, copy in the original receipts before starting new journeys.
node --import tsx test/integration/verify-state.ts persisted
node --import tsx --test --test-concurrency=1 test/integration/*.test.ts
# Run the additional verifier from the evidence checkout with the upgraded project as cwd.
node --import tsx "$EVIDENCE_CHECKOUT/test/integration/verify-funnel.ts"
npx playwright test test/e2e/console.spec.ts --trace off
docker compose restart app worker
# Wait for a successful health check with the exact expected commit.
node --import tsx test/integration/verify-state.ts persisted
```

Retain the original V2 receipts separately for testing the restored old installation. The new suite writes its own receipts for the restart and second installation checks. Use separate projects, ports and credentials for the isolation run. The original administrative password is required by the negative assertion and must never enter a committed file or log. Preserve all failed runs. The [separate PostgreSQL rehearsal](../postgres-recovery.txt) covers transactional failure and checksum rejection.

After restoring V2 and repeating the persisted check with the old receipts, stop the fallback services. For the isolation test use the upgraded receipts and the following commands from the V3 checkout. Keep the main test environment in .env, set OVELIO_PRIMARY_TEST_PASSWORD privately from that installation and leave APP_ORIGIN and the admin login variables unset in the calling shell so the separate environment file supplies them.

```sh
export COMPOSE_PROJECT_NAME=ovelio-isolated
unset COMPOSE_FILE
export OVELIO_COMMIT="$(git rev-parse HEAD)"
OVELIO_PORT=3101 MAILPIT_PORT=8026 sh deploy/init-env.sh .env.isolated
docker compose --env-file .env.isolated up -d --wait --wait-timeout 600
curl -fsS http://localhost:3101/api/health
OVELIO_TEST_ENV_FILE=.env.isolated node --import tsx test/integration/verify-state.ts isolated
unset OVELIO_PRIMARY_TEST_PASSWORD
docker compose --env-file .env.isolated down
```
