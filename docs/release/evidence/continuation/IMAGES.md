# Local image assessment · 11 December 2026

Trivy 0.77.0, vulnerability database updated 19:05 UTC on 11 December. Local Docker ARM64 images only. Scanned offline with OS and library package detection. The results use Trivy severity and count package finding rows, including multiple copies, binaries or affected packages. A single identifier can occur in several images. Severity does not establish reachability or exploitability. Unknown severity and findings without a supplied fix remain in the [detail file](image-findings.tsv).

| Image | Installed components¹ | Critical | High | Medium | Low | Unknown | Unique advisory IDs |
|---|---:|---:|---:|---:|---:|---:|---:|
| ovelio-local:3.0.0 (ccda337) | 483 | 1 | 24 | 115 | 99 | 17 | 128 |
| caddy:2.11.2-alpine | 181 | 3 | 97 | 128 | 113 | 12 | 225 |
| postgres:17.9-alpine | 51 | 1 | 72 | 67 | 48 | 6 | 154 |
| mariadb:11.8.5 | 156 | 1 | 35 | 486 | 90 | 6 | 345 |
| mautic/mautic:7.2.2-apache | 1234 | 14 | 505 | 2274 | 1329 | 69 | 2979 |
| listmonk/listmonk:v6.2.0 | 91 | 1 | 63 | 67 | 24 | 10 | 130 |
| umamisoftware/umami:3.5.0 | 379 | 2 | 38 | 24 | 13 | 0 | 60 |
| axllent/mailpit:v1.28.4 | 90 | 3 | 77 | 79 | 44 | 10 | 155 |
| Earlier app 3f2cac1 | 681 | 8 | 70 | 166 | 108 | 22 | 234 |

¹ Component entries in each CycloneDX inventory. The earlier application is a comparator, excluded from the totals. See [image identifiers and checksums](image-identities.tsv). All inspected images are linux/arm64. The Docker metadata values are local image IDs and any reported repository digests.

The eight images, including the development-only mail sink, returned **26 critical and 911 high rows**, with 3396 distinct advisory IDs across all severities. Keep the release on hold. The production override changes the delivery setup. Review applicability per deployment.

## Runtime change

The original app had eight critical and 70 high package rows. The original six Debian critical rows included GnuTLS, Perl and zlib. The other two came from the base image’s globally installed npm tree, outside the application lock. The runtime now uses the pinned Node 22.24.0 multi-architecture index. The app is still compiled with the pinned Node 22.22.2 toolchain. The runtime removes package manager binaries and their trees from the merged filesystem. Parent layers still exist. The direct Node commands used by Compose are unchanged. No engine update was inferred from the Node change.

One remaining zlib1g match, CVE-2023-45853, relates to MiniZip. [Debian’s tracker](https://security-tracker.debian.org/tracker/CVE-2023-45853) says the relevant contributed code is not built from Bookworm’s zlib source. Keep the scanner row visible and have the release reviewer record the applicability decision against the exact shipped components. No vulnerability was suppressed. A dash in the path column indicates that no separate package path was supplied.

## Reproduce

For each local image in the digest register, initialise a current Trivy database and record its timestamp before scanning. The original run kept the database fixed for comparisons. The separate CycloneDX documents retain package inventories. Advisory narratives are omitted from these exports, including generic secret examples in upstream descriptions. Checksums cover the delivered files. The JSON vulnerability scan supplies the findings. No image, private database or credentials are distributed with the evidence.

```sh
trivy image --skip-db-update --offline-scan --skip-java-db-update --parallel 1 --timeout 20m --scanners vuln --image-src docker --list-all-pkgs --format json --output image.json "$IMAGE"
trivy convert --format cyclonedx --output image.cdx.json image.json
```
