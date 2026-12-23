# Ownvero CRM 3.1.0-internal.1 · 14 December 2026

**Private engineering evaluation only.** [Decision](V31.md) · [Installation](INSTALL.md) · [Migration and recovery](RECOVERY.md) · [Acceptance](ACCEPTANCE-31.md)

- Switch between Business, Agency and Enterprise. Administrators can assign department membership and grant temporary authority to end sessions. Agency teams can track costs, capacity, tasks, milestones and client approvals.
- Preserve estimate revisions, convert one quotation and invoice multiple products. Review materials, assessments, certificates and learner counts.
- Configure a Listmonk newsletter sample and timed winner, move blocks between columns, share site navigation and selectively install structural snapshots. Check held deliveries before retrying.
- Evaluate Messenger, Twilio voicemail, Google reviews, Meta Page scheduling, ad summaries, Ownvero Sign receipts and Ownvero Rank payment exports against the documented boundaries. No provider account or mobile app-store approval is included.
- Upgrade all components together. Preserve nested Mautic media first. Apply 75 migrations in order. Back up and verify the original release before any upgrade. A role change may retire provider credentials and pending approvals. Restoring requires access reconciliation and reissue.

# V3 consolidated candidate · 12 December 2026

**Hold for internal review.** [Draft PR 7](https://github.com/Ownvero/Ownvero-CRM/pull/7) carries the advanced continuation plus 8 new migrations, bringing the ledger to 62. Read the [current checks](evidence/completion/README.md) before installation.

- Review and undo eligible contact changes for seven days. Map an opportunity spreadsheet to existing contacts and stages. Archive unchanged deals by batch. Research companies with recorded source rights.
- Protect workflow re-entry and shared mailbox reads against stale authority. Existing sessions close on role change. New Mautic remote files and callbacks require explicit HTTPS approval. Configure production workflow destinations before upgrading.
- Review uncertain sends before retrying. Configure signed delivery evidence separately from suppression callbacks.
- Create local invitations, client sign-in shortcuts and portable pipeline snapshots. Record orders, issue customer access, teach scheduled lessons, moderate discussions and reconcile partner commissions.
- Updated installation, responsive layouts, browser manifest, operator runbooks, package pins and vulnerability inventories. No stable tag or commercial licence is issued.

See [rollout gates](COMMERCIAL-HANDOVER.md) and [recovery](RECOVERY.md). The following dated entries retain earlier evidence and known limitations at each checkpoint.

# Ownvero CRM 3.0.0 follow-up and performance update · 12 December 2026

For isolated evaluation. Commercial distribution and stable release remain on hold. [Verification and constraints](evidence/performance/README.md) · [Comparison](COMPARISON.md) · [Feature inventory](CAPABILITIES.md) · [Defects](DEFECTS.md)

* **My work → Review deals** opens a ranked list of owned deals without an open task. Plan a call, email, meeting or follow-up and move to the next deal after confirmation. Ctrl+Enter and ⌘Enter save from the form. The risk preview now considers the whole owned pipeline.
* **Inbox** adds permission-aware conversation tags and any/all filters. On small screens the view picker shows full names. A shared reader can filter without gaining editing rights.
* **Marketing** batches branded template previews and adds industry and goal filters to the newsletter picker. **Sites & Forms** searches the whole library, including records beyond 500.
* **Newsletter archives** require completed sends with a positive messenger handoff count. Update the app and Caddy configuration together. Keep the Listmonk service private. See the [upgrade caveat](../../README.md#known-limitations) before opening traffic.
* Back up first. Run the normal migration step including `084_crm_conversation_tags.sql`. The database test upgraded 53 applied migrations to 54. No new runtime dependency.

# Ownvero CRM 3.0.0 workspace update · 12 December 2026

All seven workspaces now share a collapsible sidebar, a page menu for long tab rows, mobile creation controls and light and dark themes. [Daily workflows](../../README.md#working-across-pages) cover saved contact searches, linked follow-ups, reusable template favourites, unpublished edits, workflow history, report filters and brand previews.

**Accuracy fixes.** My work includes all qualifying open deals in the displayed currency and all readable unread conversations. Previously the totals could stop at the limits of the detail lists. Mailbox membership and per-user read receipts apply to the unread count.

**Local evaluation only.** [Verification](evidence/experience/README.md) covers the production build, 518 unit tests, 209 distinct browser checks across runs, four views of all 56 console pages and a PostgreSQL restart. No new dependency, migration or engine version. Repeat the installation, backup and rollback rehearsal on any new release image. The [open defects](DEFECTS.md#open-and-release-relevant) still block distribution and stable release.

# Ownvero CRM 3.0.0 continuation candidate · 11 December 2026

This is a development branch. [Release evidence and outstanding gates](evidence/continuation/README.md) and the [capability matrix](CAPABILITIES.md) supersede the older counts below. Owner acceptance and distribution approval remain outstanding.

- **CRM** adds quick creation in My work, import mapping for CSV and first-sheet XLSX values, duplicate handling, owner checks on import runs, and discard before commit. A request for a review uses a workspace link, permission checks, mail consent and an auditable send attempt.
- **Newsletters** adds list exclusions, a follow-up draft every one, two or four weeks, opt-in public archives, and deterministic subject or design variants with click counts. The early-access defect recorded here is addressed by C13 in the 12 December update. A follow-up draft needs approval.
- **Sites** adds survey and quiz starters, conditional field validation, server-side scoring, permissioned results and checks for unreplaced sample content at publish and rollback. Native section dragging now persists through reload.
- **Automation** adds a versioned exit on an authorised email reply. Already dispatched work cannot be recalled.
- **Reports** lets users open the actual contacts behind all three lead-to-revenue bars, including secondary contacts and keyboard access.
- **Operations** pins the runtime to Node 22.24.0, removes runtime package managers and adds opt-in encrypted snapshots, stricter preview sign-in boundaries, authenticated audit tooling and updated dependency notices. See the [operator runbook](RECOVERY.md).

### Acceptance boundary

Engineering recommends isolated local evaluation with synthetic data only. **Commercial and stable release are NO-GO.** The clean ARM64 stack passed all 12 integration assertions and all three browser journeys. Rehearsal covered upgrade from 44 to 53 migrations, restart and recovery of V2 from a verified encrypted snapshot. The [stack report](evidence/continuation/compose/README.md) retains earlier failures and distinguishes native ARM64 from untested AMD64. The [image assessment](evidence/continuation/IMAGES.md) lists unresolved component findings. No owner-approved open-source grant, external provider sign-off or human acceptance is recorded.

## Earlier V3 checkpoint · 4 December 2026

The original V3 feature set is retained. Nine additive migrations separate the current candidate from V2.

- **Navigation**: seven workspaces (Home, CRM, Marketing, Sites & Forms, Automation, Reports, Settings) with grouped
  side navigation and a page sub-navigation; rare CRM configuration lives under Settings › CRM setup at its old URL.
  Keyboard shortcuts: Ctrl/Cmd+K or `/` to search, `?` for the shortcut list, `g` then a letter to jump.
- **First run**: `/setup` shows what is configured (company, brand, contacts, pipeline, mailbox, sending, first
  campaign) from live data, with skip and resume. Sign-in lands on **My work**.
- **CRM**: My work (today's tasks, follow-ups, deals at risk); Leads with qualify, disqualify and convert to contact and
  deal; table column chooser; Log call / Log meeting; move a deal to a stage from its menu; add a deal in a pipeline
  column; task reschedule and bulk reassign.
- **Newsletters**: a newsletter is a saved draft from the first click: Design → Audience → Review → Schedule, resumable
  from the list. Review blocks on template placeholders, starter text, placeholder links, a missing unsubscribe link or
  postal address, an empty audience or a past send time. Launch snapshots the content and is safe to retry. Sender
  name and Reply-To. The Email Studio has a **Write** tab for editing words, buttons and images as plain fields.
- **Landing pages**: template gallery with industry, use case and layout filters, favourites and desktop/tablet/phone
  preview; one-click "Use template"; Insert panel and a section toolbar (move, duplicate, save, delete); saved sections;
  the same publish checks in the builder and on the server.
- **Templates and kits**: 313 email templates, 252 landing pages, 152 page sections and 50 starter campaign kits.
  Templates contain no invented customers, figures, prices or testimonials; such content is a marked placeholder that
  publishing and sending refuse until it is replaced. A kit creates draft campaign, form, pages, emails and an
  unpublished workflow, and never sends.

# Ownvero CRM 2.0.0

Ownvero CRM 2.0 is a self-hosted CRM, sales, marketing, automation and analytics platform in eight workspaces, deployed as one
Docker Compose project per customer with persistent PostgreSQL. No licence server and no vendor-run infrastructure.
Guides: [installation](INSTALL.md), [operations and costs](OPERATIONS.md), [onboarding and demos](ONBOARDING.md),
[feature matrix](FEATURES.md), [performance](PERFORMANCE.md), [third-party notices](../../NOTICE.md).

## What's new since the 2.0 wave one release

- **Customer lifecycle and revenue**: products, price lists and tax, deal line items, proposals with a simple
  electronic signature, deposits, invoices, Stripe Checkout and signed webhooks, refunds, subscriptions and renewals,
  onboarding tasks; Stripe and bank-statement reconciliation with auto and manual matching, aged receivables, daily
  overdue reminders.
- **Calendar**: personal and team booking pages with time zones, buffers and round-robin; Google and Microsoft
  availability, private busy copies and incremental change tracking that raises conflicts instead of moving bookings.
- **Communications**: Gmail and Outlook shared mailboxes with explicit sharing, routing, assignment, notes, saved
  replies and first-response reporting; native website live chat; Twilio SMS and WhatsApp Business with channel
  consent, signed webhooks and delivery status.
- **Automation**: event waits, goals, nested AND/OR conditions, sub-workflows, scheduled enrolment, daily quotas,
  replay of failed runs, version rollback, signed inbound webhooks, Send SMS / Send WhatsApp steps, 11 recipes,
  outcome-based A/B splits (never opens).
- **Campaigns**: draft → in review → approved → scheduled → active → paused → completed/failed with approvals, a
  scheduled launch job, budget and expenditure ledger with ROI, campaign calendar and reusable kits.
- **Content**: 33 hand-built email templates in 11 categories and 22 hand-built landing pages in 8 categories (plus 30
  generated variants each), template SEO metadata and booking buttons.
- **Security**: an automated permission matrix over every console endpoint (signed out, analyst, marketer, admin,
  cross-origin), per-sender rate limits on every public write route, and fixes it found (registered PUT endpoints were
  unreachable; the preview applied the analyst role to engine endpoints; the Stripe webhook and chat writes had no
  per-sender limit).
- **Operations**: `/api/health` reports the exact commit for Compose builds (checked in CI), a representative-volume
  benchmark in CI, and a tag-gated release job.

## Verification

- Unit: 436 tests on embedded PostgreSQL (PGlite), all passing. Lint and type checking clean.
- Browser (developer preview, production build, Chromium 1440 × 900 and 390 × 844): 177 passed, 1 skipped by design.
- CI on every push: unit, dependency audit (no high or critical findings), the browser suite, the Compose stack with
  the three engines (integration and console suites), restart persistence, a second isolated installation, backup and
  restore into a fresh project, the performance benchmark, and the commit reported by `/api/health`.
- Performance (50,000 deals, 2,000,000 events): every measured read under 1 s on CI's PostgreSQL 17.9; no regression
  against the pre-2.0 baseline in an interleaved A/B ([details](PERFORMANCE.md)).

## Needs the customer's own provider accounts

These are implemented and tested against the providers' documented formats with fixtures, but no live account was
available to the release pipeline: Stripe (Checkout, webhook, refunds, balance-transaction import), Google and Microsoft
OAuth (mailboxes, calendar availability, busy copies, change tracking — existing Google calendar connections must be
reconnected to grant the read-only free/busy event scope), Twilio SMS and the Meta WhatsApp Cloud API, Auth0 sign-in, and
the customer's SMTP relay (Compose CI delivers through Mailpit).

## Upgrading from 2.0 wave one

Back up first ([INSTALL §6](INSTALL.md#6-upgrades-and-rollback)). Migrations 014–019, 042–048 and 071–077 are additive.
Campaigns that were `planned` become drafts, and launching now requires an approval. Set `OWNVERO_CRM_COMMIT` when building
so `/api/health` reports the release commit.
