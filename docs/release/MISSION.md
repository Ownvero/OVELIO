# OVELIO V3.1 product outcomes · §§05–16

This register follows the brief in order. Each numbered row covers one top-level requirement. Rows 15.03a–h break down the eight partner requests within 15.03. The first source review covered a354694. Subsequent work added host project controls, provider tests and a PACTORA pre-body limit through [b7b5a5f](https://github.com/Ownvero/OVELIO/commit/b7b5a5f38831e62ca6605a97824dcce048a8ba41). Use the [engineering register](V31.md) for subsequent changes, exact run results, infrastructure gates and the release decision.

**VERIFIED** means the cited evidence supports the stated local outcome. **PARTIAL** means an implementation covers part of the request or still needs engineering verification. **MISSING** means the requested capability has no matching implementation. **EXTERNALLY BLOCKED** means a specific external dependency prevents acceptance. Rows with both engineering and external gaps retain PARTIAL.

Letter-number references such as A16 point to the [inherited capability register](CAPABILITIES.md) at the PR 7 baseline. Test names identify reproducible cases. A test file alone does not establish a passing run on the current candidate. The [defect register](DEFECTS.md) has a separate numbering scheme, especially C11–C14. Historical browser captures, local databases and fixture responses cannot establish provider acceptance, installation capacity or independent sign-off.

## 05 · CRM and sales

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 05.01 | Fields, segmentation, scoring and qualification | PARTIAL | A03, A06, A08–09 cover lead conversion and selected field, segment and trigger paths. Cross-object predicates, field-type coverage and complete scoring rules remain open. |
| 05.02 | Contacts, companies, leads, opportunities and relationships | VERIFIED | A01–05 and A17–18 cover local record creation, editing, association, qualification, conversion and deals. See [sales cases](../../test/unit/crm-sales.test.ts) and [CRM cases](../../test/unit/o3b-crm.test.ts). |
| 05.03 | Import recovery, duplicates and reconciliation | PARTIAL | A10–15 and [import procedures](IMPORTS.md) cover previews, duplicate checks, merge and conflict-aware undo. Contact undo needs a journal and a seven-day window, retains new identities and protects withdrawals. Ambiguous engine writes require review. Deal undo archives eligible unchanged rows only. |
| 05.04 | Saved views, inline and bulk edits, advanced search | PARTIAL | A07, A16 and [bulk operations](IMPORTS.md) cover saved filters, owners, lifecycle and tags. Inline edits and complex searches do not cover every record type. |
| 05.05 | Unified contact, company and deal timelines | PARTIAL | A22, CRM-12 and the [timeline service](../../src/server/crm/timeline.ts) gather selected notes, activities and communications. Complete linked call, meeting and cross-channel history across all three objects is unproved. |
| 05.06 | Pipelines, forecasting, routing, sequences and follow-ups | PARTIAL | A17–23 and [growth cases](../../test/unit/cr-growth.test.ts) cover stage order, probability forecasts, assignment, reminders, sequences and quiet hours. CRM-09 failed during baseline reproduction and [passed on the integrated branch](evidence/v31/results-af940c2.txt). A successful sequence through actual delivery still needs confirmation. |
| 05.07 | Estimates, quotations, proposals, invoices, deposits and recurrence | PARTIAL | [A25-01–02](ESTIMATES.md) exercised catalogue pricing, revisions, one draft quote, acceptance, deposit and concurrent balance billing on PostgreSQL 17.12. A24, A26–27 and [revenue cases](../../test/unit/rev-revenue.test.ts) cover local proposals and recurring invoice generation. External collection and mail are separate gates. |
| 05.08 | Record ownership, team visibility, permissions and performance | PARTIAL | A30, G02 and [record controls](../../test/unit/sec-records.test.ts) cover selected owner edits and delegated work. All list, detail, analytics, export, engine and background paths still need a consistent record policy and cross-team denial tests. |

## 06 · Email marketing and newsletters

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 06.01 | B11 sample, timed winner and automatic remainder | PARTIAL | [Holdbacks](../../src/server/studio/newsletter-holdbacks.ts) and [newsletter cases](../../test/unit/o3c-newsletters.test.ts) implement disjoint samples of 10–50%, a 1–48 hour wait after sample completion and consent rechecks. Tagged clicks include repeats and scanners. A wins ties. Truncated results and uncertain handoffs can hold delivery. Verify the entire cycle against real Listmonk. The mobile editor timed out once on af940c2. See [test history](V31.md#regression-history). |
| 06.02 | Responsive visual editing, reusable blocks and brand libraries | PARTIAL | B01–02 and [studio cases](../../test/unit/eml-studio.test.ts) cover GrapesJS/MJML editing, preview, undo and reuse. Complete responsive behaviour and consistent reuse of branded assets across clients remain unverified. |
| 06.03 | Preserve and improve 313 email templates | PARTIAL | B03, [catalogue tests](../../test/unit/o3c-catalogue.test.ts) and [browser inventory](evidence/continuation/catalogue.tsv) support preservation, compilation, search and preview. Customisation and inbox rendering quality across the full set remain open. |
| 06.04 | Recurrence, RSS, audiences, personalisation and scheduling | PARTIAL | B04–10 cover launch snapshots, list filtering, variants, scheduling and creation of the next draft for review. No complete automatic RSS-to-edition delivery path is established. |
| 06.05 | Durable sending, pacing, retries, consent and adverse events | PARTIAL | B12–14 and [delivery operations](DELIVERY.md) document reservations, suppression and signed bounce and complaint intake. Pacing applies per gateway process. A trusted adapter must validate and correlate provider events. Real relay behaviour remains unqualified. |
| 06.06 | Duplicate prevention after ambiguous responses | PARTIAL | [Gateway cases](../../test/unit/b14-delivery.test.ts) and [mailbox cases](../../test/unit/inb-mailbox-reader.test.ts) cover selected reservations and holds. An interrupted handoff may require manual provider reconciliation. Duplicate prevention across every transport, recovery and replay path is unproved. |
| 06.07 | Engagement, conversion, revenue and deliverability reporting | PARTIAL | B15 and G03–06 report clicks, campaign metrics and selected receipts. Missing links include complete paid and refunded revenue attribution, delivery coverage and independent inbox placement evidence. |
| 06.08 | Rendering in supported mail clients | EXTERNALLY BLOCKED | [Catalogue captures](evidence/continuation/catalogue.tsv) exercise browser widths. Actual supported mail-client and device combinations need authorised inboxes or a rendering service with recorded results. |

## 07 · Websites, landing pages and funnels

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 07.01 | Nested drag-and-drop, breakpoints and global styles | PARTIAL | C01–02 and [builder procedure](SITE-NAVIGATION.md) cover basic blocks in two- and three-column sections, sibling reordering and adjacent moves. Arbitrary nesting, breakpoint overrides and complete site-wide styling remain open. |
| 07.02 | Multi-page websites, navigation, headers, footers and branding | PARTIAL | [Site cases](../../test/unit/sit-growth.test.ts) cover a menu per publishing address, two levels, up to 60 pages, heading, footer, accent, default font and previous-menu recovery. Existing page elements can duplicate the shared frame. No full shared component editor is established. |
| 07.03 | Preserve 252 pages and 152 reusable sections | VERIFIED | C05, [O3E-07–10](../../test/unit/o3e-templates.test.ts) and the [catalogue inventory](evidence/continuation/catalogue.tsv) account for both collections. Editorial review remains separate under 16.05. |
| 07.04 | Funnels, splits, forms, surveys, quizzes, conditions and lead capture | VERIFIED | C07–11, [forms](../../test/unit/o3d-forms.test.ts) and [site growth](../../test/unit/sit-growth.test.ts) cover branches, variants, validation, scoring, opt-in and CRM capture. Lead capture requires an email address. |
| 07.05 | Metadata, canonical URLs, redirects, sitemaps and domains | PARTIAL | C12–13 and [address checks](SITE-NAVIGATION.md) cover host-specific canonical links, redirects, noindex and sitemap filtering. External DNS, certificate issuance, live routing and indexing remain unverified. |
| 07.06 | Assets, popups, dynamic content and reusable components | PARTIAL | C14, [Mautic cases](../../test/unit/mautic.test.ts) and [outbound controls](../../test/unit/outbound.test.ts) cover selected engine assets, focus items and destination checks. Live asset transfer and portable dynamic content still need validation. |
| 07.07 | Publish, preview, history, rollback and conversion tracking | VERIFIED | C03–04, C07–08 and [publication cases](../../test/unit/o3d-sites-publish.test.ts) exercise local preview, publication history, restoration and conversion counts. Paid attribution is assessed under 16.04. |
| 07.08 | Professional visual builder for non-technical users | PARTIAL | [Drag journey](../../test/e2e/preview/o3d-drag.spec.ts) and C01–06 cover representative interactions. Novice completion, error recovery, full responsive editing and independent usability review remain open. |

## 08 · Workflow automation

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 08.01 | Channels, conditions, booking triggers and events | PARTIAL | D01–06 and [journey cases](../../test/unit/jrn-journeys.test.ts) cover events, branches, waits and selected actions. Booking lifecycle and live actions across the requested channels lack complete coverage. |
| 08.02 | Enrolment conflicts, re-entry, cancellation and exits | PARTIAL | D07–09 and [reply exits](../../test/unit/jrn-reply-exit.test.ts) cover limits, cooldowns, goals, cancellation and authorised replies. Conflicts across concurrent workflows and exit events from other channels remain open. |
| 08.03 | Durable execution, scheduling, zones, retry and recovery | PARTIAL | JRN-04, JRN-19 and [fairness cases](../../test/unit/worker-fairness.test.ts) exercise retries, daylight-saving boundaries and dispatch. PLT-22–23 failed during baseline reproduction and [passed on the integrated branch](evidence/v31/results-af940c2.txt). The [import benchmark](PERFORMANCE.md) still shows long waits under contention. |
| 08.04 | Templates, nested workflows, experiments and upgrades | PARTIAL | D04, D11–12, [advanced journeys](../../test/unit/jrn-advanced.test.ts) and [experiments](../../test/unit/jrn-experiments.test.ts) cover loop guards, publication, rollback and variants. Active runs remain pinned. Controlled migration of in-flight runs and full experiment decisions are unproved. |
| 08.05 | Visual history, diagnostics, approvals and replay | PARTIAL | D10–11, JRN-22–23 and [campaign operations](../../test/unit/jrn-campaign-ops.test.ts) cover run logs, failed-run replay and campaign approval. Approval policy and replay safety across all workflows and external effects need verification. |
| 08.06 | Current execution-time permissions | PARTIAL | [C14-01–03](../../test/unit/sec-records.test.ts), [C14-04](../../test/unit/jrn-reply-exit.test.ts) and [C14-05](../../test/unit/b14-delivery.test.ts) check stale actors and selected delegated operations close to dispatch. Prove revocation for every action, engine, scheduled retry and resumed version. |
| 08.07 | All 50 campaign kits end to end | PARTIAL | [All 50](evidence/v31/catalogue/CATALOGUE.md) exercised draft creation, denial, failure rollback, local binding and replay over 359 steps. Five needed an active booking type. No enrolments, sends or downstream conversions. |

## 09 · Communications and reputation

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 09.01 | Unified email, SMS, WhatsApp, social and chat inbox | PARTIAL | E01–07 and [provider inbox](PROVIDER-INBOX.md) expose multiple channel views. A single reconciled identity and thread across all five channels and live delivery remain open. |
| 09.02 | E08 social messages, identity mapping and reconciliation | PARTIAL | [Provider cases](../../test/unit/chn-provider-inbox.test.ts) cover signed Facebook Messenger text, Page-scoped identity, manual CRM matching, a 24-hour reply window and echo reconciliation. One Page per installation. No attachment handling, other networks or live acceptance. |
| 09.03 | E09 telephony, numbers, history and consent | PARTIAL | [Twilio procedure](PROVIDER-INBOX.md) configures callbacks for one existing number. Inbound voicemail requires affirmative consent and lasts up to two minutes. History keeps decisions and recording IDs. Number purchase, agent routing, outbound calling and live carrier checks remain open. |
| 09.04 | E14 review monitoring, moderation and responses | PARTIAL | [Google procedure](PROVIDER-INBOX.md) covers one location, up to 1,000 reviews, 30-minute successful polls, local dismissal, owner approval and response reconciliation. No independent reviewer or live Google acceptance. |
| 09.05 | Team inboxes, notes, replies, SLAs and reporting | PARTIAL | E02–05, [mailbox team](../../test/unit/inb-mailbox-team.test.ts) and [response reports](../../test/unit/inb-response-report.test.ts) cover sharing, assignments, notes, replies and response times. Complete SLA rules, escalations and reliable exports under sustained load remain open. |
| 09.06 | Gmail, Microsoft 365 and calendar conflict handling | EXTERNALLY BLOCKED | E04, E12, [mailbox sync](../../test/unit/inb-mailbox-sync.test.ts) and [calendar sync](../../test/unit/cal-sync.test.ts) have local cases. Authorised accounts are required to verify OAuth, incremental updates, conflicts, revocation and recovery with both providers. |
| 09.07 | Public booking, availability, rotation, reminders and changes | VERIFIED | E10–11 and [appointment cases](../../test/unit/cal-appointments.test.ts) exercise local time zones, buffers, competing reservations, rotation, rescheduling, reminders and cancellation. External calendar acceptance is separate. |
| 09.08 | Reuse Conversational Automation Platform | PARTIAL | [H04-32](INTEROPERABILITY.md) checks event and signed lead request formats. Website scoping, consent provenance and live messaging reconciliation remain open. |

## 10 · Agency command centre

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 10.01 | Integrated Agency Mode | VERIFIED | The [shared shell](../../src/components/shell.tsx) routes to `/agency` within the same application, session and preferences. [G08-31](../../test/e2e/preview/o3a-modes.spec.ts) defines the switch and reload journey. |
| 10.02 | Client, staff, campaign, project and revenue dashboard | PARTIAL | [Agency](AGENCY.md) combines owned clients, assigned people, dated commitments, work and cash results. Performance data from independent client campaigns is incomplete. |
| 10.03 | Capacity for 1–500 independent client deployments | PARTIAL | [PostgreSQL 17.12 benchmark](evidence/agency/benchmark.json) at `f96c3dc` used **one database**, 500 local client records, 25 contractors, 5,000 tasks and 5,000 time entries. Five loops completed 100 operations in 7.80 s. Owner reads had p95 732.3 ms. The benchmark exercised **zero independently deployed client stacks**. Supported fleet size, network costs and sustained capacity remain unknown. |
| 10.04 | Provisioning, configuration, suspension, transfer and archival | PARTIAL | [Local project utility](../../fleet/README.md) prepares private credentials, checks for conflicts, controls a loopback Compose project and prepares an encrypted export. Eight offline cases verify boundaries. Real provisioning, remote ownership transfer and recovery under load need acceptance. |
| 10.05 | Secure switching with independent credentials | PARTIAL | [Personal HTTPS shortcuts](AGENCY.md) carry no shared credentials or grants. Each client installation controls authentication. Cross-host identity checks, switching and revocation need an independent multi-installation exercise. |
| 10.06 | Owner, administrator, employee, contractor and client roles | PARTIAL | [F02-31–33 and F03-31](../../test/unit/agency.test.ts) cover administrator ownership, denial for other administrators, employee delivery visibility, assigned contractor tasks and separate portal access. Employees and contractors also retain their underlying console roles. No universal client scope across that console. |
| 10.07 | Client-specific secrets, storage, databases, integrations and policies | PARTIAL | [Installation](INSTALL.md), [agency access](AGENCY.md) and [media bindings](AGENCY-MEDIA.md) require independent deployment secrets, storage, database and provider identity. Local agency records share the agency database. Independent provisioning and full cross-installation denial remain unverified. |
| 10.08 | Logos, colours, domains, login, emails and reports | PARTIAL | F08, B02 and [site branding](SITE-NAVIGATION.md) support selected content and site styles. Complete per-client login, domain, message and report branding remains open. |
| 10.09 | Independent client operation | PARTIAL | [Installation layout](INSTALL.md) and [optional connections](INTEROPERABILITY.md) establish the architecture. The application can be configured without an agency control server or Ownvero connection. Installation and recovery qualification is separate from this dependency check. |

## 11 · Agency lifecycle and delivery

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 11.01 | Acquisition through qualification, proposals, agreements and onboarding | PARTIAL | A03, A24, [estimates](ESTIMATES.md) and [client stages](AGENCY.md) provide separate sales and onboarding steps. No verified automatic handoff from an accepted proposal to a configured client. |
| 11.02 | Questionnaires, documents, objectives, KPIs and activation | PARTIAL | C09–11 support forms. [Client records](AGENCY.md) store objectives, health and an active stage. Configurable onboarding questionnaires, protected document collection, structured KPIs and automated service activation remain open. |
| 11.03 | Projects, tasks, milestones, deliverables and dependencies | PARTIAL | [Agency cases](../../test/unit/agency.test.ts) and [operating procedure](AGENCY.md) cover local cross-client planning with named project groups, assignments and one fixed prerequisite per work item. Independent project lifecycles and multiple dependencies remain open. |
| 11.04 | Employee allocation, capacity, workload and time | VERIFIED | [Agency planning](AGENCY.md) compares estimated remaining minutes through seven days including overdue work against configured capacity. Time entries preserve cost rates. The [benchmark](evidence/agency/benchmark.json) checks workload visibility and cost totals. |
| 11.05 | Creative briefs, calendar, assets and versioned approvals | PARTIAL | [Agency review](AGENCY.md) covers dated deliverables and versioned text, feedback and withdrawal. [Social schedules](AGENCY-MEDIA.md) add a calendar. Linked creative briefs, client-specific file libraries and versioned media approval remain open. |
| 11.06 | Secure portal for messages, reports, deliverables, invoices and approvals | PARTIAL | [Portal](ORDERS.md) and F02-33 cover single-use codes, linked invoices and text decisions tied to an eligible paid order. No full agency conversation, report library or file delivery. Copied invoice links have separate validity. |
| 11.07 | Health, satisfaction, renewal, retention and offboarding | PARTIAL | [Agency stages](AGENCY.md) record health and renewal dates. Archival requires closed work and removes staff grants. Satisfaction measurement, renewal probabilities, retention automation and remote offboarding remain open. |
| 11.08 | Client history, escalation and service commitments | PARTIAL | [Agency procedure](AGENCY.md) shows the latest 50 actions, dates and campaign commitments. No complete service-level history, breach escalation or contractual response workflow. |

## 12 · Agency marketing and finance

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 12.01 | F11 social publishing, schedule, calendar and approvals | PARTIAL | [F11-01–02](../../test/unit/agency-media.test.ts) cover per-client Facebook Page text, UTC schedules, owner approval, a 500-post calendar, single reservation and suspension. Other networks, independent approval and actual publication remain open. |
| 12.02 | F17 ad connections, budgets and performance | PARTIAL | [Meta reporting](AGENCY-MEDIA.md) supports a configured account and manual read-only sync of 30-day spend, impressions, clicks and account cap. No budget changes, integrated token issuance or live acceptance. |
| 12.03 | Campaigns, lead distribution and conversion across clients | PARTIAL | F05–06, A20 and [client commitments](AGENCY.md) cover local campaign controls, routing and dated work. No verified cross-installation lead distribution or consolidated conversion tracking. |
| 12.04 | Automated branded client reports across five channels | MISSING | G01–07 and [advertising summaries](AGENCY-MEDIA.md) are separate views. No automated branded report assembles and delivers email, web, advertising, social and SEO data per client. |
| 12.05 | Retainers, fixed fees, packages and recurring billing | PARTIAL | A26–27, F09 and [invoice linking](AGENCY.md) cover service products and issued invoices. Explicit contract-to-project retainer drawdown, package usage and automated client reconciliation remain open. |
| 12.06 | Revenue, expenses, ad spend, labour and profitability | VERIFIED | [F02-32](../../test/unit/agency.test.ts) and [financial calculations](AGENCY.md) cover cash receipts less refunds and proportional tax, recorded advertising and expenses, and time at captured rates. Ad expense entry is manual. Each currency is reported separately. |
| 12.07 | Margin, outstanding amounts, concentration and renewals | PARTIAL | A28 and [agency financials](AGENCY.md) cover open balances, cash margin and concentration within an owner's currency totals. Renewal dates do not establish forecast revenue. |
| 12.08 | Service billing separate from software licensing | VERIFIED | [Agency procedure](AGENCY.md) and [orders](ORDERS.md) link customer service invoices and fulfilment independently of platform access. No licence charge enters the agency calculations. |
| 12.09 | No mandatory software subscription, rebilling or usage meter | VERIFIED | F19 and [self-hosting](INSTALL.md) show no mandatory SaaS plan, software rebilling or licence meter in the operating path. Provider fees and [redistribution rights](COMMERCIAL-HANDOVER.md) remain separate matters. |

## 13 · Agency replication

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 13.01 | Reusable websites, funnels, forms, pipelines, workflows, templates and reports | PARTIAL | [Format 2](CLIENT-SNAPSHOTS.md) allows one item per category. It moves structural forms and pipelines, bundled template keys, a linear 2–20 step funnel and optional personal widget layout. Full custom designs, branches, workflow logic, report definitions and bindings remain local. |
| 13.02 | Industry kits and repeatable agency processes | PARTIAL | F05 and [kit tests](../../test/unit/o3e-kits.test.ts) cover 50 campaign definitions and selected installations. Complete reusable agency delivery processes across industries remain open. |
| 13.03 | Versioning, dependencies, preview and selective deployment | PARTIAL | [Snapshot cases](../../test/unit/workspace-snapshots.test.ts) cover selectable categories, validation, preview and atomic installation. A format version and a numbered receipt provide limited history. Prove dependency remapping across two independent hosts and custom assets. |
| 13.04 | Updates, conflict handling, rollback and history | PARTIAL | [Reversal procedure](CLIENT-SNAPSHOTS.md) keeps 50 recent receipts, checks hashes and refuses rollback of changed or used copies. Updates create new copies. In-place upgrades and conflict merging remain open. |
| 13.05 | Exclude secrets, personal records and confidential content | PARTIAL | [Structural export controls](CLIENT-SNAPSHOTS.md) substitute generic labels and restrict allowed fields and template keys. Review legacy exports, custom data leakage and destination behaviour independently before asserting universal exclusion. |

## 14 · Commerce, memberships and education

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 14.01 | Multi-product checkout, fulfilment, refunds and account administration | PARTIAL | [ORD-12–14](../../test/unit/rev-orders.test.ts) and [ORD-15](../../test/e2e/preview/o3f-orders.spec.ts) cover staff-created orders of 1–25 distinct products in one currency, one invoice and line fulfilment. Any refund stops all course access and further fulfilment. No public basket or independent line refunds. Live Stripe acceptance remains open. |
| 14.02 | Catalogue, prices, service subscriptions and entitlements | PARTIAL | F09, A27 and [order terms](ORDERS.md) support catalogue prices, recurring proposals and course entitlements. Multi-item orders require one-time products. Subscription collection, failure recovery and entitlement changes need end-to-end verification. |
| 14.03 | Customer portal, membership, trial, renewal and revocation | VERIFIED | [ORD-01–05 and ORD-11](../../test/unit/rev-orders.test.ts) cover the local order-based model. [Portal terms](ORDERS.md) use 24-hour single-use codes, sessions up to seven days, trials up to 30 days and renewal by a new order after expiry. No automatic charge. |
| 14.04 | Rich lessons, assessments, certificates and instructor reporting | PARTIAL | [Course procedure](ORDERS.md) covers modules, release dates, images, PDFs, short answers, multiple choice, progress, certificates and current learner reports. Assets are public, revisions require a new course, and protected rich media is incomplete. |
| 14.05 | Independent communities, discussion, moderation and notifications | PARTIAL | ORD-07 and [discussion controls](ORDERS.md) support moderated posts and replies for current course members. No independent spaces or discussion email and push alerts. |
| 14.06 | Affiliate attribution, commission reconciliation and reviewed payouts | VERIFIED | ORD-09–10 and [partner procedure](ORDERS.md) cover explicit attribution, settlement, reversal and reviewed payout references. Operators transfer funds separately and reconcile discrepancies. |

## 15 · Enterprise and Ownvero

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 15.01 | Departments, permissions, audit, SSO and governance | PARTIAL | [H02-31](../../test/unit/enterprise.test.ts) covers assignment and scoped session removal. A non-admin belongs to one department. Organisation-wide policy and record isolation remain incomplete. H03 requires an authorised OIDC tenant. |
| 15.02 | Dashboards, approval policy, delegation and retention | PARTIAL | G01, F06 and the [governance service](../../src/server/enterprise.ts) provide widget configuration, selected approvals and 1–30 day delegated session removal for same-department non-admins. Complete configurable policies and retention enforcement remain open. |
| 15.03 | Versioned APIs, webhooks and optional adapters | PARTIAL | [Upstream contracts](INTEROPERABILITY.md) and [local cases](../../test/unit/ownvero.test.ts) cover selected routes, signatures and formats. The eight product scopes below require separate acceptance. |
| 15.03a | AI Workforce OS records and authorised actions | MISSING | The inspected v0.2.0 API describes batches, actions and tasks. No approved per-object mapping, action budget or cross-system grant is implemented. |
| 15.03b | PROSPECTRA reviewed company intelligence and import | PARTIAL | F18 and [company prospects](IMPORTS.md) support a reviewed shortlist CSV of up to 250 rows, source evidence and exact-domain checks. The file path excludes people and outreach. No authenticated live REST or webhook exchange. |
| 15.03c | PACTORA agreements, references and signed receipts | PARTIAL | H04-31 validates signed completion events, owner, timestamp, duplicate bytes and file path at `/api/public/v1/pactora`. It stores references. Agreement creation, independent signer and document checks, and live replay remain open. |
| 15.03d | SIGNAL verified domain and SEO performance intake | MISSING | G06-31 concerns **outbound GBP payment conversions** with redacted landing paths and amounts in pence. There is no inbound verified domain or SEO performance feed. Later refunds need manual reconciliation. |
| 15.03e | Customer Service OS records, cases and commitments | MISSING | The inspected v0.2.0 ticket, people and commitment contracts still need customer identity, disclosure and synchronisation rules. |
| 15.03f | Conversational Automation Platform messaging, leads and consent | PARTIAL | H04-32 checks event envelopes and signed lead hook compatibility. A matching email does not prove consent. Website restrictions, messaging, live replay and consent reconciliation remain open. |
| 15.03g | Video Communication Platform client updates and presentations | MISSING | The reviewed media API and tokenised links have no authorised per-client publication and revocation path in OVELIO. |
| 15.03h | Business-Core approved operational exchanges | MISSING | The inspected v2 API scopes access by base, table and field. Tenant binding, field mapping and approved data exchange remain absent. |
| 15.04 | Inspect actual upstream contracts | VERIFIED | [Interoperability](INTEROPERABILITY.md) identifies pinned source revisions and paths for all eight products. Source inspection establishes the interface reviewed. Live compatibility requires separate evidence. |
| 15.05 | Scoped authentication, revocation, idempotency, audit and recovery | PARTIAL | H04-31–32, G06-31 and [record controls](../../test/unit/sec-records.test.ts) cover selected signature, replay, ownership and revocation paths. Prove least privilege, rotation, failure recovery and reconciliation separately for each adapter. |
| 15.06 | Independent product deployments | PARTIAL | [Optional connections](INTEROPERABILITY.md) are disabled without configuration and OVELIO has no required partner startup dependency. Independent deployment and disconnected recovery of all eight upstream products were not exercised. |

## 16 · Experience and mobile

| Ref | Requested outcome | Status | Evidence and remaining work |
|---|---|---|---|
| 16.01 | Astryx and consistent enterprise visual quality | PARTIAL | [Shared shell](../../src/components/shell.tsx), G08–11 and [historical captures](evidence/continuation/capture.tsv) show the retained design and sampled screens. Full-state design review and independent approval remain open. |
| 16.02 | Navigation, onboarding, dashboards, search and contextual actions | PARTIAL | G01, G08, A05 and [onboarding](ONBOARDING.md) cover setup, widgets, shortcuts and contextual creation. Cross-mode discoverability, role-specific onboarding and complete search journeys need validation. |
| 16.03 | Distinct Business, Agency and Enterprise dashboards and navigation | PARTIAL | [G08-31](../../test/e2e/preview/o3a-modes.spec.ts) covers `/my-work`, `/agency` and `/enterprise`, persisted selection and a phone-width check. Confirm all modes and restricted roles across the integrated browser run. Mode selection grants no additional authority. |
| 16.04 | First contact through paid conversion | PARTIAL | G04 and [attribution](../../src/server/insights/attribution.ts) assign credit to won deals from earlier touches. [SIGNAL export](INTEROPERABILITY.md) handles selected payments separately. No complete first-touch, paid invoice, partial payment and refund chain. |
| 16.05 | Visual and editorial review of 717 templates | PARTIAL | [Catalogue review](evidence/v31/catalogue/CATALOGUE.md) covers all 313 emails, 252 pages and 152 sections, with 873 review items. The [prior width sweep](evidence/continuation/catalogue.tsv) records 2,151 observations. Human design, editorial and inbox acceptance remain open. |
| 16.06 | G12 native iOS and Android clients using shared APIs | PARTIAL | [SwiftUI and Kotlin projects](../../mobile/README.md) use HTTPS local sign-in, My work, task completion and logout. Source consistency checks cannot establish compilation or runtime behaviour. No signed build, simulator, physical-device or accessibility evidence. Federated login and offline work are unsupported. |
| 16.07 | Desktop, tablet, mobile, keyboard and accessibility | PARTIAL | G09–10, [sample accessibility results](evidence/completion/accessibility.json) and [interaction inventory](evidence/continuation/interaction-inventory.csv) cover selected layouts and controls. Complete keyboard traversal, assistive technology, physical devices and independent WCAG 2.2 AA review remain open. |

## External acceptance boundaries

These are prerequisites for the affected rows, separate from engineering work and the product outcome count.

| Gate | Status | Evidence required |
|---|---|---|
| Authorised delivery, billing, identity and marketing accounts | EXTERNALLY BLOCKED | Capture live sandbox results for Stripe, SMTP, Gmail, Microsoft 365, calendars, SMS, WhatsApp, Meta messaging, publishing and ads, Twilio Voice, Google Business Profile and OIDC. Include denial, revocation, retry and ambiguous outcomes. See the [historical provider checklist](evidence/ovelio-3/live-providers.md). |
| Public addresses and callbacks | EXTERNALLY BLOCKED | Use controlled domains, DNS, certificates and reachable HTTPS callbacks to verify host isolation, routing and signed provider events. |
| Native signing, devices and independent accessibility review | EXTERNALLY BLOCKED | Supply authorised platform signing, target devices, assistive technologies and independent reviewers. Record builds, checksums, OS versions and results using the [device plan](../../mobile/README.md). |
| Partner acceptance | EXTERNALLY BLOCKED | Obtain approved tenants, scopes and synthetic exchange data for implemented interfaces. Preserve response, replay, denial, disconnect and recovery evidence. Missing adapters remain engineering work. |
