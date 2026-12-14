# C14, C29 and H05 recovery probes · 14 December 2026

Linux AMD64, Node 24.22.3, Docker 29.9.2 with rootless VFS, PostgreSQL 17.12 and age 1.2.1. All fixtures were synthetic. The database rehearsals here target the original 62 migration set at `7604214` with the new restore scripts. Re-run against the final integrated migration set.

- `sh scripts/test-pg-recovery.sh` and `sh scripts/test-pg-recovery.sh 7558dd2` exercised [44 → 62](pg44-green.log) and [54 → 62](pg54-green.log), including rollback, checksum rejection, restart and original table and owner checks. The new fixture failed under the prior revocation logic. Applying the revised cleanup twice revoked pending OAuth attempts, invites, analytics keys and browser, portal and chat sessions while retaining member and chat records.
- `sh scripts/test-encrypted-backup.sh` [passed](age-green.log). The old manifest validator accepted an eighth checksum entry without a final newline. Verification now rejects unknown, malformed or duplicate names.
- The pinned Mautic AMD64 image configuration `e984c16dfe48ad7212e3b17abcb3f76cb922d66eeaa24fb7a3271199434b3817` declares both media child volumes. A Docker probe with an explicit parent and image-declared children created two additional anonymous volume IDs. `sh scripts/test-media-recovery.sh` [exercised](media.log) the revised tar helpers with that layout, restored into fresh named volumes and checked content and numeric ownership. This is a storage fixture using the pinned Listmonk image for shell and tar.
- The pinned Listmonk health command failed in this environment because BusyBox wget used an HTTP proxy for the loopback request. Explicit local-only `wget -Y off` succeeded and the service became healthy. The same local-only setting applies to Caddy.

These probes alone do not establish uninterrupted full-stack recovery, an unmodified production installation, provider reconciliation or native ARM64 acceptance.
