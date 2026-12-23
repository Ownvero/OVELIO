# Native installation and recovery checks

Use a fresh, disposable Linux host for these tests. The verification workflow uses hosted AMD64 and native ARM64 runners with no provider credentials, two loopback ports per installation and locally generated synthetic accounts. The stack delivers only to Mailpit. Never use a customer project, its keys or its backups.

## Fresh installation

On a clean GitHub-hosted Linux runner with no provider settings, the installer job checks out the candidate, runs `npm ci`, tests the refusal paths and runs `bash test/recovery/rehearse-installer.sh`. The script exports a native application archive through an isolated BuildKit builder. It checks the revision, file digest, platform and runtime user, then creates a matching temporary installer receipt in a disposable source tree. The regular installer must accept that archive and start the services. The job checks database and media persistence across restart and requires an empty local sink. It neither uploads the archive nor replaces the separately assembled kit receipts.

## Two active projects

The AMD64 deployment job leaves the first installation running after its restart and backup. It starts a second project from a newly generated environment on a different hostname and separate loopback ports. The existing state check exercises empty storage and rejection of the first administrator password. The additional `verify-isolation.ts` check replays sessions in both directions, writes concurrent records and checks both HTTP and SQL reads. It also compares credentials, network and volume membership, PostgreSQL cluster identifiers, direct media reads and delivery counts. The first project must still work before the existing plaintext restore rehearsal continues.

## Upgrade and recovery

The recovery job uses two sibling checkouts called `candidate` and `previous`. The earlier checkout must be commit `ef2c78ff0b082f353144d37ec5ae2cade9bd16f5`. Install the candidate dependencies with `npm ci` and Playwright Chromium with its system dependencies. The host needs Bash, Git, Docker Compose v2, Node 22, OpenSSL, curl, jq and age. From a fresh candidate checkout run the following commands.

```sh
sh scripts/test-encrypted-backup.sh
sh scripts/test-media-recovery.sh
bash test/recovery/rehearse-images.sh ../previous
```

The script builds both versions, seeds the old installation with real engine records, snapshots it and brings up the candidate on the existing volumes. It checks all migration file hashes, service and initializer status, Mautic role permissions and category references, original database identities, records and media ownership. The Mautic checks cover the two edited historical migrations, Version20211209022550 and Version20260616075543, on the unprefixed stock schema.

It takes a second encrypted snapshot after creating a candidate-only record. Recovery and rollback each use fresh volumes, the corresponding encrypted data and the original image IDs. Rollback restores the earlier data before starting the earlier application. It must omit the later write. Both restorations reject captured sessions and require fresh authentication. The temporary identity, credentials, receipts and snapshots stay in a private directory that is removed on exit. The runner must also be discarded after cancellation or host failure.

## Evidence and limits

The independent image job rebuilds the two local images and resolves each pinned upstream image. It records every severity, a CycloneDX inventory, the image IDs and the shared Trivy database digest. A version tag with high or critical findings fails the scan gate. The three-day Actions artifact contains scanner output only. Review actual workflow results for the tested commit before recording a pass.

Recovery and image checks run on both ubuntu-24.04 and ubuntu-24.04-arm. Require both receipts on the exact revision. The architecture assertions reject emulation on a different host. The deployment job runs all engine suites on AMD64. The integration files execute sequentially because one file deliberately transfers records and invalidates in-flight responses for the whole test workspace. Concurrent reassignment and mailbox revocation tests still run inside the suites. The benchmark after restore exercises 12 readers alongside imports and tracking.

Native jobs build from source. Record the IDs of separately assembled images and test those archives before trusting a new installation. See [the remediation register](../../docs/release/REMEDIATION.md).
