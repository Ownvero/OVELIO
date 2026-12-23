# V3.1 checkpoint · 14 December 2026

Continue on `codex/ownvero-crm-v3.1-completion-20261214`. Reference the [current integration record](../../BUILD_PROGRESS.md) and [release evidence](../release/V31.md). All 62 prior migration files are retained, with 13 additions through 117. Reserve fresh IDs above 117. Review the Mautic child volumes before any previous installation is recreated. Independent approvals, security disposition and engineering gates remain open.

# Ownvero CRM 3.0 tracker

## Consolidated evaluation · 12 December 2026

Continue from [draft PR 7](https://github.com/Ownvero/Ownvero-CRM/pull/7), branch `codex/ownvero-crm-v3-completion-20261212`. Runtime `c0de032a07d4b2e20b16d18c93f6b7f2c2331d5b` follows audited `7558dd2`. [BUILD_PROGRESS](../../BUILD_PROGRESS.md) retains outstanding work. [Evidence](../release/evidence/completion/README.md) separates native services from preview cases. The integrated migration ledger contains 62 entries. Preserve 081, 085, 089 and 095–099. No production acceptance or root licensing approval. Consult the [current register](../release/CAPABILITIES.md) before using older figures below.


The working record for the Ownvero CRM 3.0 product and UX overhaul. The 2.0 tracker ([TRACKER.md](TRACKER.md)) stays the
reference for platform contracts (§2), lane conventions and earlier decisions; everything here builds on it.

## 1. Baseline (recorded 2026-12-04)

| Item | Value |
|---|---|
| Base | `main` at `0e6318a6498879cbf0eb2730e0ab1d1a0958f207` (V2.0 integrated, CI "Verify Ownvero CRM" green) |
| Feature branch | `claude/project-thread-dp26gd` |
| Lint / typecheck | clean / clean |
| Unit | 436 / 436 pass (`npm test`, 72 s) |
| Build | `next build` succeeds |
| Preview capture | 53 routes × 3 viewports, 7,087 visible controls, 0 page errors, 0 document overflow, 10 unnamed controls ([before/controls.json](../release/evidence/ownvero-crm-3/before/controls.json)) |
| Known defects at baseline | see §5 (DEF-01…) |
| Compose acceptance | Runs in CI (`.github/workflows/verify.yml`). Local Docker Hub pulls were rate-limited (HTTP 429) in the build container, so the Compose stack is verified through CI on the pushed branch. |

Visual direction: [references/ownvero-crm-3-visual-overview.png](references/ownvero-crm-3-visual-overview.png) (owner-supplied
illustrative mockups 01–12; design direction, not pixel requirements).

## 2. Decisions

| ID | Decision | Why |
|---|---|---|
| O3-D1 | **Seven workspaces**: Home, CRM, Marketing, Sites & Forms, Automation, Reports, Settings (`src/components/nav.ts`). Every 2.0 URL is kept; Sales pages moved under CRM, Analytics is labelled Reports, rare CRM configuration (pipelines, fields, lifecycle, scoring) is filed under Settings › CRM setup at its existing URL. `locate()` resolves the longest leaf across workspaces. | Brief §A navigation; no broken bookmarks. |
| O3-D2 | Side navigation shows each workspace's primary pages; the active workspace's full page list renders as sub-navigation on the page. | Everyday work is one click; nothing becomes unreachable. |
| O3-D3 | Deep-green accent replaces the 2.0 blue default (company accent still overrides). | Visual reference 01–12. |
| O3-D4 | Migration ranges for 3.0: lead 080–081, CRM 082–085, Newsletter 086–089, Sites 090–093, Templates/kits 094–097. Additive only. | Same rules as 2.0 lanes. |
| O3-D5 | Templates never ship fictional customers, logos, statistics, testimonials or prices as if real. They use clearly marked placeholders (`data-ov-placeholder="required|optional"`) that the publish and send checks refuse while required ones remain. | Brief §E; consent and honesty. |

## 3. Workstreams and file ownership

| WS | Scope | Owns | Routes | Migrations | Test IDs |
|---|---|---|---|---|---|
| A (lead) | Design tokens, shell, navigation, sub-navigation, onboarding/setup, shared UI kit | `src/components/{nav,shell,ui,providers,workspace,overview}.tsx`, `src/app/globals.css`, `src/app/(console)/layout.tsx`, `src/app/(console)/setup/`, `src/app/page.tsx`, `src/app/login/`, `src/server/setup/`, tracker and evidence | `/setup`, `/overview` | 080–081 | O3A- |
| B | CRM & sales: My Work, leads, contacts/companies tables and 360, pipeline, tasks, inbox | `src/components/crm/**`, `src/server/crm/**`, `src/contracts/crm.ts`, `src/styles/crm.css`, `src/app/(console)/{my-work,crm,sales}/**`, `src/components/audience.tsx` (contacts only) | `/my-work`, `/crm/**`, `/sales/**` | 082–085 | O3B- |
| C | Newsletter Studio: persistent campaign drafts, editor modes, audience, review, send | `src/components/studio/**` (except gallery cards used by E), `src/server/studio/**`, `src/contracts/studio.ts`, `src/styles/studio.css`, `src/app/(console)/marketing/emails/**`, `src/app/(studio)/studio/email/**` | `/marketing/emails/**`, `/studio/email/[id]` | 086–089 | O3C- |
| D | Landing Page Studio: canvas, sections, gallery, publish wizard, forms | `src/components/sites/**`, `src/server/sites/**`, `src/contracts/sites.ts`, `src/styles/sites.css`, `src/app/(console)/sites/**`, `src/app/(studio)/studio/page/**`, `src/app/(public)/**`, `src/app/api/public/**` | `/sites/**`, `/studio/page/[id]` | 090–093 | O3D- |
| E | Templates, sections, campaign kits, validation | `src/templates/**`, `src/server/templates/**` (new), `src/components/studio/gallery.tsx`, `src/app/(console)/marketing/templates/**`, kit code in `src/server/journeys/campaign-ops.ts` | `/marketing/templates` | 094–097 | O3E- |
| F (lead) | Integration, accessibility, security, QA, evidence | `test/e2e/**`, `scripts/capture-ui.ts`, `docs/release/**` | — | — | O3F- |

Shared files a workstream needs changed (nav entries, contracts used by another lane) go through the lead as
`[shared]` commits.

## 4. Slices

| Slice | Status | Evidence |
|---|---|---|
| 0 Baseline, capture script, IA | done | §1; [before/](../release/evidence/ownvero-crm-3/before/) screenshots and controls.json; interaction inventory |
| A Foundation | done | Green tokens, grouped side navigation, workspace sub-navigation, `?` `/` `g x` and Ctrl/Cmd+K shortcuts, `/setup` with live status and skip/confirm (migration 080), `/my-work` landing (O3A-01..04) |
| B CRM | done, with gaps | `/my-work` (tasks, follow-ups, deals at risk), `/crm/leads` with qualify / disqualify / convert (migration 082, `lead.status_changed`, `lead.converted`), column chooser, Log call / meeting, deal Move-to-stage, add deal in a pipeline column, task reschedule and bulk reassign. Evidence [after/b](../release/evidence/ownvero-crm-3/after/b/). Gaps: no XLSX import, no quick-add drawer, "Add to leads" from a message not browser-verified. |
| C Newsletter | done, with gaps | Persistent newsletter drafts (migration 086) with Design → Audience → Review → Schedule, resume by id, review checks (placeholders, starter text, links, unsubscribe, address, audience, schedule), launch snapshot and idempotent retry; sender name and Reply-To; Email Studio Write tab (O3C-13). O3C-12 browser journey. Evidence [after/c](../release/evidence/ownvero-crm-3/after/c/). Gaps: no list exclusions, recurring editions, A/B subject tests or public archive; live Listmonk/SMTP not exercised. |
| D Landing pages | done, with gaps | Template gallery with filters, favourites, device preview and one-click use; Insert panel, section toolbar, saved sections (migration 090); server-side publish checks shared with the UI; safe delete. Evidence [after/d](../release/evidence/ownvero-crm-3/after/d/). Gaps: no real DNS/HTTPS; section drag not browser-tested. |
| E Templates & kits | done | 313 email templates (250 new), 252 landing pages (200 new), 152 page sections, 50 starter campaign kits (migration 094). Counts asserted in `test/unit/o3e-templates.test.ts` and `o3e-kits.test.ts`. Kits create drafts only, with rollback and idempotent retry. |
| F Integration & release evidence | done, with blockers | Merged A–E; full verification; Compose upgrade/rollback; after capture, WCAG sweep, control exerciser, interaction inventory; [live-provider matrix](../release/evidence/ownvero-crm-3/live-providers.md) (all live providers BLOCKED: no credentials). |

### Template and kit counts (exact)

| Kind | Target | Delivered | Notes |
|---|---|---|---|
| Email templates | 250 | **313** (33 hand-built, 30 factory, 250 catalogue) | 25 per industry × 10; all compile with MJML with zero errors; every marketing email has `{{unsubscribe_url}}` and the workspace address |
| Landing pages | 200 | **252** (22 curated, 30 factory, 200 catalogue) | 20 per industry × 10; one `h1`, unique ids, forms with email and consent, no overflow at 390 px |
| Page sections | 150 | **152** | 37 categories; pass the publishing sanitiser |
| Campaign kits | 50 | **50** | 5 per industry; 8 kit types |

Visual review of the generated catalogue was sampled (about 10 pages and 8 emails by eye); structural checks run on all.

## 5. Defect register

| ID | Severity | Area | Defect | Status |
|---|---|---|---|---|
| DEF-01 | Medium | Shell | 2.0 handover: mobile layout reported as chosen on load. Not reproduced on Astryx 0.7.17: resizing 1440→390→1440 switches to and from the mobile navigation without reload (Playwright, [after/a/crm-after-live-resize-390.png](../release/evidence/ownvero-crm-3/after/a/crm-after-live-resize-390.png)). | not reproduced |
| DEF-02 | Low | Accessibility | 10 visible controls without an accessible name at baseline: `/sales/revenue` textarea, `/sales/tasks`, `/sales/proposals`, `/analytics/website` buttons at tablet/mobile. | see §6 after-capture |
| DEF-03 | High | Templates | Page templates present invented companies, statistics ("£1.2bn assets under advice"), named testimonials and client logos as page content. | fixed: invented content is now a required placeholder that publishing and sending refuse (O3-D5, O3E-03..09) |
| DEF-04 | Medium | Newsletter | Create-campaign flow is a modal: closing it loses every choice; no resumable draft; subject edits mutate the shared design. | fixed: persistent drafts (O3C-01..08) |
| DEF-05 | Medium | Navigation | Eight top-level workspaces with Sales separate from CRM; rare configuration mixed into daily navigation. | fixed in slice 0 (O3-D1) |
| DEF-06 | Medium | Sites | 3.0 template preview framed an API URL that the console CSP (`frame-ancestors 'none'`) refuses, so it showed nothing. Found by IQ-19's console guard. | fixed in 72ceb03 (srcdoc preview) |

## 6. Release evidence (2026-12-04)

| Check | Result |
|---|---|
| Lint, typecheck, build | clean |
| Unit (`npm test`) | 484 / 484 pass |
| Preview browser suite | 184 passed, 1 skipped by design (run on 72ceb03); UX-10 and IQ-01 updated after the accessibility fixes and re-run green |
| CI "Verify Ownvero CRM" on PR 6 (60e8ecf) | acceptance (Compose integration, persistence, isolation, backup/restore) and performance green |
| Compose upgrade | 2.0 stack + its integration and browser suites → backup → 3.0 image on the same volumes; migrations 080–094 applied; `verify-state persisted` passed ([compose/](../release/evidence/ownvero-crm-3/compose/)). 3.0 integration on upgraded data: 9/10, the tenth fixed in 166a4c7 (placeholder fill) and green in CI. Rollback restore step **not re-run** on the final image (outstanding). |
| WCAG 2.2 AA (axe, 53 routes) | 1440: 5 Reports pages with label-in-name issues, fixed in be85d4c. 768/390: one critical `button-name` on every page, a regression from 196a26d, fixed in be85d4c. **Re-sweep on the final build outstanding.** |
| Control exerciser | 39 of 53 routes before it was stopped for time: 225 opened a dialog/menu, 51 made an API request, 6 navigated, 12 inert, 4 not clickable, 30 skipped as destructive, 0 errors ([after/exercise-partial.log](../release/evidence/ownvero-crm-3/after/exercise-partial.log)) |
| Interaction inventory | 3,166 control rows: 3,126 rendered, 33 exercised by a named browser spec, 7 unnamed (DEF-02: 5 baseline, plus `/crm/leads` and `/marketing/templates` at narrow widths) ([CSV](../release/evidence/ownvero-crm-3/interaction-inventory.csv)) |
| Live providers | all BLOCKED, no credentials ([matrix](../release/evidence/ownvero-crm-3/live-providers.md)) |
| UX timings with people | not done; no human testing in this work |

## 7. Continuation · 11 December 2026

Branch `codex/ownvero-crm-v3-continuation-20261211` starts at `d4eb8e962862cb495eedd3d59c32038217207544` on [draft PR 6](https://github.com/Ownvero/Ownvero-CRM/pull/6). The branch review covered 23 remote heads before creation. V2 main was 48 commits behind and is used only as the rollback comparator. Prior lane branches were reviewed by ancestry and patch equivalence. The six separate [PR 5](https://github.com/Ownvero/Ownvero-CRM/pull/5) licensing changes require an owner decision. No proposed product terms were adopted. The Astryx notice is retained.

Independent CRM, newsletter and sites worktrees used the existing typed contracts, worker, database, roles, consent checks and engine adapters. Shared registration, workflow, security and integration were coordinated here. Added migrations 083 (requests), 087–088 (editions and variants), 091 (scores). The brief’s A–H categories in the [capability register](../release/CAPABILITIES.md) differ from the historic O3A–F test prefixes. Retain both identifiers.

| Checkpoint | Change |
|---|---|
| [2ff5958d251f87b4676104fcae65aaab50418c51](https://github.com/Ownvero/Ownvero-CRM/commit/2ff5958d251f87b4676104fcae65aaab50418c51) | JRN-34 Keep the December calendar and January exclusion fixtures ahead of real time |
| [5f0c12261ae2626d0533a5009c175cfa5f4984fd](https://github.com/Ownvero/Ownvero-CRM/commit/5f0c12261ae2626d0533a5009c175cfa5f4984fd) | O3F-01 Prevent developer authentication on engine and production deployments, restrict local sign-in and update cross-spawn |
| [961c628b0d7adfb71126e48bd17f0ffca565f61e](https://github.com/Ownvero/Ownvero-CRM/commit/961c628b0d7adfb71126e48bd17f0ffca565f61e) | O3F Require embedded preview health and successful route loads for browser audits |
| [ac9608373a3a68a28e005b5a4eb2543d779c7eca](https://github.com/Ownvero/Ownvero-CRM/commit/ac9608373a3a68a28e005b5a4eb2543d779c7eca) | O3B-09..14 add My work drawers, bounded XLSX imports and protected dry runs |
| [2980541d12c3b2c1b02331e8f2a2ec1a861563b1](https://github.com/Ownvero/Ownvero-CRM/commit/2980541d12c3b2c1b02331e8f2a2ec1a861563b1) | O3D-10..13 enforce form consent, reconcile conditions and validate step navigation |
| [422ad4130c136a1d255cc43484e8909355693417](https://github.com/Ownvero/Ownvero-CRM/commit/422ad4130c136a1d255cc43484e8909355693417) | O3D-14..17 add scored quizzes, branching survey starters and permissioned response breakdowns |
| [a648fbb1cd3984492300065527d784960e7ba6d1](https://github.com/Ownvero/Ownvero-CRM/commit/a648fbb1cd3984492300065527d784960e7ba6d1) | O3D-18 exercise a native GrapesJS section drag through autosave and reload |
| [ba865de5fa1daf7c87fa74b482b5cc48a21577c4](https://github.com/Ownvero/Ownvero-CRM/commit/ba865de5fa1daf7c87fa74b482b5cc48a21577c4) | O3F-02 Add age-encrypted backup, verification and fresh-project recovery |
| [6f4494b0af38ba7a7131a7041098adc9ebf93d1f](https://github.com/Ownvero/Ownvero-CRM/commit/6f4494b0af38ba7a7131a7041098adc9ebf93d1f) | O3C-14..19 filter newsletter recipients, prepare recurring editions and opt into public archives |
| [678baa500881227c10edb3352040f7acb4ec0398](https://github.com/Ownvero/Ownvero-CRM/commit/678baa500881227c10edb3352040f7acb4ec0398) | O3F-03 Patch selector and glob dependencies, include notices and identify prebuilt images |
| [34d92022e9328fe605aa96b7176f754db3e98573](https://github.com/Ownvero/Ownvero-CRM/commit/34d92022e9328fe605aa96b7176f754db3e98573) | O3D-19..21 keep unedited page samples out of publish and rollback |
| [6523f0932df8e2223f49747339d059be9841a4ca](https://github.com/Ownvero/Ownvero-CRM/commit/6523f0932df8e2223f49747339d059be9841a4ca) | O3B-15..18 request honest reviews through the consent-checked CRM mailer |
| [d07396cea44ee1f66e12b1ed04f7b737b8107a5a](https://github.com/Ownvero/Ownvero-CRM/commit/d07396cea44ee1f66e12b1ed04f7b737b8107a5a) | O3C-20..22 test two newsletter variants in one Listmonk campaign and count recorded link clicks |
| [b5cd2c06497aa8463cb76a9d372f59cbeb47060c](https://github.com/Ownvero/Ownvero-CRM/commit/b5cd2c06497aa8463cb76a9d372f59cbeb47060c) | JRN: add a version-pinned stop on email reply rule in the native builder and runner |
| [e1b0d3f97b617cf9c5e6bed97149c95c91c01639](https://github.com/Ownvero/Ownvero-CRM/commit/e1b0d3f97b617cf9c5e6bed97149c95c91c01639) | route mailbox reply IDs to permission-checked workflow exits and verify privacy |
| [3c22b3caffea777d984cb97b3d062b340b291c13](https://github.com/Ownvero/Ownvero-CRM/commit/3c22b3caffea777d984cb97b3d062b340b291c13) | O3D-18 Handle native section drops in the canvas and verify survey and quiz controls by exact role |
| [d6fdf4f5124ea2b7c0c9510b7947a14a78c4572a](https://github.com/Ownvero/Ownvero-CRM/commit/d6fdf4f5124ea2b7c0c9510b7947a14a78c4572a) | O3F-04 Verify failed migration recovery and V2 restore on PostgreSQL and record dependency evidence |
| [3f2cac1c2fbaf963f9ada041280994ae61da0b82](https://github.com/Ownvero/Ownvero-CRM/commit/3f2cac1c2fbaf963f9ada041280994ae61da0b82) | O3E-16 Prevent 29 email layouts exceeding mobile width and render the entire catalogue offline |
| [75020a8a1fbb0bde10988a8254df05784ea099fb](https://github.com/Ownvero/Ownvero-CRM/commit/75020a8a1fbb0bde10988a8254df05784ea099fb) | O3F Record scoped capabilities, defects, operator recovery and 168 clean axe runs |
| [f97c55ae0a7e7a43108af1be0f981ac14b30906c](https://github.com/Ownvero/Ownvero-CRM/commit/f97c55ae0a7e7a43108af1be0f981ac14b30906c) | O3F-05..06 Verify dry-run discard, public quiz to CRM and private newsletter variants on the upgraded stack |
| [e837be91cbb87a90ab6e9d23ec0ec1afbe48ad8a](https://github.com/Ownvero/Ownvero-CRM/commit/e837be91cbb87a90ab6e9d23ec0ec1afbe48ad8a) | O3F-07 Pin the runtime index, remove package managers and share one integration session |
| [ccda337cd47569a2c3baeb94b3f4e7fecca6272d](https://github.com/Ownvero/Ownvero-CRM/commit/ccda337cd47569a2c3baeb94b3f4e7fecca6272d) | BI-05a Open exact contact lists for every lifecycle funnel step and verify keyboard access |
| [45e796bb7dd30e471c2d25f515aab73e59ec6d93](https://github.com/Ownvero/Ownvero-CRM/commit/45e796bb7dd30e471c2d25f515aab73e59ec6d93) | O3F-08 Resolve 46 interaction flags and verify legacy routes and funnel drawers across three viewports |
| [6e0a1e5fa8972fbe7fdfdc93e30126a0a1c6663a](https://github.com/Ownvero/Ownvero-CRM/commit/6e0a1e5fa8972fbe7fdfdc93e30126a0a1c6663a) | O3F-09 Record ARM64 component findings, runtime reduction and distribution blockers |
| [06040a42fa1160f6bc311ccae837b2a057e7cbec](https://github.com/Ownvero/Ownvero-CRM/commit/06040a42fa1160f6bc311ccae837b2a057e7cbec) | BI-05b Verify marketer funnel subsets and exact CSV links on the upgraded PostgreSQL stack |

The complete preview suite ran on 3c22b3c. Affected template and report checks ran again after their fixes. The clean final runtime is `ccda337cd47569a2c3baeb94b3f4e7fecca6272d`. The remaining commits through 9808a73 add only verification tooling, test results and documentation. Section 8 records the next application changes. Use [stack evidence](../release/evidence/continuation/compose/README.md), [release decisions](../release/evidence/continuation/README.md), [defects](../release/DEFECTS.md), [recovery procedure](../release/RECOVERY.md) and the [current matrix](../release/CAPABILITIES.md). Section 6 is the earlier checkpoint.

### Continuation order

1. Fetch the continuation branch, confirm ancestry from d4eb8e9 and review the commits after the tested runtime. Keep main and PRs 5 and 6 separate. Run the operator rehearsal in fresh projects. Preserve the old image and encrypted backup until acceptance.
2. Reproduce C11–12 at realistic concurrency on both native architectures. Address image findings and C13–15 before exposing untrusted authors or live client data. Rebuild and rerun affected acceptance tests after changes. Retain the disjoint project model until tenant isolation is designed and tested end to end.
3. Use the product register for unmet outcomes. Prioritise reversible imports, opportunity migration, complete newsletter scheduling and post-send publication, client administration and configuration transport. Verify any new privileged operation for the role, owner, audit history, privacy, restart and rollback paths.
4. Obtain authorised provider sandboxes, DNS, independent accessibility and customer journey acceptance, and an owner licence decision. Reassess release gates on the exact proposed image set. No release, merge or rollout has been authorised.

## 8. Workspace experience · 12 December 2026

[Application verification](../release/evidence/experience/README.md) · [Current capability register](../release/CAPABILITIES.md) · [Known defects](../release/DEFECTS.md) · [Workflow instructions](../../README.md#working-across-pages)

O3A, O3E and O3F own the common console, data summaries, workflow history, reports and verification. O3B, O3C and O3D integrated separate CRM, newsletter and site changes into `codex/ownvero-crm-v3-continuation-20261211`. All changes use the existing contract and migration ranges. No schema or package changes.

| Checkpoint | Change |
|---|---|
| [9808a73a1309d690ccb76e3b1bf8550753fbb3d3](https://github.com/Ownvero/Ownvero-CRM/commit/9808a73a1309d690ccb76e3b1bf8550753fbb3d3) | O3F-10 Record clean ARM64 upgrade, restart, encrypted rollback, isolation and scoped release decision |
| [ef89a4342cbd0fd7f4e036ba907315e5d4b80133](https://github.com/Ownvero/Ownvero-CRM/commit/ef89a4342cbd0fd7f4e036ba907315e5d4b80133) | O3A-11 Count all owned pipeline values and filter deal lists by currency |
| [bf0e6c22a13195c6d264e29c9e918bee90e0c554](https://github.com/Ownvero/Ownvero-CRM/commit/bf0e6c22a13195c6d264e29c9e918bee90e0c554) | O3D-22..24 add bookmarkable site views and keep actions visible on narrow screens |
| [c17effea5400b26d9956800d859cc819f2690293](https://github.com/Ownvero/Ownvero-CRM/commit/c17effea5400b26d9956800d859cc819f2690293) | O3B-19 to O3B-21 Keep contact searches and schedule follow-ups from phone and desktop records |
| [683b8046b9d1ca3889a25e8624cd05b4d0e57bfb](https://github.com/Ownvero/Ownvero-CRM/commit/683b8046b9d1ca3889a25e8624cd05b4d0e57bfb) | O3C-23–25 Browse branded email previews, reuse favourites and resume drafts on phones |
| [89572853a05650531fc57fcad8582f3129adac72](https://github.com/Ownvero/Ownvero-CRM/commit/89572853a05650531fc57fcad8582f3129adac72) | O3C-25 O3D-22 Check saved subjects and the visible filter result heading |
| [1d64c32093c882b0d8b101046091499ebb625259](https://github.com/Ownvero/Ownvero-CRM/commit/1d64c32093c882b0d8b101046091499ebb625259) | O3A-15 Count every readable thread and preserve scope on inbox, lead and daily task links |
| [cc2959f8eeccc10fbe92772841f067ec84f4ced1](https://github.com/Ownvero/Ownvero-CRM/commit/cc2959f8eeccc10fbe92772841f067ec84f4ced1) | O3A-12..14 O3E-19..20 Unify the Astryx console and connect daily work, workflow runs and executive reports to records |
| [25235d1f64ecb9658aca2f9a7bf188a1c123fa2b](https://github.com/Ownvero/Ownvero-CRM/commit/25235d1f64ecb9658aca2f9a7bf188a1c123fa2b) | O3F-10 Match spoken submission names, allow keyboard table scrolling and scan dark, tablet and mobile captures |
| [1a3ef2b12a3e7bd2262c9de49b2530182ac737bf](https://github.com/Ownvero/Ownvero-CRM/commit/1a3ef2b12a3e7bd2262c9de49b2530182ac737bf) | O3A-15 Verify revocation against the count before access was granted |
| [6fad3d655071f038b8c2d311ef261fce7f7da7d1](https://github.com/Ownvero/Ownvero-CRM/commit/6fad3d655071f038b8c2d311ef261fce7f7da7d1) | O3A-12 Keep both edges of the tab strip clear and check every visible tab at rest |

The final application build is `6fad3d655071f038b8c2d311ef261fce7f7da7d1`. Its 518 unit tests, 23 focused browser checks and 224 viewport scans passed. The preceding full run and focused checks cover the remaining tests. The evidence index records the precise revisions. PostgreSQL verification used 25235d1. The 11 December image and recovery evidence applies only to the earlier image set.

Resume from this branch and review changes after 6fad3d6. Keep the separate project boundary for each client. Run the acceptance order in section 7 on the next image set, starting with high-priority defects C11 and C13–15, image findings C19, and native architecture checks. Preserve the last recovery checkpoint until the replacement is proven. Live-provider approval, human review, independent tenant testing and the owner’s licence decision remain open.

## 9. Daily sales and performance · 12 December 2026

Continue on `codex/ownvero-crm-v3-continuation-20261211`. Application revision `c43c7aefe39c9e1d98bcdbd29f2bc90e36168427`. [Measurements and verification](../release/evidence/performance/README.md) · [Updated inventory](../release/CAPABILITIES.md) · [Release gates](../release/DEFECTS.md)

| Integrated checkpoint | Work |
|---|---|
| [c4c4f22351044bf228e6a37edfec7cce32515018](https://github.com/Ownvero/Ownvero-CRM/commit/c4c4f22351044bf228e6a37edfec7cce32515018) | O3A-16..18 PERF-02 Review unplanned deals, cover the whole pipeline and prefetch routes on intent |
| [34587a33fecde910664baf1e2627fac9be62a9e3](https://github.com/Ownvero/Ownvero-CRM/commit/34587a33fecde910664baf1e2627fac9be62a9e3) | O3D-25..27 paginate and rank full site libraries and load only visible page previews |
| [732bf0460affc5b1c2b3615fe51e01189a4d449a](https://github.com/Ownvero/Ownvero-CRM/commit/732bf0460affc5b1c2b3615fe51e01189a4d449a) | O3C-26–28 Batch branded previews, unload offscreen documents and match newsletter goals |
| [9643a037ce8b30fa5a9074088227141df33ea735](https://github.com/Ownvero/Ownvero-CRM/commit/9643a037ce8b30fa5a9074088227141df33ea735) | O3B-22 to O3B-24 Add permission-scoped conversation tags and unread inbox filtering |
| [abbc17de7098e9a31ea1cef8a79b6a0acb0cd02b](https://github.com/Ownvero/Ownvero-CRM/commit/abbc17de7098e9a31ea1cef8a79b6a0acb0cd02b) | PERF-03 Apply intent-based navigation to site, inbox and studio links |
| [9f3f2ab0bd8b3bb8eeff6e9b7c08eb042b3df7c8](https://github.com/Ownvero/Ownvero-CRM/commit/9f3f2ab0bd8b3bb8eeff6e9b7c08eb042b3df7c8) | O3A-19 Refresh My work once per review and check pagination, focus and mobile controls |
| [eba1526d5ded8629e550082c70207e4346707f8b](https://github.com/Ownvero/Ownvero-CRM/commit/eba1526d5ded8629e550082c70207e4346707f8b) | O3A-19 PERF-03 Clarify task review on phones and measure first useful results on alternating builds |
| [cad00aad2fcc47e54be1f96e5336b88329e35090](https://github.com/Ownvero/Ownvero-CRM/commit/cad00aad2fcc47e54be1f96e5336b88329e35090) | PERF-03 Keep navigation byte collection native to the Chromium page context |
| [b084c5c3e1843f48ee697bcb0426a622aa2df8ae](https://github.com/Ownvero/Ownvero-CRM/commit/b084c5c3e1843f48ee697bcb0426a622aa2df8ae) | O3A-20 Advance through confirmed follow-ups without rereading each page and handle competing tasks |
| [feaf577a9aa5c3200567001a394b523d50630008](https://github.com/Ownvero/Ownvero-CRM/commit/feaf577a9aa5c3200567001a394b523d50630008) | O3A-20 Check the deal heading separately from the review drawer heading |
| [110fda90b9b43d2d995f3e175632dbaf4d2bcc77](https://github.com/Ownvero/Ownvero-CRM/commit/110fda90b9b43d2d995f3e175632dbaf4d2bcc77) | O3B-25 O3B-26 Match any or all accessible conversation tags before inbox pagination |
| [6eca254ac181451250854217e61c740ba6ea7849](https://github.com/Ownvero/Ownvero-CRM/commit/6eca254ac181451250854217e61c740ba6ea7849) | O3F-12 Require confirmed archiving of preview deals at the end of three journeys |
| [367920dc61d14e988ff1b2c87f2da04c5277a6e3](https://github.com/Ownvero/Ownvero-CRM/commit/367920dc61d14e988ff1b2c87f2da04c5277a6e3) | O3B-27 Show all five inbox view names on phones and retain the selection across breakpoints |
| [3efc6ca901293647ad75a1778e96e401cd5ceb0b](https://github.com/Ownvero/Ownvero-CRM/commit/3efc6ca901293647ad75a1778e96e401cd5ceb0b) | C13 Gate newsletter archives and browser views on completed sends |
| [c43c7aefe39c9e1d98bcdbd29f2bc90e36168427](https://github.com/Ownvero/Ownvero-CRM/commit/c43c7aefe39c9e1d98bcdbd29f2bc90e36168427) | O3B-27 Verify the phone response report through the full-name picker |

The current product register has 62 verified, 31 partial, 17 missing and six externally blocked outcomes across 116 applicable rows. The 540-unit run passed. The 216-test full browser run and later focused runs include 219 distinct passes across builds. Deployment remains on hold.

Fetch the continuation, compare against the application revision above, and keep the current app and Caddy configuration paired. Before expanding the pilot, rerun the section 7 real-engine and recovery sequence on the final images in isolated projects with synthetic data. Repeat C11 under concurrent load and verify C13 at the deployed proxy. Resolve C14–19 and the AMD64 gate. Product priority is a reversible opportunity import that preserves intervening edits, followed by the unified lead and reply workflow, then reusable client configuration after independent isolation acceptance. PR 5 and PR 6 remain separate. Do not promote the preview or publish the code without owner approval.
