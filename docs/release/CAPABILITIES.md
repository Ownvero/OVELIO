# Ownvero CRM 3.1 capability register

14 December 2026 · [Decision and current evidence](V31.md) · [Expanded mission outcomes](MISSION.md)

The original product comparison had 36 partial, seven missing and six externally blocked outcomes. The seven now have implementations with limited acceptance. They remain PARTIAL. The separate mission register includes additional missing capabilities outside this older comparison, including four partner adapters. Historical passes below apply to the named slice only.

12 December 2026 · [Candidate evidence and limits](evidence/completion/README.md) · [Earlier 12 December UX review](evidence/experience/README.md) · [Earlier performance review](evidence/performance/README.md) · [11 December baseline](evidence/continuation/README.md)

All 127 entries were retained. Existing verification carries forward only for the stated scope. The ledger identifies local implementation separately from live acceptance. Historical ARM64 evidence does not certify the current package. The [implementation backlog](../../BUILD_PROGRESS.md) remains open.

## How to read the assessment

This inventory groups the supplied A–H brief into testable user outcomes. [Source review and boundary cases](COMPARISON.md) explain the comparison. It uses the [HighLevel feature list](https://www.gohighlevel.com/pricing) and [support catalogue](https://help.gohighlevel.com/support/solutions). It includes requested Ownvero CRM-specific checks such as local self-hosting and fixed library sizes. A pass covers the named local behaviour. It does not establish equivalent depth across every HighLevel option or subscription tier.

VERIFIED requires a concrete automated acceptance or a recorded local engine check for the stated slice. Some browser journeys use embedded PostgreSQL and sample adapters. PARTIAL identifies a narrower implementation or incomplete validation. MISSING means no end-to-end path was established. EXTERNALLY BLOCKED requires an external account, domain or hardware. NOT APPLICABLE is excluded. One capability gets one vote, with no fractional credit. Infrastructure H is tracked separately from the product comparison.

| Area | Verified | Partial | Missing | Externally blocked | N/A | Applicable |
|---|---:|---:|---:|---:|---:|---:|
| A | 21 | 8 | 0 | 1 | 0 | 30 |
| B | 9 | 6 | 0 | 1 | 0 | 16 |
| C | 9 | 4 | 0 | 1 | 0 | 14 |
| D | 9 | 3 | 0 | 0 | 0 | 12 |
| E | 6 | 5 | 0 | 3 | 0 | 14 |
| F | 6 | 12 | 0 | 0 | 2 | 18 |
| G | 7 | 5 | 0 | 0 | 0 | 12 |
| H | 3 | 5 | 0 | 1 | 0 | 9 |
| Product A–G | 67 | 43 | 0 | 6 | 2 | 116 |
| All checks | 70 | 48 | 0 | 7 | 2 | 125 |

**67 of 116 product outcomes have verification for their stated scope (57.8%).** The recovered comparison recorded 67 verified, 36 partial, seven missing and six externally blocked. This checklist does not measure vendor parity, live-provider approval or commercial readiness.

Follow the service links for the server implementation. Search the IDs in [unit tests](../../test/unit), [browser journeys](../../test/e2e/preview) or [integration tests](../../test/integration). The [test index](evidence/continuation/test-index.tsv) maps named assertions to paths and lines. Tables without an engine prefix use Ownvero CRM PostgreSQL. The [live-provider register](evidence/ownvero-crm-3/live-providers.md) still applies except where newer dated evidence records a local engine result.

## A · CRM and sales

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| A01 | Contact create, edit, reload | VERIFIED | `/crm` | [crm/people](../../src/server/crm/people.ts) | Mautic leads | O3B-12, CRM-12 |
| A02 | Companies and contact relationships | VERIFIED | `/crm/companies` | [directory](../../src/server/directory.ts) | Mautic companies and associations | O3B-12, CRM-12 |
| A03 | Lead creation, qualification and conversion | VERIFIED | `/crm/leads` | [crm/leads](../../src/server/crm/leads.ts) | lead_qualifications, deals | O3B-02–05 |
| A04 | Task and follow-up queue | VERIFIED | `/my-work?review=follow-ups` | [my-work](../../src/server/crm/my-work.ts), [follow-ups](../../src/server/crm/follow-ups.ts) | tasks, deals, activities, deal_stage_history | O3B-06–07, O3A-11, O3A-13, O3A-15–20, O3B-20–21 |
| A05 | Quick add in context | VERIFIED | `/my-work` | [crm/module](../../src/server/crm/module.ts) | Mautic, deals, tasks | O3B-12 |
| A06 | Custom field editing and import mapping | PARTIAL | `/crm/fields` | [mautic/contacts](../../src/server/mautic/contacts.ts) | Mautic custom fields | AUD-02, O3B-13. Check every field type on the stack |
| A07 | Tags and lifecycle management | VERIFIED | `/crm` | [routes/audience](../../src/server/routes/audience.ts) | Mautic tags and stages | AUD-01 and A07. Checked bulk lifecycle transitions skip changed rows, verify authority and emit one event per change. Local tests. [Operator scope](IMPORTS.md). |
| A08 | Contact segmentation | PARTIAL | `/crm/segments` | [mautic/segments](../../src/server/mautic/segments.ts) | Mautic lists | AUD-04. Cross-object filter coverage incomplete |
| A09 | Scoring and trigger actions | PARTIAL | `/crm/scoring` | [mautic/points](../../src/server/mautic/points.ts) | Mautic points and triggers | AUD-01. Full action catalogue unverified |
| A10 | CSV mapping and job execution | VERIFIED | `/crm` | [audience](../../src/server/audience.ts) | contact_imports, contact_import_issues, Mautic | O3B-09, O3B-11, console.spec.ts |
| A11 | XLSX values, duplicate and formula checks | VERIFIED | `/crm` | [audience](../../src/server/audience.ts) | contact_imports, contact_import_issues, Mautic | O3B-13. First sheet only |
| A12 | Discard uncommitted import, ownership | VERIFIED | `/crm` | [crm/imports](../../src/server/crm/imports.ts) | contact_imports, contact_import_issues | O3B-10, O3B-14, O3F-05 |
| A13 | Undo a committed import independently | PARTIAL | `/crm` | [contact-import-changes](../../src/server/contact-import-changes.ts) | contact_import_changes | A13 real Mautic and unit checks. Seven-day field restoration, subsequent edits and withdrawals preserved. Keeps new contact identities. No reversal for older batches or all external effects. [Recovery](IMPORTS.md). |
| A14 | Opportunity file import | VERIFIED | `/sales/import` | [crm/deal-imports](../../src/server/crm/deal-imports.ts) | crm_deal_imports, crm_deal_import_rows | A14-01–07. CSV/XLSX column and stage mapping, contact association, preview and guarded archival. Up to 250 new open deals, no updates. Browser and unit evidence in embedded storage. |
| A15 | Duplicate detection and merge | VERIFIED | `/crm` | [crm/duplicates](../../src/server/crm/duplicates.ts) | Mautic, deal_contacts, tasks | CR-02 |
| A16 | Saved views, inline and bulk edits | PARTIAL | `/crm` | [crm/lists](../../src/server/crm/lists.ts) | saved_views, record_owners | CR-01, IQ-01, O3B-19–20. Object coverage varies |
| A17 | Multiple pipelines and ordered stages | VERIFIED | `/sales/pipelines` | [crm/pipelines](../../src/server/crm/pipelines.ts) | pipelines, pipeline_stages | CRM-01, CRM-06 |
| A18 | Drag and close deals, line items | VERIFIED | `/sales` | [crm/deals](../../src/server/crm/deals.ts) | deals, deal_stage_history, deal_line_items | CRM-03–05, UX-10 |
| A19 | Forecast estimates | VERIFIED | `/sales/forecast` | [crm/forecast](../../src/server/crm/forecast.ts) | deals, pipeline_stages | CRM-08 |
| A20 | Assignment rules and rotation | VERIFIED | `/sales/pipelines` | [crm/routing](../../src/server/crm/routing.ts) | crm_routing_rules, crm_routing_log | CR-03 |
| A21 | Task rescheduling and reminders | VERIFIED | `/sales/tasks` | [crm/tasks](../../src/server/crm/tasks.ts) | tasks, jobs | CRM-07, O3B-07 |
| A22 | Timeline, notes, calls and meetings | PARTIAL | `/crm/contacts/[id]` | [crm/timeline](../../src/server/crm/timeline.ts) | activities, events, Mautic notes | CRM-12, INB-02. Call logs only |
| A23 | Sales sequences and quiet hours | VERIFIED | `/sales/sequences` | [crm/sequences](../../src/server/crm/sequences.ts) | crm_sequences, crm_sequence_steps | CR-05, CRM-09 |
| A24 | Proposals and typed acceptance | VERIFIED | `/sales/proposals` | [revenue/quotes](../../src/server/revenue/quotes.ts) | rev_quotes | REV-03, IQ-20 |
| A25 | Estimates and quotes | PARTIAL | `/sales/proposals` | [revenue/quotes](../../src/server/revenue/quotes.ts) | rev_quotes | A25-01–03. [Versioned estimates](ESTIMATES.md), conversion to one quote and serialised balance invoicing. Verify end-to-end delivery and collection. |
| A26 | Invoicing, deposits and manual settlement | VERIFIED | `/sales/invoices` | [revenue/invoices](../../src/server/revenue/invoices.ts) | rev_invoices, rev_payments | REV-08, IQ-20 |
| A27 | Recurring invoice generation | VERIFIED | `/sales/revenue` | [revenue/invoices](../../src/server/revenue/invoices.ts) | rev_subscriptions, rev_invoices | REV-07 |
| A28 | Statement reconciliation and ageing | VERIFIED | `/sales/revenue` | [revenue/reconciliation](../../src/server/revenue/reconciliation.ts) | rev_statement_lines, rev_payments | REV-11–14 |
| A29 | Hosted card checkout, automatic charging and refunds | EXTERNALLY BLOCKED | `/pay/[token]` | [revenue/stripe](../../src/server/revenue/stripe.ts) | rev_stripe_events, rev_refunds | REV-04–05, IQ-25. Stripe account required |
| A30 | CRM record permissions | PARTIAL | `/crm` | [crm/module](../../src/server/crm/module.ts) | record_owners, users | SEC-01–04, A13–14, F18. Rechecks on bulk operations, jobs, owner-sensitive writes and imports. Universal per-record controls remain open. C14 adds CRM write and delegation checks. Installation-wide reads still require review. |

## B · Email and newsletters

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| B01 | Visual email editing and autosave | VERIFIED | `/studio/email/[id]` | [studio/designs](../../src/server/studio/designs.ts) | designs, design_versions | EML-06, UX-11 |
| B02 | Responsive previews, undo and reusable content | PARTIAL | `/studio/email/[id]` | [studio/designs](../../src/server/studio/designs.ts) | design_versions, studio_brands | EML-06, EML-10. Rendering in email clients unverified |
| B03 | 313 compiled email templates | VERIFIED | `/marketing/templates` | [studio/compile](../../src/server/studio/compile.ts) | src/templates/email, browser favourites | O3E-03–10, O3E-16, O3C-23–24, O3C-26–27. Browser render and structural checks |
| B04 | Saved draft and independent subject | VERIFIED | `/marketing/emails/drafts/[id]` | [studio/newsletters](../../src/server/studio/newsletters.ts) | newsletter_drafts | O3C-01–03, O3C-12, O3C-24–25, O3C-28, O3F-06 |
| B05 | Schedule, sender, Reply-To and launch snapshot | VERIFIED | `/marketing/emails/drafts/[id]` | [studio/newsletters](../../src/server/studio/newsletters.ts) | newsletter_drafts, Listmonk campaigns | O3C-05, O3C-12, O3C-19 |
| B06 | Clone, archive and restore draft | VERIFIED | `/marketing/emails/drafts/[id]` | [studio/newsletters](../../src/server/studio/newsletters.ts) | newsletter_drafts | O3C-08, O3C-16 |
| B07 | Exclude lists and freeze membership | VERIFIED | `/marketing/emails` | [listmonk/index](../../src/server/listmonk/index.ts) | newsletter_drafts, Listmonk subscriber_lists | O3C-14, O3C-17–18, listmonk.md |
| B08 | Recurring editions | PARTIAL | `/marketing/emails/drafts/[id]` | [studio/newsletters](../../src/server/studio/newsletters.ts) | newsletter_drafts.previous_edition_id | O3C-15, O3F-06. Each future draft needs approval, no automatic RSS send |
| B09 | Opt-in public newsletter archive | VERIFIED | `/archive` | [public-archive](../../src/server/studio/public-archive.ts), [Caddy](../../deploy/Caddyfile) | Listmonk campaign status, send count and archive settings | O3C-17, C13, [local route checks](evidence/performance/README.md). Requires the matching proxy |
| B10 | Two deterministic subject and content variants | VERIFIED | `/marketing/emails` | [studio/newsletter-variants](../../src/server/studio/newsletter-variants.ts) | newsletter_drafts, Listmonk campaign and link clicks | O3C-20–22, O3F-06, listmonk.md |
| B11 | Sample cohort, timed winner and automatic remainder | PARTIAL | `/marketing/emails` | [holdbacks](../../src/server/studio/newsletter-holdbacks.ts) | newsletter_holdbacks, Listmonk | B11. Timed click winner, single reservation, suppression checks. Bounded lists and click results. [Local Listmonk run](evidence/v31/b11/METHOD.md) used a shortened deadline and Mailpit. An elapsed-time and provider trial remains open. |
| B12 | Consent, suppression and unsubscribe | VERIFIED | `/crm/consent` | [delivery](../../src/server/delivery.ts) | consent_events, suppressions, Listmonk | UX-14, services.test.ts |
| B13 | Bounce and complaint intake | PARTIAL | `/marketing/deliverability` | [routes/campaigns](../../src/server/routes/campaigns.ts) | Listmonk bounces, suppressions | B13-01–02 signed events, replay and adverse suppression. A trusted provider adapter and live approval remain required. [Contract](DELIVERY.md). |
| B14 | Durable jobs, retry and send idempotency | PARTIAL | `/settings` | [platform/jobs](../../src/server/platform/jobs.ts) | jobs, messages | B14-01–07. Unique SMTP reservations, held unknown outcomes, rate pacing and operator review. Provider-wide recovery and throttling verification open. [Runbook](DELIVERY.md). Owner-only reconciliation now covers uncertain Gmail and Outlook handoffs. |
| B15 | Campaign history and engagement reports | PARTIAL | `/analytics/marketing` | [insights/marketing](../../src/server/insights/marketing.ts) | events, Listmonk links and campaign metrics | B15-01–02. Signed receipts remain distinct from acceptance. Drill-down, conversion and revenue completeness remain open. |
| B16 | External SMTP delivery | EXTERNALLY BLOCKED | `/settings/connections` | [mailer](../../src/server/mailer.ts) | messages, relay configuration | EML-07. Mailpit and local sink only |

## C · Sites and forms

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| C01 | Visual section drag, save and reopen | VERIFIED | `/studio/page/[id]` | [sites/pages](../../src/server/sites/pages.ts) | landing_pages, designs | O3D-18 |
| C02 | Nested layout, breakpoints, typography and global styles | PARTIAL | `/studio/page/[id]` | [sites/pages](../../src/server/sites/pages.ts) | designs, studio_brands | [Column slots and keyboard movement](SITE-NAVIGATION.md). Arbitrary nesting, breakpoint depth and multiple browsers still open. |
| C03 | Publication history and rollback | VERIFIED | `/studio/page/[id]` | [sites/pages](../../src/server/sites/pages.ts) | page_publications | SIT-14, IQ-15, O3D-20 |
| C04 | Required sample and markup checks | VERIFIED | `/studio/page/[id]` | [sites/checks](../../src/server/sites/checks.ts) | page_publications, template metadata | SIT-02, O3D-19–21. Replacement facts still need author review |
| C05 | 252 page templates and 152 reusable sections | VERIFIED | `/sites` | [sites/templates](../../src/server/sites/templates.ts) | src/templates/pages, user preferences | O3E-03–10, O3E-16. Browser render and structural checks |
| C06 | Multi-page website administration | PARTIAL | `/sites` | [sites/pages](../../src/server/sites/pages.ts) | landing_pages, page_redirects | [Shared heading, menu, styling and footer](SITE-NAVIGATION.md) per publishing address. Two levels and up to 60 pages. No arbitrary tree. |
| C07 | Funnels, branches and conversion counts | VERIFIED | `/sites/funnels` | [sites/funnels](../../src/server/sites/funnels.ts) | funnels, funnel_steps, events | SIT-07, SIT-15, BI-05, O3D-24 |
| C08 | Page split testing | VERIFIED | `/sites` | [sites/public](../../src/server/sites/public.ts) | page_variants, events | SIT-08 |
| C09 | Form capture into CRM and workflow | VERIFIED | `/sites/forms` | [sites/public](../../src/server/sites/public.ts) | form_submissions, Mautic, events | SIT-05, UX-12–13, O3F-05, O3D-23, O3D-26–27 |
| C10 | Conditional multi-step validation and explicit opt-in | VERIFIED | `/f/[formId]` | [sites/forms](../../src/server/sites/forms.ts) | forms, form_submissions | O3D-10–13 |
| C11 | Survey results and scored quizzes | VERIFIED | `/sites/forms/[id]` | [sites/forms](../../src/server/sites/forms.ts) | forms, form_submissions.quiz_score | O3D-14–17, O3F-05. Email required, choice grading |
| C12 | Search metadata, sitemap and redirects | PARTIAL | `/sitemap.xml` | [sites/public](../../src/server/sites/public.ts) | landing_pages, page_redirects | Canonical addresses separated by host. Verify external crawl, custom DNS and certificates. |
| C13 | Custom domains and HTTPS | EXTERNALLY BLOCKED | `/sites/domains` | [sites/domains](../../src/server/sites/domains.ts) | site_domains | SIT-09. Real DNS and TLS required |
| C14 | Assets, popups and dynamic content | PARTIAL | `/sites/assets` | [mautic/content](../../src/server/mautic/content.ts) | Mautic assets and focus items | H04 negative access tests and engine integration. Newly entered remote asset URLs need exact operator approval. Successful trusted file transfers and browser compatibility need verification. |

## D · Workflows

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| D01 | Event triggers and CRM changes | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_enrolments, events | JRN-02, JRN-07 |
| D02 | Schedules and time zones | VERIFIED | `/automations` | [journeys/schedules](../../src/server/journeys/schedules.ts) | journey_schedule_runs | JRN-19 |
| D03 | Branches, conditions, filters and delays | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_flow_versions, jobs | JRN-03, JRN-15–17 |
| D04 | Reusable nested workflows and loop guards | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_enrolments | JRN-01, JRN-18 |
| D05 | Email, tasks, SMS, appointments and notifications | PARTIAL | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | messages, tasks, channel_messages, notifications | JRN-02, CHN-14, IQ-24. Booking triggers and external actions vary Check inherited Mautic destinations before re-enabling automation. Inspect [the verification steps](V31.md). |
| D06 | Signed hooks and duplicate event handling | VERIFIED | `/automations/webhooks` | [journeys/hooks](../../src/server/journeys/hooks.ts) | journey_hook_deliveries | JRN-11–12, IQ-23 |
| D07 | Enrolment limits and goals | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_goal_conversions, journey_enrolments | JRN-16, JRN-20–21 |
| D08 | Re-entry, cancellation and exits | PARTIAL | `/automations/runs` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_enrolments | D08 serialized enrolment, expiry of cooldown and current publisher authority. Reply exit and versioned goals tested. Multi-channel conflict handling remains open. A demotion or disablement retires existing workflow and sequence grants. |
| D09 | Stop on an authorised email reply | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_flow_versions, journey_event_waits | jrn-reply-exit.test.ts, o3f-reply.spec.ts |
| D10 | Failed runs, diagnostics and replay | VERIFIED | `/automations/runs` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_step_logs, jobs | JRN-04, JRN-22–23, O3E-20 |
| D11 | Publish, rollback, safe dry run | VERIFIED | `/automations/flows/[id]` | [journeys/flows](../../src/server/journeys/flows.ts) | journey_flow_versions | JRN-06, JRN-13–14 |
| D12 | Experiments and decision support | PARTIAL | `/automations` | [journeys/experiments](../../src/server/journeys/experiments.ts) | events, journey_enrolments | JRN-09–10, IQ-22. No live provider conversions |

## E · Inbox, appointments and reputation

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| E01 | Conversation triage and message history | PARTIAL | `/sales/inbox` | [crm/inbox](../../src/server/crm/inbox.ts) | crm_mailbox_messages, crm_mailbox_thread_reads | IQ-26, O3A-15. Separate views for text and chat [Provider channels](PROVIDER-INBOX.md) remain separate from shared triage. |
| E02 | Assignment, private notes, saved replies | VERIFIED | `/sales/inbox` | [crm/mailbox-team](../../src/server/crm/mailbox-team.ts) | crm_mailbox_thread_team, crm_mailbox_thread_notes | INB-14–16, IQ-26 |
| E03 | Thread filtering and conversation tags | VERIFIED | `/sales/inbox` | [inbox](../../src/server/crm/inbox.ts), [mailbox-team](../../src/server/crm/mailbox-team.ts) | crm_mailbox_messages, crm_mailbox_thread_tags | INB-06, O3B-22–27, PostgreSQL restart. Search, unread, status, assignment and any or all selected tags |
| E04 | Gmail and Microsoft 365 sync and sending | EXTERNALLY BLOCKED | `/settings/mailboxes` | [crm/mailbox-sync](../../src/server/crm/mailbox-sync.ts) | crm_mailbox_sync_state | INB-10–13. Live OAuth required |
| E05 | Mailbox sharing, response time and exports | PARTIAL | `/settings/mailboxes` | [mailbox-access](../../src/server/mailbox-access.ts) | crm_mailbox_members | INB-01–04 passed with revoked sessions. [Concurrent reads](evidence/completion/engine-reads.json) cover small synthetic mailboxes. Higher load and live-provider exports pending. |
| E06 | Live chat, routing and contact association | VERIFIED | `/sales/inbox` | [crm/chat](../../src/server/crm/chat.ts) | chat_conversations, chat_messages | CHN-01–04, v2-crm.spec.ts |
| E07 | SMS, WhatsApp, templates and opt-out | EXTERNALLY BLOCKED | `/settings/channels` | [channels/messaging](../../src/server/channels/messaging.ts) | channel_consents, channel_messages | CHN-10–14. Provider approval and live receipts needed |
| E08 | Social direct messages | PARTIAL | `/sales/inbox/providers` | [Messenger](PROVIDER-INBOX.md) | messenger_threads, messenger_messages | Signed Page callbacks, ID mapping and reserved replies. One owner, manual identity review and external approval. |
| E09 | Telephony, number provisioning and recordings | PARTIAL | `/sales/inbox/providers` | [Voice](PROVIDER-INBOX.md) | inbox_calls | Inbound Twilio consent and voicemail. Existing number required. Acquisition, outbound calls, regulatory and provider acceptance open. |
| E10 | Public booking, zones, buffers and overlapping slots | VERIFIED | `/book/[slug]` | [calendar/availability](../../src/server/calendar/availability.ts) | calendar_booking_types, calendar_appointments | CAL-01–02, CAL-05, IQ-24 |
| E11 | Team rotation, changes, cancellations and reminders | VERIFIED | `/sales/calendar` | [calendar/booking](../../src/server/calendar/booking.ts) | calendar_type_hosts, calendar_appointments, jobs | CAL-03, CAL-06 |
| E12 | External busy times, incremental sync and conflicts | EXTERNALLY BLOCKED | `/sales/calendar` | [calendar/sync](../../src/server/calendar/sync.ts) | calendar_busy_cache, calendar_conflicts | CAL-07–14. Live OAuth required |
| E13 | Consent-checked review request and history | VERIFIED | `/crm/contacts/[id]` | [crm/reviews](../../src/server/crm/reviews.ts) | crm_review_requests, settings, messages | O3B-15–18. Request only |
| E14 | Review provider ingestion, moderation and responses | PARTIAL | `/sales/inbox/providers` | [Reviews](PROVIDER-INBOX.md) | inbox_reviews | Google location, drafts and controlled responses. Requires external OAuth grant and live moderation checks. |

## F · Agency and business operations

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| F01 | Account isolation | PARTIAL | `/settings` | [config](../../src/server/config.ts) | separate Compose projects, credentials and volumes | [Two sequential Compose projects](V31.md#verified-build) passed the credential and data separation checks. Cross-host concurrent client administration and universal record controls remain open. |
| F02 | Agency dashboard and authenticated account switching | PARTIAL | `/agency` | [Agency](AGENCY.md) | agency_clients, agency_members, workspace_links | Assigned projects, owner-level performance, hours, margin and local lifecycle. 500 records in one database. HTTPS shortcuts require independent sign-in. No remote provisioning or session brokerage. |
| F03 | Team administration, invitations and roles | PARTIAL | `/settings/workspaces` | [workspace-admin](../../src/server/workspace-admin.ts) | workspace_invitations, users, sessions | F03 single-use, hashed local invitations to marketer or analyst, issuer recheck, expiry and role change session revocation. No custom delegation matrix. Assigned employees and contractors have scoped [agency access](AGENCY.md). |
| F04 | Audit and data subject operations | PARTIAL | `/settings/privacy` | [routes/settings](../../src/server/routes/settings.ts) | audit_log, contact_state, engine data | ORD-11 clears portal access and handles posts on erasure. Review retention for finance, certificates, backups and external systems. |
| F05 | 50 starter campaign kits and rollback | VERIFIED | `/marketing` | [journeys/campaign-ops](../../src/server/journeys/campaign-ops.ts) | starter_kit_runs, campaign_assets | O3E-11–15 |
| F06 | Campaign approval and budget | VERIFIED | `/marketing/campaigns/[id]` | [journeys/campaign-ops](../../src/server/journeys/campaign-ops.ts) | campaign_reviews, campaign_ledger | JRN-30–35 |
| F07 | Reusable cross-account snapshots and configuration transport | PARTIAL | `/settings/workspaces/snapshots` | [Configuration format 2](CLIENT-SNAPSHOTS.md) | workspace deployments | F07-02–04. [Two isolated databases](evidence/v31/f07/destination.json) exercised selective structural transfer, conflict checks, history and guarded rollback. Template references and sanitised forms only. Custom assets and central rollout excluded. |
| F08 | Branding and white label | PARTIAL | `/marketing/brand` | [studio/brand](../../src/server/studio/brand.ts) | studio_brands, settings | EML-10. No separately branded agency console |
| F09 | Products and price lists | VERIFIED | `/sales/products` | [revenue/catalog](../../src/server/revenue/catalog.ts) | rev_products, rev_product_prices | REV-01–02 |
| F10 | Orders and fulfilment | PARTIAL | `/sales/orders` | [revenue/orders](../../src/server/revenue/orders.ts) | rev_orders, rev_checkout_sessions | ORD-01, 04–06, 08. ORD-12–15. Multiple products per order and line fulfilment, invoicing, settlement, fulfilment and partial refunds. Stripe fixtures only. [Operator steps](ORDERS.md). |
| F11 | Social publishing and scheduling | PARTIAL | `/agency/media` | [Meta](AGENCY-MEDIA.md) | agency_posts | F11-01–02. Facebook Page text drafts and owner approval, calendar and held responses. Other networks and live acceptance open. |
| F12 | Customer portal | PARTIAL | `/portal/access` | [revenue/portal](../../src/server/revenue/portal.ts) | rev_members, rev_orders | ORD-02, 06, 11. Customer orders, invoice links, agreements, upcoming appointments and lessons. Operator identity verification and code transfer required. No general account administration. [Operator steps](ORDERS.md). Versioned client [approval requests](AGENCY.md) require a linked paid order. |
| F13 | Memberships and access entitlements | VERIFIED | `/portal/access` | [revenue/orders](../../src/server/revenue/orders.ts) | rev_members, rev_orders | ORD-02–06. Course entitlements, one trial, expiry, renewal by new order, revocation and refund. Local entitlement verification only. [Operator steps](ORDERS.md). |
| F14 | Courses, assessments and learner progress | PARTIAL | `/sales/orders` | [revenue/orders](../../src/server/revenue/orders.ts) | rev_courses, rev_progress, rev_certificates | [F14-01–02](ORDERS.md). Gated materials, choices, progress, certificates and learner counts. Course structure, rich media and instructor analytics remain limited. |
| F15 | Community feeds and moderation | PARTIAL | `/sales/orders` | [revenue/discussion](../../src/server/revenue/discussion.ts) | rev_posts | ORD-07, 11. Moderated course posts and replies with member access. No independent community spaces or full notification system. [Operator steps](ORDERS.md). |
| F16 | Affiliate attribution and commissions | VERIFIED | `/sales/orders` | [revenue/referrals](../../src/server/revenue/referrals.ts) | rev_partners, rev_referrals, rev_partner_transfers | ORD-09–10. Explicit signed-in attribution within a window, reviewed commission, manual bank record, refund recovery. No automated transfer or passive tracking. [Operator steps](ORDERS.md). |
| F17 | Advertising account management | PARTIAL | `/agency/media` | [Meta](AGENCY-MEDIA.md) | agency_ad_reports | F17-01. Read-only Meta account sync with currency and spend checks. No budget changes. External credentials required. |
| F18 | Prospecting directory | VERIFIED | `/crm/prospects` | [crm/prospects](../../src/server/crm/prospects.ts) | crm_prospects, crm_prospect_evidence | F18-01–08 local company directory, source and rights, filtering, manual enrichment, duplicate and suppression checks, CRM transfer, optional shortlist. No individual prospect data or external enrichment. [Workflow](IMPORTS.md). |
| F19 | Paid SaaS reselling, usage rebilling and vendor licence metering | NOT APPLICABLE | — | — | — | Excluded by independent self-hosting model |
| F20 | Hosted generative AI and AI agents | NOT APPLICABLE | — | — | — | Outside deterministic core scope |

## G · Reports and product experience

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| G01 | Configurable dashboard and drill-down | VERIFIED | `/overview` | [insights/home](../../src/server/insights/home.ts) | user_preferences, events, deals | UX-23, BI-01, BI-06 |
| G02 | Revenue and pipeline reports | VERIFIED | `/analytics/sales` | [insights/sales](../../src/server/insights/sales.ts) | deals, rev_payments | BI-02, REV-06, O3E-19, O3E-21 |
| G03 | Campaign performance and costs | VERIFIED | `/analytics/marketing` | [insights/marketing](../../src/server/insights/marketing.ts) | campaign_ledger, events | BI-03 |
| G04 | Attribution models and weighted credit | VERIFIED | `/analytics/attribution` | [insights/attribution](../../src/server/insights/attribution.ts) | events, deals | BI-04, UX-16 |
| G05 | Funnel progression and lifecycle contact lists | VERIFIED | `/analytics/funnels` | [insights/funnels](../../src/server/insights/funnels.ts) | events, deals, deal_contacts | BI-05, BI-05a, o3f-funnel.spec.ts, verify-funnel.ts |
| G06 | Web analytics, links and conversions | PARTIAL | `/analytics/website` | [umami/index](../../src/server/umami/index.ts) | Umami events and sessions | Umami service and browser checks plus [concurrent read timings](evidence/completion/engine-reads.json). Five links and five pixels only. [Ownvero Rank](INTEROPERABILITY.md) accepts a proposed outbound conversion format. End-to-end exchange and inbound SEO data remain open. |
| G07 | Exports and CSV formula protection | VERIFIED | `/analytics/reports` | [insights/csv](../../src/server/insights/csv.ts) | events, deals | BI-07 |
| G08 | Seven workspaces, setup and shortcuts | VERIFIED | `/setup` | [setup](../../src/server/setup.ts) | setup_steps, user_preferences | O3A-01–04, O3A-12, keyboard.spec.ts, PERF-02–03 |
| G09 | Desktop, tablet and mobile states | PARTIAL | `/my-work` | [platform/workspace](../../src/server/platform/workspace.ts) | user_preferences | Standalone manifest, icons and authenticated shortcuts. Desktop, tablet and phone [sample](evidence/completion/accessibility.json). No offline CRM cache. Device installation and all states remain unverified. |
| G10 | WCAG 2.2 AA and interaction coverage | PARTIAL | `/overview` | [platform/workspace](../../src/server/platform/workspace.ts) | rendered state | Targeted automated axe results and keyboard journeys only. Screen reader, motor, cognitive and complete WCAG review required. |
| G11 | Full catalogue visual quality and editorial review | PARTIAL | `/marketing/templates` | [studio/compile](../../src/server/studio/compile.ts) | src/templates | O3E-03–10, O3E-16. Rendered all 717 items at three widths. Full editorial review pending |
| G12 | Native mobile client | PARTIAL | iOS and Android | [Mobile sources](../../mobile/README.md) | shared console session and task API | Static contract check only. Builds, signing, device accessibility, security and session acceptance remain open. |

## H · Operations and distribution

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| H01 | Environment guards and developer-mode isolation | VERIFIED | `/login` | [dev-preview](../../src/server/dev-preview.ts) | deployment environment | O3F-01 |
| H02 | Authentication, session management and CSRF | PARTIAL | `/login` | [auth](../../src/server/auth.ts) | sessions, rate_limits | F03 and INB-03. Session revocation on role changes, invitations and origin checks tested. Identity-provider, delegated permissions and independent assessment remain open. H02-31–32 cover time-limited department delegation, grant retirement and the version fence. |
| H03 | OIDC sign-in | EXTERNALLY BLOCKED | `/api/auth/auth0/login` | [auth0](../../src/server/auth0.ts) | users, sessions | auth0.test.ts. Real identity provider needed |
| H04 | Upload safety and outbound URL boundaries | PARTIAL | `/media/[id]/[filename]` | [media](../../src/server/media.ts) | media_files | Guarded DNS and HTTPS origin approvals for workflow POSTs, separate exact Mautic file and hook lists. Audit existing URLs, engine redirects, network controls and file access. Bounded file streaming, owner deletion and the Mautic destination inventory reduce exposure. Independent network verification remains open. |
| H05 | Migration integrity, failed upgrade, restart and recovery | VERIFIED | `/api/health` | [db](../../src/server/db.ts) | schema_migrations, users, setup_steps | [44, 54 and 62 → 75](V31.md#engineering-outcomes) on PostgreSQL 17.12 including deliberate failure, retry, checksum rejection, restart and logical restore. |
| H06 | Encrypted snapshot packaging and checksums | VERIFIED | `deploy/encrypted-backup.sh` | [deploy/check-snapshot.sh](../../deploy/check-snapshot.sh) | seven payloads plus encrypted manifest | O3F-02, scripts/test-encrypted-backup.sh and [C29 full local rehearsal](evidence/v31/native/recovery.log). |
| H07 | Native ARM64 installation, upgrade and image rollback | PARTIAL | `/api/health` | [deploy/restore.sh](../../deploy/restore.sh) | Compose volumes | Historical ARM64 rehearsal only. Current ARM64 OCI assembly and scanning do not verify runtime, native upgrade or rollback. |
| H08 | Independent native AMD64 validation | PARTIAL | `/api/health` | [Dockerfile](../../Dockerfile) | Compose volumes | Standard AMD64 source build and services passed [CI](V31.md#verified-build). Local encrypted recovery used VFS overrides. The private archive passed a startup test. Independent full archive installation and old-image rollback remain open. |
| H09 | SBOM, redistribution and supply chain | PARTIAL | `Dockerfile` | [NOTICE.md](../../NOTICE.md) | package-lock.json, deploy/licenses | [New evidence](V31.md). Priority matches require disposition, supplier review, complete source obligations and owner terms. |
