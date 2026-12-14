# Container findings · 14 December 2026

**Distribution remains blocked.** Every ledger decision stays open. Trivy 0.77.0 used the database updated 2026-12-14 19:30:08 UTC. 16/16 image reports are available and 16/16 CycloneDX files match their Trivy version and image config. 1,866 current high or critical package matches span 499 advisory IDs. The feeds list versions containing fixes for 1,378 matches and leave 488 without a listed fix.

The historical ledger had 26 critical and 907 high matches per architecture. All 1,866 occurrences are retained. Of these, 1,860 repeat unchanged and 4 changed in the feed. Current reports omit 2 historical matches. 4 additional priority matches appear in the current reports. Missing or reclassified rows need review.

| Image | AMD64 critical / high | ARM64 critical / high | Scope and next check |
|---|---:|---:|---|
| mautic | 15 / 500 | 15 / 500 | Patch the Apache family together. Check PHP and XML handling, bundled Node packages, form submissions, suppression and queues. |
| caddy | 3 / 97 | 3 / 97 | Replace the edge image and verify TLS, routes, proxy headers and body limits. |
| listmonk | 1 / 63 | 1 / 63 | Require a patched Go build, including Echo. Repeat send, unsubscribe and duplicate prevention checks. |
| postgres | 1 / 72 | 1 / 72 | Verify the Go helper and distro packages. Retest both upgrade paths and logical restore. |
| mariadb | 1 / 35 | 1 / 35 | Check the helper, TLS stack and rsync. Repeat engine migrations and restore. |
| mailpit | 3 / 77 | 3 / 77 | Isolate the development inbox. Replace affected runtime and TLS packages and verify SMTP and MIME handling. |
| umami | 2 / 38 | 2 / 38 | Review each bundled cross-spawn copy separately. Rebuild and verify tracking, redirects and exports. |
| ovelio | 1 / 24 | 1 / 24 | Verify the rebuilt config and layers. Patch the runtime base and retest both architectures. |

**amd64** covers 8/8 images with 27 critical, 906 high, 3,273 medium, 1,765 low, 108 unknown.

**arm64** covers 8/8 images with 27 critical, 906 high, 3,273 medium, 1,765 low, 108 unknown.

| Platform | Rating | Supplier fix listed | Affected | Fix deferred | Will not fix | Other |
|---|---|---:|---:|---:|---:|---:|
| amd64 | critical | 20 | 4 | 1 | 2 | 0 |
| amd64 | high | 669 | 194 | 38 | 5 | 0 |
| arm64 | critical | 20 | 4 | 1 | 2 | 0 |
| arm64 | high | 669 | 194 | 38 | 5 | 0 |

## Evidence for review

- The historical identity fields repeat on 44 additional rows. The ledger counts each occurrence separately, including multiple Node package locations.
- CVE-2026-139493 for `linux-libc-dev` changed from HIGH to LOW in mautic-amd64, mautic-arm64.
- CVE-2026-133761 for `symfony/serializer` in mautic-amd64, mautic-arm64 — the listed fix versions changed.
- CVE-2026-145924 for `linux-libc-dev` in mautic-amd64, mautic-arm64 — a new priority match.
- CVE-2026-145925 for `linux-libc-dev` in mautic-amd64, mautic-arm64 — a new priority match.
- CVE-2026-143467 for `linux-libc-dev` in mautic-amd64, mautic-arm64 — absent from the current report, with no inference of remediation.
- caddy carries Go v1.26.0 in `/usr/bin/caddy` on amd64, arm64.
- listmonk carries Go v1.26.1 in `/listmonk/listmonk` on amd64, arm64.
- mailpit carries Go v1.25.6 in `/mailpit` on amd64, arm64.
- mariadb carries Go v1.24.6 in `/usr/local/bin/gosu` on amd64, arm64.
- postgres carries Go v1.24.6 in `/usr/local/bin/gosu` on amd64, arm64.
- CVE-2025-68121 concerns Go TLS. Check whether each affected executable uses the relevant TLS functions, including any user-switching helper. Require a vendor rebuild and test the resulting binary.
- mautic-amd64, mautic-arm64 each have 4 critical and 283 high matches on `linux-libc-dev` 6.1.192-2 from source `linux`. This package supplies userspace build headers. Verify dependent builds and assess the host kernel separately.
- Mautic carries tar 7.5.22 under both the system npm directory and the web application. Review both copies. Each contributes 22 high matches per scanned architecture.
- Mautic ships simple-git, argv-parser and cross-spawn under `/var/www/html/node_modules`. Check production entry points and remove unused tools from the vendor build. Apache CVE-2026-137827 maps to four packages sharing one source. Verify the patched HTTP server and enabled modules.
- Umami bundles separate cross-spawn versions 6.0.6, 7.0.6 in the application. Trivy also identifies tar and undici under the pnpm distribution. Check package-manager tools separately from application code.
- [Debian distinguishes MiniZip](https://security-tracker.debian.org/tracker/CVE-2023-45853) from its Bookworm zlib build. Keep CVE-2023-45853 open for independent component review. Check other zlib advisories separately. Never transfer evidence between images.
- The [OVELIO amd64 archive inventory](minizip-amd64.json) matches the current report. It records 0 MiniZip name matches and checks 88 package lists. Static or renamed copies remain unverified.
- The [OVELIO arm64 archive inventory](minizip-arm64.json) matches the current report. It records 0 MiniZip name matches and checks 88 package lists. Static or renamed copies remain unverified.

## How to reproduce and read the ledger

For each available OVELIO tar, run `python3 minizip.py ARCH --delivery DELIVERY --evidence EVIDENCE` with its assembled image sidecar. The check verifies the archive, descriptors and compressed layer identities. It follows whiteouts, checks package lists, and verifies library hashes and ownership without executing image code.

Run `python3 refresh.py --reports REPORTS --baseline BASELINE --evidence EVIDENCE` with the native reports and matching CycloneDX files, the 12 December completion directory and the directory with the assembled image sidecars. The script reads local evidence only. It checks platform, scanner version and upstream platform digest. Application checks use the image config and ordered uncompressed layer IDs. The database time comes from the batch version file.

Each `findings-*.tsv` row identifies its original line in `priority.tsv` and the current zero-based `Results/Vulnerabilities` index pair. Pairing uses image, architecture, ecosystem, advisory, package and installed version. Duplicate occurrences prefer matching severity, fix and status, then path and index. The earlier ledger lacked path identifiers. Version changes therefore yield separate prior and current rows.

Use [reports.tsv](reports.tsv) for report hashes and counts, [critical.tsv](critical.tsv) for current critical advisories, [components.tsv](components.tsv) for package sources, layers and paths, and [scope.tsv](scope.tsv) for review groups. Trivy’s `fixed` status means the feed lists a fix. Verify the supplier build, replace the affected image, repeat its functional checks and rescan the released digest. Require vendor evidence and independent approval for any exception.
