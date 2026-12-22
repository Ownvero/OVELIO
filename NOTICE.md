# Third-party software

Ownvero CRM uses separately deployed upstream engines through their HTTP APIs. The Compose release pins their upstream versions. Keep the engine licence and copyright notices with redistributed copies.

| Engine | Release | License | Corresponding upstream source |
| --- | --- | --- | --- |
| Mautic | 7.2.4 | GPL-3.0-or-later | [Application source](https://github.com/mautic/mautic/tree/7.2.4), [official image recipes](https://github.com/mautic/docker-mautic) |
| Listmonk | 6.2.0 | AGPL-3.0-only | [Application source and image recipe](https://github.com/knadh/listmonk/tree/v6.2.0) |
| Umami | 3.5.1 | MIT | [Application source](https://github.com/umami-software/umami/tree/v3.5.1), deployed from the official `umamisoftware/umami` Docker Hub image |

The [local Mautic build](Dockerfile.mautic) applies the [Apache 2.4.72 Bookworm security update](https://snapshot.debian.org/archive/debian-security/20261214T212759Z/pool/updates/main/a/apache2/apache2_2.4.72-1~deb12u1.dsc) to the official image. Preserve the Debian package notices, patches, corresponding sources, build instructions and applicable licence terms before any transfer. The Mautic application source is unchanged.

The [upstream license texts](deploy/licenses) accompany this repository. [Package metadata and the resolution of transitive npm dependencies](package-lock.json) identify the JavaScript dependency inventory. Run `npm sbom --omit=dev --sbom-format spdx` to capture the runtime inventory for a release. Preserve the license notices in the npm packages, base images and runtime images.

| Supporting runtime | Release | Primary license and source |
| --- | --- | --- |
| Caddy | 2.11.9 | [Apache-2.0](https://github.com/caddyserver/caddy/tree/v2.11.9) |
| PostgreSQL | 17.12 | [PostgreSQL License](https://www.postgresql.org/ftp/source/v17.12/) |
| MariaDB Server | 11.8.10 | [GPL-2.0](https://github.com/MariaDB/server/tree/mariadb-11.8.10) |
| Node.js | 22.24.0 on Alpine 3.25 for runtime and build | [Runtime notices](https://github.com/nodejs/node/blob/v22.24.0/LICENSE) |
| Mailpit | 1.35.1 | [MIT](https://github.com/axllent/mailpit/tree/v1.35.1) |

| Interface library | Release | License and source |
| --- | --- | --- |
| Astryx design system (`@astryxdesign/core`, `@astryxdesign/theme-neutral`) | 0.7.17 | [MIT, © Meta Platforms, Inc. and affiliates](https://github.com/meta/astryx) |
| StyleX runtime (`@stylexjs/stylex`) | 0.19.2 | [MIT, © Meta Platforms, Inc. and affiliates](https://github.com/facebook/stylex) |
| Figtree typeface (bundled by the Astryx neutral theme) | — | SIL Open Font License 1.1, text in `node_modules/@astryxdesign/theme-neutral/fonts/figtree.LICENSE.txt` |
| Lucide icons (`lucide-react`) | 1.77.0 | [ISC](https://github.com/lucide-icons/lucide) |
| GrapesJS and `grapesjs-mjml` | 0.23.9 and 1.0.8 | BSD-3-Clause in the pinned package metadata |
| [zip.js](https://github.com/gildas-lormeau/zip.js) (browser XLSX import) | 2.25.1 | [BSD-3-Clause](deploy/licenses/zip.js-2.25.1.txt) |
| MJML | 5.4.1 | MIT in the pinned package metadata |
| React Flow (`@xyflow/react`) | 12.12.1 | MIT in the pinned package metadata |
| dnd-kit (`core`, `sortable`, `utilities`) | 6.3.1, 10.0.0, 3.2.2 | MIT in the pinned package metadata |

| Server runtime library | Release | License (from the pinned package metadata) |
| --- | --- | --- |
| Next.js (`next`), React and React DOM | 16.4.6, 19.3.1 | MIT |
| PGlite (`@electric-sql/pglite`, embedded PostgreSQL for the developer preview and tests) | 0.5.16 | Apache-2.0; bundles PostgreSQL under the PostgreSQL License. Keep both texts from the package |
| node-postgres (`pg`) | 8.23.1 | MIT |
| Nodemailer and `smtp-server` | 10.6.1, 3.21.7 | MIT-0 |
| Zod, tsx, Papa Parse, sanitize-html | 4.6.7, 4.23.15, 5.5.2, 2.18.2 | MIT |

| Development and test tool (not in the runtime image) | Release | License (from the pinned package metadata) |
| --- | --- | --- |
| axe-core and `@axe-core/playwright` (WCAG checks in the release evidence) | 4.14.1, 4.14.0 | MPL-2.0; used unmodified as a dev dependency |

Ownvero CRM uses Astryx's components and neutral theme with its own colour tokens and brand mark. It does not reproduce Astryx, Meta, Umami or other upstream branding.

You can charge for hosting or distribution. For distributed GPL or AGPL covered binaries and images, provide corresponding source for the exact distributed versions, including applicable modifications and build scripts, through a mechanism permitted by the licence. A modified AGPL-covered service needs a prominent way for network users to receive the corresponding source. Retain Umami's MIT copyright and permission text. Assess the combined work and any plugins separately before choosing commercial distribution terms. [GPLv3](https://www.gnu.org/licenses/gpl-3.0.html), [AGPLv3](https://www.gnu.org/licenses/agpl-3.0.html), [GNU aggregate guidance](https://www.gnu.org/licenses/gpl-faq.html#MereAggregation).

The upstream marks belong to their respective owners. These notices cover third-party components and do not establish a distribution licence for new Ownvero CRM code.

Optional operator tools are separate downloads. [age](https://github.com/FiloSottile/age) is used for encrypted snapshots. No age binary is distributed in the application image.
