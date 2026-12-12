# Image inventory and unresolved findings · 12 December 2026

**Distribution blocked.** The [upstream index and platform digests](pins.tsv) identify seven original registry images. [Application manifest identities](app-pins.txt) are ordered by architecture, OCI manifest, Node base manifest, configuration and runtime source commit. Each local application tar also carries a Docker loading manifest. Registry pins are independent of the flattened test images used in the constrained local stack.

Trivy 0.77.0, vulnerability database updated 12 December at 13:08 UTC, was run against each immutable Linux AMD64 and ARM64 platform manifest. The two local application scans used the OCI layouts. All 16 have vulnerability-enabled CycloneDX and native JSON reports in the private evidence archive. The native reports supply the severity counts. The [priority ledger](priority.tsv) retains 1,866 critical and high package matches with advisory, package, installed version, available fix, status, ecosystem and reference. Counts include repeated dependencies and architectures. They are neither unique CVEs nor proof of exploitability. No findings were excluded from the scans. [Machine totals](image-totals.json) include medium, low and unknown.

Each architecture returned the following counts. A high count in the development sink still matters for operators using it.

| Component | Critical | High | First review and acceptance requirement |
|---|---:|---:|---|
| Mautic | 14 | 501 | Prioritise Apache CVE-2026-137827 and XML handling, then bundled simple-git, argv-parser and cross-spawn. Establish whether development files are executable at runtime. Check linux-libc-dev separately from the host kernel. Verify updated upstream builds with asset, hook, audience, queue and suppression exercises. |
| Listmonk | 1 | 63 | Echo CVE-2026-118264, Go runtime and crypto libraries. Require a vendor build with fixed dependencies, then test holdback, opt-outs and duplicate relay handling. |
| Umami | 2 | 38 | cross-spawn CVE-2026-137199 appears in two versions. Review tar and undici. Verify tracking, redirects, exports and chart APIs after replacement. |
| PostgreSQL | 1 | 72 | Identify the embedded Go executable for CVE-2025-68121 and update the runtime and affected OS packages. Repeat both major upgrade sources, checksums and logical restore on a supported patch. |
| MariaDB | 1 | 35 | Confirm the same Go advisory's binary scope and OpenSSL and rsync updates. Rehearse the journey database dump and restore with engine migrations. |
| Caddy | 3 | 97 | Front-door exposure takes priority. Resolve CVE-2026-111497, CVE-2026-30836, CVE-2026-33186, Go, curl and crypto dependencies. Repeat host, TLS, tracking, path and header checks. |
| Mailpit | 3 | 77 | Local test sink only. Replace affected Go and OpenSSL builds and recheck MIME and SMTP operations. Never expose the development inbox publicly. |
| OVELIO | 1 | 24 | CVE-2023-45853 is matched to Debian zlib1g. [Debian](https://security-tracker.debian.org/tracker/CVE-2023-45853) distinguishes the MiniZip code. The scanner status is will_not_fix. Both [OCI file inventories](ZLIB.md) support non-applicability to the packaged Debian library. Keep both matches pending independent review. Review remaining OS updates, then rebuild and repeat both architectures. |
| **Per architecture** | **26** | **907** | Every change requires a new manifest and scan. |

The application [production audit](prod-audit.json) and [full audit](dev-audit.json) returned zero npm advisories. The [production npm SBOM](prod-app.cdx.json) is lock-based. npm audit does not cover the OS, bundled tools or every advisory source. Individual package reachability, supplier response and signed disposition remain outstanding. A package match with a reported patch is a remediation lead. It does not establish that an engine-compatible image exists.

## Reproduction

With a current database and the selected digest, scan each upstream target using `trivy image --image-src remote --platform linux/amd64 --scanners vuln --format json --output result.json repository@sha256:…`. Repeat for ARM64 and with `--format cyclonedx`. For a local layout, replace the image reference with `--input <layout-directory>`. Check the config ID in the JSON against the OCI manifest and validate the uncompressed layer digests. Preserve reports before accepting any risk decision.

The private application packages used the locked production dependency graph for each platform, Next output compiled on Linux AMD64, and the pinned Node 22.24.0 Debian slim base. They exclude build cache, environment files and development tools. Runtime package-manager files are removed by layer whiteouts. Cross-installing esbuild selected a host executable, which was replaced in the ARM64 staging tree with the locked @esbuild/linux-arm64 0.28.2 binary. Both manifests, config IDs, compressed blobs and uncompressed diff IDs were checked. AMD64 loaded through Docker. ARM64 did not run. These are evaluation assemblies and their checksums do not apply to a new Dockerfile build.
