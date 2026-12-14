# C14, C29 and H05 recovery probes · 14 December 2026

Linux AMD64, Node 24.22.3, Docker 29.9.2 with rootless VFS, PostgreSQL 17.12 and age 1.2.1. All fixtures were synthetic. The database rehearsals here target the original 62 migration set at `7604214` with the new restore scripts. Re-run against the final integrated migration set.

- `sh scripts/test-pg-recovery.sh` and `sh scripts/test-pg-recovery.sh 7558dd2` exercised [44 → 62](pg44-green.log) and [54 → 62](pg54-green.log), including rollback, checksum rejection, restart and original table and owner checks. The new fixture failed under the prior revocation logic. Applying the revised cleanup twice revoked pending OAuth attempts, invites, analytics keys and browser, portal and chat sessions while retaining member and chat records.
- `sh scripts/test-encrypted-backup.sh` [passed](age-green.log). The old manifest validator accepted an eighth checksum entry without a final newline. Verification now rejects unknown, malformed or duplicate names.
- The pinned Mautic AMD64 image configuration `e984c16dfe48ad7212e3b17abcb3f76cb922d66eeaa24fb7a3271199434b3817` declares both media child volumes. A Docker probe with an explicit parent and image-declared children created two additional anonymous volume IDs. `sh scripts/test-media-recovery.sh` [exercised](media.log) the revised tar helpers with that layout, restored into fresh named volumes and checked content and numeric ownership. This is a storage fixture using the pinned Listmonk image for shell and tar.
- The pinned Listmonk health command failed in this environment because BusyBox wget used an HTTP proxy for the loopback request. Explicit local-only `wget -Y off` succeeded and the service became healthy. The same local-only setting applies to Caddy.

These probes alone do not establish uninterrupted full-stack recovery, an unmodified production installation, provider reconciliation or native ARM64 acceptance.

## C11, C12 and C28 load checks

`node --import tsx scripts/bench-engine-reads.ts --local-fixture --active` on the `7604214` app tested 100 tracked links and 100 pixels through Caddy and real Umami 3.5.0. The local rootless VFS assembly used verified upstream layers flattened into one image and a mounted Next production build. The mailbox was empty. Other tests shared the same four CPU cores.

[All 100 timed reads returned successfully](engine-reads-baseline.json) in 25.498 seconds, with ten reads and two local tracking requests per round. Each chart batch contains up to 20 IDs. All 200 fixtures recorded at least one event. The 110 link requests returned 307 without following the redirects, and 110 pixel requests returned 200. The last 20 pixel cleanup requests exceeded the 180-write console limit in one minute. These exact fixture records were removed and verified in the next interval. The harness now paces setup and teardown separately from measured traffic. No permission or rate limit changed.

`node --import tsx scripts/bench-inbox-concurrency.ts --local-fixture` is a separate exercise on a disposable synthetic Compose stack. It creates 100,000 mailbox activities across four real directory contacts, submits two simultaneous single-row CSV imports and cycles a mailbox grant ten times. Each cycle verifies authorised exports and post-revocation denial. Reads issued during the change are counted separately. The script removes its mailbox, member and activity fixtures. The six synthetic contacts and import history intentionally remain available to the worker and restore checks.
