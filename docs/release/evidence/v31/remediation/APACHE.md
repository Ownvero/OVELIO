# Mautic Apache security update · 14 December 2026

The official Mautic 7.2.4 Apache image includes four Debian packages matching [CVE-2026-137827](https://security-tracker.debian.org/tracker/CVE-2026-137827) at 2.4.71-1~deb12u1. All four ship from the same Apache source package. The [local image recipe](../../../../../Dockerfile.mautic) upgrades them together to the listed fix, 2.4.72-1~deb12u1, without replacing the upstream entrypoint or application. All four Mautic roles share that build. Keep the upstream source and corresponding [Debian source record](https://snapshot.debian.org/archive/debian-security/20261214T212759Z/pool/updates/main/a/apache2/apache2_2.4.72-1~deb12u1.dsc) with the release review. Distribution approval remains open.

## Package provenance

- [Archive indexes](debian-indices.tsv) list the Debian Bookworm, updates and security InRelease hashes, dates, signing keys and main Packages.xz digests. The review used `sqv` with the system Debian archive keyring, checked codenames and expiry where present, and matched the compressed size and SHA-256 of each architecture index against its signed Release.
- [Package availability](debian-availability.tsv) includes all nine critical package names on each architecture. A dash means absent from that index or outside the upgrade set. Bookworm, updates and security offered no newer versions of libaom3, libsqlite3-0, libxml2, linux-libc-dev or zlib1g. This finding is limited to the reviewed suites and date.
- Downloaded all seven distinct Apache archives from both the active security mirror and the dated Debian snapshot. Each matched its authenticated SHA-256. Verified package name, version and architecture with `dpkg-deb --field`. Both targets share apache2-data. The [build script](../../../../../distribution/mautic/patch.sh) reads the [allowlist](../../../../../distribution/mautic/apache2.sha256), checks every selected archive before running dpkg, preserves local configuration and checks package status and Apache syntax. It updates the installed package database and file lists directly. Build-time APT indexes are unnecessary.

## Isolated AMD64 trial

The trial verified the [base manifest and configuration](pins.tsv), all 32 compressed SHA-256 digests and uncompressed diff IDs, and applied the filesystem layers in order including deletion markers. A private user namespace mapped extracted files to the test user. The test ran the checked-in shell script without network access. A local curl substitute supplied the verified Debian bytes. Tampered copies failed all four checks and left package versions unchanged. The valid run executed dpkg and its maintainer scripts. Service restarts were denied by the base image policy. Apache reported a hostname warning in the isolated namespace. Both configuration checks returned `Syntax OK` and retained the PHP and prefork modules. The HTTP/2 module did not appear in either module listing. No exemption relies on this observation.

| Metric | Upstream AMD64 scan | Updated AMD64 filesystem |
|---|---|---|
| Apache, binary, data, utilities | 2.4.71-1~deb12u1 | 2.4.72-1~deb12u1 |
| Debian / Node / Composer packages | 236 / 7 / 251 | 236 / 7 / 251 |
| Critical / high | 10 / 244 | 6 / 228 |
| Medium / low / unknown | 1,062 / 1,056 / 27 | 1,046 / 1,036 / 27 |
| CVE-2026-137827 | 4 | 0 |

Trivy 0.77.0 scanned the installed filesystem using the same 14 December database and all severities. The patched rootfs JSON SHA-256 is `a056ca9542cdfd5672ca5a3daa88eea0e5bccfe892a1bb38d9bdc7cca70599a7`, the converted CycloneDX SHA-256 is `3430cbc9249993623f70e494a4e9a004125b6f20727e11aaff54f5916c596daa`, and the installed Apache binary SHA-256 is `f6a3e1d79d03e5a9e8cd6b67642830b4c9be454f1c540fcf78a9b73b0b06e9d8`. These are local filesystem observations. Require native builds, image scans, deployment, migration and rollback trials on both platforms before acceptance. Keep all unreviewed findings open.
