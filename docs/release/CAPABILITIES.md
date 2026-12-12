# OVELIO 3.0 capability register

11 December 2026 · [Runtime ccda337](https://github.com/Ownvero/OVELIO/tree/ccda337cd47569a2c3baeb94b3f4e7fecca6272d) · [Execution evidence](evidence/continuation/README.md)

**12 December addendum.** [Workspace verification](evidence/experience/README.md) extends the evidence for the existing rows. The denominator and ratings are unchanged. The latest checks cover daily workflows, navigation and four viewport and theme combinations. Cross-client isolation, every interaction state and independent accessibility acceptance remain open.

**12 December follow-up.** [Performance and follow-up evidence](evidence/performance/README.md) extends A04, B03–04, C06, C09 and G08. E03 changes from PARTIAL to VERIFIED for mailbox conversation tags and filters. E01 remains partial because the other channels still use separate views.

## How to read the assessment

This inventory groups the supplied A–H brief into testable user outcomes. [Source review and boundary cases](COMPARISON.md) explain the comparison. It uses the [HighLevel feature list](https://www.gohighlevel.com/pricing) and [support catalogue](https://help.gohighlevel.com/support/solutions). It includes requested OVELIO-specific checks such as local self-hosting and fixed library sizes. A pass covers the named local behaviour. It does not establish equivalent depth across every HighLevel option or subscription tier.

VERIFIED requires a concrete automated acceptance or a recorded local engine check for the stated slice. Some browser journeys use embedded PostgreSQL and sample adapters. PARTIAL identifies a narrower implementation or incomplete validation. MISSING means no end-to-end path was established. BLOCKED requires an external account, domain or hardware. NOT APPLICABLE is excluded. One capability gets one vote, with no fractional credit. Infrastructure H is tracked separately from the product comparison.

| Area | Verified | Partial | Missing | Blocked | N/A | Applicable |
|---|---:|---:|---:|---:|---:|---:|
| A | 19 | 8 | 2 | 1 | 0 | 30 |
| B | 9 | 5 | 1 | 1 | 0 | 16 |
| C | 9 | 4 | 0 | 1 | 0 | 14 |
| D | 9 | 3 | 0 | 0 | 0 | 12 |
| E | 6 | 2 | 3 | 3 | 0 | 14 |
| F | 3 | 5 | 10 | 0 | 2 | 18 |
| G | 7 | 4 | 1 | 0 | 0 | 12 |
| H | 4 | 3 | 0 | 2 | 0 | 9 |
| Product A–G | 62 | 31 | 17 | 6 | 2 | 116 |
| All checks | 66 | 34 | 17 | 8 | 2 | 125 |

**Strict local coverage of the scoped product checklist is 62/116 (53.4%).** An exact vendor-wide parity percentage is unestablished. Gaps include multi-client administration, social channels, fulfilment and a substantial part of the learning and membership suite.

Follow the service links for the server implementation. Search the IDs in [unit tests](../../test/unit), [browser journeys](../../test/e2e/preview) or [integration tests](../../test/integration). The [test index](evidence/continuation/test-index.tsv) maps named assertions to paths and lines. Tables without an engine prefix use OVELIO PostgreSQL. The [live-provider register](evidence/ovelio-3/live-providers.md) still applies except where newer dated evidence records a local engine result.

## A · CRM and sales

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| A01 | Contact create, edit, reload | VERIFIED | `/crm` | [crm/people](../../src/server/crm/people.ts) | Mautic leads | O3B-12, CRM-12 |
| A02 | Companies and contact relationships | VERIFIED | `/crm/companies` | [directory](../../src/server/directory.ts) | Mautic companies and associations | O3B-12, CRM-12 |
| A03 | Lead creation, qualification and conversion | VERIFIED | `/crm/leads` | [crm/leads](../../src/server/crm/leads.ts) | lead_qualifications, deals | O3B-02–05 |
| A04 | Task and follow-up queue | VERIFIED | `/my-work?review=follow-ups` | [my-work](../../src/server/crm/my-work.ts), [follow-ups](../../src/server/crm/follow-ups.ts) | tasks, deals, activities, deal_stage_history | O3B-06–07, O3A-11, O3A-13, O3A-15–20, O3B-20–21 |
| A05 | Quick add in context | VERIFIED | `/my-work` | [crm/module](../../src/server/crm/module.ts) | Mautic, deals, tasks | O3B-12 |
| A06 | Custom field editing and import mapping | PARTIAL | `/crm/fields` | [mautic/contacts](../../src/server/mautic/contacts.ts) | Mautic custom fields | AUD-02, O3B-13. Check every field type on the stack |
| A07 | Tags and lifecycle management | PARTIAL | `/crm/lifecycle` | [routes/audience](../../src/server/routes/audience.ts) | Mautic lead tags and stages | AUD-01, services.test.ts. Bulk lifecycle changes pending |
| A08 | Contact segmentation | PARTIAL | `/crm/segments` | [mautic/segments](../../src/server/mautic/segments.ts) | Mautic lists | AUD-04. Cross-object filter coverage incomplete |
| A09 | Scoring and trigger actions | PARTIAL | `/crm/scoring` | [mautic/points](../../src/server/mautic/points.ts) | Mautic points and triggers | AUD-01. Full action catalogue unverified |
| A10 | CSV mapping and job execution | VERIFIED | `/crm` | [audience](../../src/server/audience.ts) | contact_imports, contact_import_issues, Mautic | O3B-09, O3B-11, console.spec.ts |
| A11 | XLSX values, duplicate and formula checks | VERIFIED | `/crm` | [audience](../../src/server/audience.ts) | contact_imports, contact_import_issues, Mautic | O3B-13. First sheet only |
| A12 | Discard uncommitted import, ownership | VERIFIED | `/crm` | [crm/imports](../../src/server/crm/imports.ts) | contact_imports, contact_import_issues | O3B-10, O3B-14, O3F-05 |
| A13 | Undo a committed import independently | MISSING | — | — | — | Need field-level preimages, intervening edit checks and consent reconciliation |
| A14 | Opportunity file import | MISSING | — | — | — | Need mapped stage, contact association, validation and rollback |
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
| A25 | Estimates and quotes | PARTIAL | `/sales/proposals` | [revenue/quotes](../../src/server/revenue/quotes.ts) | rev_quotes | REV-03. No independent estimate lifecycle established |
| A26 | Invoicing, deposits and manual settlement | VERIFIED | `/sales/invoices` | [revenue/invoices](../../src/server/revenue/invoices.ts) | rev_invoices, rev_payments | REV-08, IQ-20 |
| A27 | Recurring invoice generation | VERIFIED | `/sales/revenue` | [revenue/invoices](../../src/server/revenue/invoices.ts) | rev_subscriptions, rev_invoices | REV-07 |
| A28 | Statement reconciliation and ageing | VERIFIED | `/sales/revenue` | [revenue/reconciliation](../../src/server/revenue/reconciliation.ts) | rev_statement_lines, rev_payments | REV-11–14 |
| A29 | Hosted card checkout, automatic charging and refunds | BLOCKED | `/pay/[token]` | [revenue/stripe](../../src/server/revenue/stripe.ts) | rev_stripe_events, rev_refunds | REV-04–05, IQ-25. Stripe account required |
| A30 | CRM record permissions | PARTIAL | `/crm` | [crm/module](../../src/server/crm/module.ts) | record_owners, users | SEC-01, O3B-14. No universal per-record ACL |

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
| B11 | Sample cohort, timed winner and automatic remainder | MISSING | — | — | — | Need audience holdback and winner-selection tests |
| B12 | Consent, suppression and unsubscribe | VERIFIED | `/crm/consent` | [delivery](../../src/server/delivery.ts) | consent_events, suppressions, Listmonk | UX-14, services.test.ts |
| B13 | Bounce and complaint intake | PARTIAL | `/marketing/deliverability` | [routes/campaigns](../../src/server/routes/campaigns.ts) | Listmonk bounces, suppressions | DEL-03, EML-12. Provider callbacks pending |
| B14 | Durable jobs, retry and send idempotency | PARTIAL | `/settings` | [platform/jobs](../../src/server/platform/jobs.ts) | jobs, messages | PLT-20–24, O3C-05–06. SMTP acknowledgement loss remains ambiguous |
| B15 | Campaign history and engagement reports | PARTIAL | `/analytics/marketing` | [insights/marketing](../../src/server/insights/marketing.ts) | events, Listmonk links and campaign metrics | BI-03, O3C-21. No inferred deliveries |
| B16 | External SMTP delivery | BLOCKED | `/settings/connections` | [mailer](../../src/server/mailer.ts) | messages, relay configuration | EML-07. Mailpit and local sink only |

## C · Sites and forms

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| C01 | Visual section drag, save and reopen | VERIFIED | `/studio/page/[id]` | [sites/pages](../../src/server/sites/pages.ts) | landing_pages, designs | O3D-18 |
| C02 | Nested layout, breakpoints, typography and global styles | PARTIAL | `/studio/page/[id]` | [sites/pages](../../src/server/sites/pages.ts) | designs, studio_brands | UX-12, SIT-03. Cross-browser and nested reorder gaps |
| C03 | Publication history and rollback | VERIFIED | `/studio/page/[id]` | [sites/pages](../../src/server/sites/pages.ts) | page_publications | SIT-14, IQ-15, O3D-20 |
| C04 | Required sample and markup checks | VERIFIED | `/studio/page/[id]` | [sites/checks](../../src/server/sites/checks.ts) | page_publications, template metadata | SIT-02, O3D-19–21. Replacement facts still need author review |
| C05 | 252 page templates and 152 reusable sections | VERIFIED | `/sites` | [sites/templates](../../src/server/sites/templates.ts) | src/templates/pages, user preferences | O3E-03–10, O3E-16. Browser render and structural checks |
| C06 | Multi-page website administration | PARTIAL | `/sites` | [sites/pages](../../src/server/sites/pages.ts) | landing_pages, page_redirects | SIT-04, [library](../../src/server/sites/library.ts) O3D-25–27. Linked pages, no full shared site tree |
| C07 | Funnels, branches and conversion counts | VERIFIED | `/sites/funnels` | [sites/funnels](../../src/server/sites/funnels.ts) | funnels, funnel_steps, events | SIT-07, SIT-15, BI-05, O3D-24 |
| C08 | Page split testing | VERIFIED | `/sites` | [sites/public](../../src/server/sites/public.ts) | page_variants, events | SIT-08 |
| C09 | Form capture into CRM and workflow | VERIFIED | `/sites/forms` | [sites/public](../../src/server/sites/public.ts) | form_submissions, Mautic, events | SIT-05, UX-12–13, O3F-05, O3D-23, O3D-26–27 |
| C10 | Conditional multi-step validation and explicit opt-in | VERIFIED | `/f/[formId]` | [sites/forms](../../src/server/sites/forms.ts) | forms, form_submissions | O3D-10–13 |
| C11 | Survey results and scored quizzes | VERIFIED | `/sites/forms/[id]` | [sites/forms](../../src/server/sites/forms.ts) | forms, form_submissions.quiz_score | O3D-14–17, O3F-05. Email required, choice grading |
| C12 | Search metadata, sitemap and redirects | PARTIAL | `/sitemap.xml` | [sites/public](../../src/server/sites/public.ts) | landing_pages, page_redirects | SIT-04, SIT-09. Verify external crawl |
| C13 | Custom domains and HTTPS | BLOCKED | `/sites/domains` | [sites/domains](../../src/server/sites/domains.ts) | site_domains | SIT-09. Real DNS and TLS required |
| C14 | Assets, popups and dynamic content | PARTIAL | `/sites/assets` | [mautic/content](../../src/server/mautic/content.ts) | Mautic assets and focus items | services.test.ts. Public behaviour incomplete |

## D · Workflows

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| D01 | Event triggers and CRM changes | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_enrolments, events | JRN-02, JRN-07 |
| D02 | Schedules and time zones | VERIFIED | `/automations` | [journeys/schedules](../../src/server/journeys/schedules.ts) | journey_schedule_runs | JRN-19 |
| D03 | Branches, conditions, filters and delays | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_flow_versions, jobs | JRN-03, JRN-15–17 |
| D04 | Reusable nested workflows and loop guards | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_enrolments | JRN-01, JRN-18 |
| D05 | Email, tasks, SMS, appointments and notifications | PARTIAL | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | messages, tasks, channel_messages, notifications | JRN-02, CHN-14, IQ-24. Booking triggers and external actions vary |
| D06 | Signed hooks and duplicate event handling | VERIFIED | `/automations/webhooks` | [journeys/hooks](../../src/server/journeys/hooks.ts) | journey_hook_deliveries | JRN-11–12, IQ-23 |
| D07 | Enrolment limits and goals | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_goal_conversions, journey_enrolments | JRN-16, JRN-20–21 |
| D08 | Re-entry, cancellation and exits | PARTIAL | `/automations/runs` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_enrolments | JRN-05, JRN-15. Once or every time only |
| D09 | Stop on an authorised email reply | VERIFIED | `/automations/flows/[id]` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_flow_versions, journey_event_waits | jrn-reply-exit.test.ts, o3f-reply.spec.ts |
| D10 | Failed runs, diagnostics and replay | VERIFIED | `/automations/runs` | [journeys/engine](../../src/server/journeys/engine.ts) | journey_step_logs, jobs | JRN-04, JRN-22–23, O3E-20 |
| D11 | Publish, rollback, safe dry run | VERIFIED | `/automations/flows/[id]` | [journeys/flows](../../src/server/journeys/flows.ts) | journey_flow_versions | JRN-06, JRN-13–14 |
| D12 | Experiments and decision support | PARTIAL | `/automations` | [journeys/experiments](../../src/server/journeys/experiments.ts) | events, journey_enrolments | JRN-09–10, IQ-22. No live provider conversions |

## E · Inbox, appointments and reputation

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| E01 | Conversation triage and message history | PARTIAL | `/sales/inbox` | [crm/inbox](../../src/server/crm/inbox.ts) | crm_mailbox_messages, crm_mailbox_thread_reads | IQ-26, O3A-15. Separate views for text and chat |
| E02 | Assignment, private notes, saved replies | VERIFIED | `/sales/inbox` | [crm/mailbox-team](../../src/server/crm/mailbox-team.ts) | crm_mailbox_thread_team, crm_mailbox_thread_notes | INB-14–16, IQ-26 |
| E03 | Thread filtering and conversation tags | VERIFIED | `/sales/inbox` | [inbox](../../src/server/crm/inbox.ts), [mailbox-team](../../src/server/crm/mailbox-team.ts) | crm_mailbox_messages, crm_mailbox_thread_tags | INB-06, O3B-22–27, PostgreSQL restart. Search, unread, status, assignment and any or all selected tags |
| E04 | Gmail and Microsoft 365 sync and sending | BLOCKED | `/settings/mailboxes` | [crm/mailbox-sync](../../src/server/crm/mailbox-sync.ts) | crm_mailbox_sync_state | INB-10–13. Live OAuth required |
| E05 | Mailbox sharing, response time and exports | PARTIAL | `/settings/mailboxes` | [mailbox-access](../../src/server/mailbox-access.ts) | crm_mailbox_members | INB-01–04, INB-19–21. Confirm concurrent export |
| E06 | Live chat, routing and contact association | VERIFIED | `/sales/inbox` | [crm/chat](../../src/server/crm/chat.ts) | chat_conversations, chat_messages | CHN-01–04, v2-crm.spec.ts |
| E07 | SMS, WhatsApp, templates and opt-out | BLOCKED | `/settings/channels` | [channels/messaging](../../src/server/channels/messaging.ts) | channel_consents, channel_messages | CHN-10–14. Provider approval and live receipts needed |
| E08 | Social direct messages | MISSING | — | — | — | Need provider, permissions, thread reconciliation and inbound test |
| E09 | Telephony, number provisioning and recordings | MISSING | — | — | — | Need approved carrier and consent checks |
| E10 | Public booking, zones, buffers and overlapping slots | VERIFIED | `/book/[slug]` | [calendar/availability](../../src/server/calendar/availability.ts) | calendar_booking_types, calendar_appointments | CAL-01–02, CAL-05, IQ-24 |
| E11 | Team rotation, changes, cancellations and reminders | VERIFIED | `/sales/calendar` | [calendar/booking](../../src/server/calendar/booking.ts) | calendar_type_hosts, calendar_appointments, jobs | CAL-03, CAL-06 |
| E12 | External busy times, incremental sync and conflicts | BLOCKED | `/sales/calendar` | [calendar/sync](../../src/server/calendar/sync.ts) | calendar_busy_cache, calendar_conflicts | CAL-07–14. Live OAuth required |
| E13 | Consent-checked review request and history | VERIFIED | `/crm/contacts/[id]` | [crm/reviews](../../src/server/crm/reviews.ts) | crm_review_requests, settings, messages | O3B-15–18. Request only |
| E14 | Review provider ingestion, moderation and responses | MISSING | — | — | — | Need authorised account, review sync and reply audit |

## F · Agency and business operations

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| F01 | Account isolation | PARTIAL | `/settings` | [config](../../src/server/config.ts) | separate Compose projects, credentials and volumes | verify-state.ts isolated passed with distinct installations. No pooled tenant model |
| F02 | Agency dashboard and authenticated account switching | MISSING | — | — | — | Need per-client sessions, switching and cross-tenant denial tests |
| F03 | Team administration, invitations and roles | PARTIAL | `/settings/team` | [routes/settings](../../src/server/routes/settings.ts) | users, sessions | SEC-01, inbox-privacy.test.ts. Account creation does not prove an invitation lifecycle |
| F04 | Audit and data subject operations | PARTIAL | `/settings/privacy` | [routes/settings](../../src/server/routes/settings.ts) | audit_log, contact_state, engine data | sec-permissions.test.ts. Form retention and restoration need review |
| F05 | 50 starter campaign kits and rollback | VERIFIED | `/marketing` | [journeys/campaign-ops](../../src/server/journeys/campaign-ops.ts) | starter_kit_runs, campaign_assets | O3E-11–15 |
| F06 | Campaign approval and budget | VERIFIED | `/marketing/campaigns/[id]` | [journeys/campaign-ops](../../src/server/journeys/campaign-ops.ts) | campaign_reviews, campaign_ledger | JRN-30–35 |
| F07 | Reusable cross-account snapshots and configuration transport | MISSING | — | — | — | Need selective redaction, remapping, provenance and dry-run import |
| F08 | Branding and white label | PARTIAL | `/marketing/brand` | [studio/brand](../../src/server/studio/brand.ts) | studio_brands, settings | EML-10. No separately branded agency console |
| F09 | Products and price lists | VERIFIED | `/sales/products` | [revenue/catalog](../../src/server/revenue/catalog.ts) | rev_products, rev_product_prices | REV-01–02 |
| F10 | Orders and fulfilment | PARTIAL | `/sales/invoices` | [revenue/invoices](../../src/server/revenue/invoices.ts) | deal_line_items, rev_invoices | REV-08. No independent order ledger or fulfilment engine |
| F11 | Social publishing and scheduling | MISSING | — | — | — | Need OAuth, moderation, scheduling and provider receipts |
| F12 | Customer portal | MISSING | — | — | — | Private proposal and payment links are insufficient |
| F13 | Memberships and access entitlements | MISSING | — | — | — | Need grant, revoke and renewal tests |
| F14 | Courses, assessments and learner progress | MISSING | — | — | — | Form quiz scores are not enrolment records |
| F15 | Community feeds and moderation | MISSING | — | — | — | Need membership boundaries and moderator audit |
| F16 | Affiliate attribution and commissions | MISSING | — | — | — | Need referral, earnings, refund and payout reconciliation |
| F17 | Advertising account management | MISSING | — | — | — | Need approved provider, budgets and performance reads |
| F18 | Prospecting directory | MISSING | — | — | — | Need documented data rights and consent rules |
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
| G06 | Web analytics, links and conversions | PARTIAL | `/analytics/website` | [umami/index](../../src/server/umami/index.ts) | Umami events and sessions | console.spec.ts, services.test.ts. Consent and bot policy need site-specific review |
| G07 | Exports and CSV formula protection | VERIFIED | `/analytics/reports` | [insights/csv](../../src/server/insights/csv.ts) | events, deals | BI-07 |
| G08 | Seven workspaces, setup and shortcuts | VERIFIED | `/setup` | [setup](../../src/server/setup.ts) | setup_steps, user_preferences | O3A-01–04, O3A-12, keyboard.spec.ts, PERF-02–03 |
| G09 | Desktop, tablet and mobile states | PARTIAL | `/my-work` | [platform/workspace](../../src/server/platform/workspace.ts) | user_preferences | UX-01, O3A-12–14, O3D-22, [224 captures](evidence/experience/captures.tsv). Other states remain unverified |
| G10 | WCAG 2.2 AA and interaction coverage | PARTIAL | `/overview` | [platform/workspace](../../src/server/platform/workspace.ts) | rendered state | axe-sweep.ts, exercise-controls.ts, control-recheck.mjs. Earlier 168 axe checks and [224 new console checks](evidence/experience/axe.json) clean. Manual assistive technology and UAT pending |
| G11 | Full catalogue visual quality and editorial review | PARTIAL | `/marketing/templates` | [studio/compile](../../src/server/studio/compile.ts) | src/templates | O3E-03–10, O3E-16. Rendered all 717 items at three widths. Full editorial review pending |
| G12 | Native mobile client | MISSING | — | — | — | Responsive web only |

## H · Operations and distribution

| ID | Capability | Status | Route or entry | Service | Persistence | Acceptance and boundary |
|---|---|---|---|---|---|---|
| H01 | Environment guards and developer-mode isolation | VERIFIED | `/login` | [dev-preview](../../src/server/dev-preview.ts) | deployment environment | O3F-01 |
| H02 | Authentication, session management and CSRF | PARTIAL | `/login` | [auth](../../src/server/auth.ts) | sessions, rate_limits | sec-permissions.test.ts. Independent assessment pending |
| H03 | OIDC sign-in | BLOCKED | `/api/auth/auth0/login` | [auth0](../../src/server/auth0.ts) | users, sessions | auth0.test.ts. Real identity provider needed |
| H04 | Upload safety and outbound URL boundaries | PARTIAL | `/media/[id]/[filename]` | [media](../../src/server/media.ts) | media_files | MED-01–04, IQ-18, EML-12. No comprehensive independent assessment |
| H05 | Migration integrity, failed upgrade, restart and recovery | VERIFIED | `/api/health` | [db](../../src/server/db.ts) | schema_migrations, users, setup_steps | O3F-04, scripts/test-pg-recovery.sh, verify-state.ts |
| H06 | Encrypted snapshot packaging and checksums | VERIFIED | `deploy/encrypted-backup.sh` | [deploy/check-snapshot.sh](../../deploy/check-snapshot.sh) | seven payloads plus encrypted manifest | O3F-02, scripts/test-encrypted-backup.sh |
| H07 | Native ARM64 installation, upgrade and image rollback | VERIFIED | `/api/health` | [deploy/restore.sh](../../deploy/restore.sh) | Compose volumes | verify-state.ts and encrypted-backup.sh. See [stack checks](evidence/continuation/compose/README.md) |
| H08 | Independent native AMD64 validation | BLOCKED | `/api/health` | [Dockerfile](../../Dockerfile) | Compose volumes | No second native host available |
| H09 | SBOM, redistribution and supply chain | PARTIAL | `Dockerfile` | [NOTICE.md](../../NOTICE.md) | package-lock.json, deploy/licenses | npm audit, [CycloneDX and image scan](evidence/continuation/IMAGES.md). Rights approval pending |
