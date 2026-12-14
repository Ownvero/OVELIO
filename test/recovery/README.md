# Native installation and recovery checks

Use a fresh, disposable Linux host for these tests. The verification workflow uses hosted AMD64 runners with no provider credentials, two loopback ports per installation and locally generated synthetic accounts. The stack delivers only to Mailpit. Never use a customer project, its keys or its backups.

## Two active projects

The acceptance job leaves the first installation running after its restart and backup. It starts a second project from a newly generated environment on a different hostname and separate loopback ports. The existing state check exercises empty storage and rejection of the first administrator password. The additional `verify-isolation.ts` check replays sessions in both directions, writes concurrent records and checks both HTTP and SQL reads. It also compares credentials, network and volume membership, PostgreSQL cluster identifiers, direct media reads and delivery counts. The first project must still work before the existing plaintext restore rehearsal continues.

## Upgrade and recovery

The recovery job uses two sibling checkouts called `candidate` and `previous`. The earlier checkout must be commit `69f0592ed9b8bc0eab59eb3deb1688c303ca2091`. Install the candidate dependencies with `npm ci` and Playwright Chromium with its system dependencies. The host needs Bash, Git, Docker Compose v2, Node 22, OpenSSL, curl, jq and age. From a fresh candidate checkout run the following commands.

```sh
sh scripts/test-encrypted-backup.sh
sh scripts/test-media-recovery.sh
bash test/recovery/rehearse-images.sh ../previous
```

The script builds both versions, seeds the old installation with real engine records, snapshots it and brings up the candidate on the existing volumes. It checks all migration file hashes, service and initializer status, Mautic role permissions and category references, original database identities, records and media ownership. The Mautic checks cover the two edited historical migrations, Version20211209022550 and Version20260616075543, on the unprefixed stock schema.

It takes a second encrypted snapshot after creating a candidate-only record. Recovery and rollback each use fresh volumes, the corresponding encrypted data and the original image IDs. Rollback restores the earlier data before starting the earlier application. It must omit the later write. Both restorations reject captured sessions and require fresh authentication. The temporary identity, credentials, receipts and snapshots stay in a private directory that is removed on exit. The runner must also be discarded after cancellation or host failure.

## Evidence and limits

The independent image job rebuilds the two local images and resolves each pinned upstream image. It records every severity, a CycloneDX inventory, the image IDs and the shared Trivy database digest. A version tag with high or critical findings fails the scan gate. The three-day Actions artifact contains scanner output only. Review actual workflow results for the tested commit before recording a pass.

These jobs exercise native AMD64. A future ARM64 run needs a confirmed native Linux runner with Docker, a compatible Chromium build and adequate disk and RAM. Run acceptance, recovery and image checks on that runner and retain its separate results. The architecture assertions reject emulation on a different host. A cross-build alone cannot establish native operation.
