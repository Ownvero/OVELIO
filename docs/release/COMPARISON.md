# Product comparison and source register · 12 December 2026

A small service team can use one self-hosted installation to review neglected deals, assign the next task and trace an enquiry to an invoice. Test that path with the team’s own definition of a timely reply and an approved payment provider before moving live work. Teams that need shared administration across clients, recurring course subscriptions or automated campaign winner selection have additional requirements below.

The comparisons use public product and support pages plus Ownvero CRM source through `627ad7c`. The [earlier register](https://github.com/Ownvero/Ownvero-CRM/blob/7558dd24451420f912c633f87d704b5f0a451d4e/docs/release/COMPARISON.md) retains the original source dates and migration gaps. [HighLevel’s catalogue][catalogue] and [support index][support] distinguish plan features, account controls and optional products. Availability depends on the plan and provider. No paid competitor account was exercised. The [capability register](CAPABILITIES.md) records acceptance by ID. The [stack record](evidence/continuation/README.md) and [performance study](evidence/performance/README.md) cover specific local builds. Those timings cannot establish a performance or revenue advantage over another product.

## Where the differences affect a customer

| Decision | Published workflow | Ownvero CRM behaviour and remaining gap |
|---|---|---|
| Where should a rep start today? | [HubSpot’s current workspace][hubspot] combines records, suggested tasks, meetings and analytics. [Pipedrive’s inactivity timer][pipedrive] can reset on linked email actions. | [Follow-ups](../../src/components/crm/follow-ups.tsx) distinguishes risk, a past close date and the absence of an open task. A deal with an overdue task still has a task. Lead and conversation queues remain separate. Compare the reasons shown for each deal before matching totals. |
| Can a team handle every reply? | [HighLevel Conversations][conversations] combines tags with AND/OR filters and thread actions. [Keap][keap] connects lead capture and follow-up with appointments and invoicing. | E01–07 support [mailbox triage](../../src/server/crm/inbox.ts) with access checks, filters and assignment. Chat and mobile messaging have separate views. Live mailbox and messaging approval remains a gate. |
| Can I migrate an active pipeline? | [HighLevel’s CSV importer][opportunities] creates and updates contact-linked opportunities, including stage, status, value and custom fields. | A13 [reverses confirmed contact field changes](../../src/server/contact-import-changes.ts) within the [seven-day review period](IMPORTS.md) when current values and later imports allow it. New contacts are retained. [Consent handling](../../src/server/audience.ts) checks the latest event before withdrawing an import grant. A14 [creates deals](../../src/server/crm/deal-imports.ts) from CSV or XLSX in batches of up to 250. Each batch uses one pipeline, open stages and existing contacts resolved by email. Reversal archives unchanged, unlinked deals still owned by the importer. Bulk updates and closed historical opportunities remain outside this path. |
| How much outreach can I automate? | [ActiveCampaign][active] describes behaviour triggers, waits, branches and goals across several channels. [HighLevel settings][workflow] cover re-entry, reply exits, timing and senders. | D01–09 [enrolment](../../src/server/journeys/engine.ts) checks the published version and publisher, serialises entry and supports a cooldown after a run ends. An authorised email reply can stop a run. Other channels still need provider and message-attribution checks. |
| Can I send a winning newsletter to the remaining audience? | [HighLevel][experiments] uses unique opens or clicks. [Mailchimp][mailchimp] offers subject, sender, content or send-time tests and a manual winner option. | B10 [assigns two variants](../../src/server/studio/newsletter-variants.ts) within one Listmonk campaign. Tagged clicks may include scanners and repeat visits. B11 still needs a held-back audience, a reliable recipient-level outcome and a separate, consent-checked delivery. |
| Will a new post trigger the next issue? | [HighLevel RSS][rss] fills content blocks from a feed on a schedule. | B08 [creates a successor draft](../../src/server/studio/newsletters.ts) from a launched edition. Feed ingestion, duplicate-post checks and unattended publication remain gaps. |
| Can I change one header across a site? | [ClickFunnels features][clickfunnels] span pages and funnels. Its [site editor][site] describes reusable sections that update across pages. | C01–08 support [page editing and publication history](../../src/server/sites/pages.ts), funnels and page experiments. A reusable starting section does not establish site-wide update and rollback. Verify nested layouts and shared changes across published pages. |
| Can I route applicants by their answers? | [HighLevel form logic][forms] includes visibility, redirects, feedback and disqualification. | C09–11 [validate visible answers](../../src/server/sites/forms.ts) and support branching and scores. Email is required. Verify each exit path, including a hidden required answer and a disqualified submission, before replacing an existing form. |
| Can an agency repeat client setup? | [HighLevel snapshots][snapshots] transfer selected configuration, including [opportunity views and tags][tags]. | F01–03 and F07 [workspace administration](../../src/server/workspace-admin.ts) links independent origins, issues one-time invitations and previews pipeline configuration. A matching pipeline is unchanged. A name collision with different settings blocks import. Sign-in stays local to each installation. Saved views, tags and a shared agency session are outside the transfer. Review free-text labels for customer data. Full backups contain private records. |
| Can I sell access and keep members engaged? | [Kajabi courses][kajabi] combine content, payments and community. [Memberships][memberships] describe recurring revenue, subscriber growth and churn. | F10 and F12–15 connect [one-time orders](../../src/server/revenue/orders.ts), fixed-term access, trials, lesson release days, [progress](../../src/server/revenue/portal.ts) and [moderation](../../src/server/revenue/discussion.ts). Validate expiry, refunds and late receipts against a live provider. [Renewal requires a new order](ORDERS.md). Automatic recurring membership billing and churn reporting remain gaps. |
| Can I source leads and pay referral partners? | HighLevel lists [prospecting][catalogue] and Keap describes [referral automation][keap]. | F18 [company research](../../src/server/crm/prospects.ts) requires documented rights, suppression checks and reviewed transfer. Company information grants no marketing permission. F16 [referral attribution](../../src/server/revenue/referrals.ts) records opt-in credit and commission adjustments. Settlement still requires an external payment process. |

## Pilot acceptance criteria

Use synthetic records first and keep provider trials separate. The following are proposed checks. Record failures and elapsed times alongside the installation revision, device, participant count and provider mode.

| Exercise | Required observation |
|---|---|
| Review ten owned deals without tasks, plus a control deal with an overdue task | Record time to first task and all ten. Require ten distinct correct links, no duplicates and no change to the control. Compare median completion time over the same cases in the team’s existing process. |
| Submit an enquiry, hand off its thread, revoke access and pay the invoice | Record elapsed time from inbound receipt to assignment. Require zero reads by the revoked user, one recorded payment after receipt replay and one matching invoice balance. |
| Rehearse migration and rollback | Replay the same commit, edit one field, add a task to one deal and withdraw consent. Require zero duplicate creates, no restored consent, preserved edits and task links, and a reconciliation of every row including skips. Treat lost engine responses as unresolved until reconciled. |
| Apply the same pipeline twice to another installation | Require one pipeline, new local IDs, identical stages and zero credentials, customer records or consent events in the payload. Reject conflicting settings. Verify that an invitation cannot be reused. |
| Refund a referred course order and replay the receipt | Require one refund, one corresponding commission adjustment, no access after full reversal and no customer data in public referral links. Check the member session again after erasure. |
| Review accessibility at 390 px and desktop width | Complete enquiry, import review and cancellation by keyboard and screen reader. Record focus order, announced errors and any inaccessible action against [WCAG 2.2](https://www.w3.org/TR/WCAG22/). Follow [W3C evaluation guidance](https://www.w3.org/WAI/test-evaluate/tools/selecting/) and retain manual findings alongside automated checks. |

## Source inspections

The [Compose definition](../../compose.yaml) separates Ownvero CRM’s PostgreSQL database from Mautic’s MariaDB and the two PostgreSQL databases for Listmonk and Umami. The app and worker use engine HTTP endpoints. The SMTP policy service handles [delivery handoffs and receipts](DELIVERY.md). Keep the engines independently deployable and test recovery across those boundaries.

| Deployed image | Source at the checked revision | Licence and integration consequence |
|---|---|---|
| `mautic/mautic:7.2.2-apache` | [Contact duplicate detection][mautic-src], [company creation][company-src] and [company search][search-src] | [GPL-3.0-or-later][mautic-law]. A create may resolve to an existing company. Catch-all search includes name, email and searchable custom fields. Verify domain collisions and configured unique fields against the actual installation. A local rollback cannot reverse an unconfirmed remote write. |
| `listmonk/listmonk:v6.2.0` | [Campaign recipient query][listmonk-src] | [AGPL-3.0-only][listmonk-law]. Distinct subscriber IDs across selected lists form a union, with blocklist and opt-in checks. Compute exclusions before dispatch and test overlapping lists, including a suppression after scheduling. See the [SMTP and archive probe](evidence/continuation/listmonk.md). |
| `umamisoftware/umami:3.5.0` | [PostgreSQL funnel query][umami-src] | [MIT][umami-law]. Each later step joins the same session within a window from the preceding step. Counts use distinct sessions. Keep CRM people, orders and settled revenue separate from this visit measure. |

The additional repositories supplied design comparisons only. No upstream source was incorporated in this review. The [Cal.com repository](https://github.com/calcom/cal.com) redirected to Cal.diy. The licence below covers the inspected revision.

| Source at the checked revision | Rights boundary | Review implication |
|---|---|---|
| [Twenty duplicate lookup][twenty-src] | [AGPLv3 by default, separate MIT packages and commercial files][twenty-law] | Check field visibility before using duplicate matches or projecting results. Test inaccessible duplicates without disclosing their values. |
| [Chatwoot assignment][chatwoot-src] | [MIT Expat outside enterprise and third-party exceptions][chatwoot-law] | Recheck assignment under a lock. Race two eligible assignees and require one owner. |
| [GrapesJS undo manager][grapesjs-src] | [BSD-3-Clause core][grapesjs-law] | Let active text editing handle undo before the editor history. Exercise keyboard shortcuts in and outside text fields. |
| [MJML compilation][mjml-src] | [MIT][mjml-law] | Soft validation can still produce HTML. Check the compiler diagnostics, inclusion policy, rendered width and links independently. |
| [Cal.diy slot display][cal.diy-src] | [MIT][cal.diy-law] | The slot end depends on duration. Repeat collision checks at booking time with buffers, time-zone changes and concurrent submissions. |
| [Typebot conditional routing][typebot.io-src] | [FSL-1.1-Apache-2.0][typebot.io-law], restricted source | Review branch ordering only. Test two true conditions, a missing destination and the fallback independently. |

The [installed package inventory](../../package-lock.json) pins GrapesJS 0.23.9 and grapesjs-mjml 1.0.8 under BSD-3-Clause and MJML 5.4.1 under MIT. The inspected upstream revisions serve as references. Preserve shipped licences, notices and any required corresponding source for the actual distribution, including modifications and build inputs. See [third-party notices](../../NOTICE.md). Root licensing, image checks and independent legal and security review remain release gates.

## Provenance and SHA-256

The [older HubSpot article][legacy] identifies the workspace that became the default on 27 April 2026. The comparison follows its link to the current version. Keap’s `/features/crm` returned HTTP 404, so the comparison uses its public home page. MJML publishes `LICENSE.md`. The GrapesJS root licence points to `packages/core/LICENSE`. The checksums below use the resolved licence texts.

Public-page hashes identify the exact response bodies reviewed on 12 December 2026. Dynamic HTML can change on the next request. Upstream links pin full Git revisions. To reproduce a file hash, use the whole unmodified file, including its line endings, with `git show <revision>:<path> | sha256sum` in the relevant clone. For the three engine trees, [fetch the release tags](../../scripts/fetch-refs.sh) and verify each checkout’s HEAD against the linked commit. These are file hashes. Container digests and release archive checksums require separate verification.

<details>
<summary>Official product and support pages</summary>

| Document | SHA-256 |
|---|---|
| [HighLevel product catalogue][catalogue] | `346631fd53b1d838485f37f1980641bab87fcc343cfee90ad487fd0d33e96372` |
| [HighLevel support index][support] | `1379ed90e0c4c3773c2b71a62619df366c2f28e57add0b21bc8df085c84f3f53` |
| [HighLevel conversations][conversations] | `30048a844510dd042011ba85b730c7d2caef8bee7ec96c25483ec279f4a94ae3` |
| [HighLevel opportunity imports][opportunities] | `f69ef41abd5df5da14ce6dd26f32a2872abc287efa8d4029824948dd1c516cf6` |
| [HighLevel workflow settings][workflow] | `f187a934ee2f2f90fb4ccaf554ef73c05982554b0dde60d8c24a8bae184e30f1` |
| [HighLevel A/B campaigns][experiments] | `83c9d83d2cdb4b12a9bf5bada59cff793b61070cc9521e020c2f821da7165226` |
| [HighLevel RSS][rss] | `9c99006ee7a9fd06f4c602c9704d58252f1ae32cc759e119cda8d593387a0989` |
| [HighLevel form logic][forms] | `ed712222a3c2574555a22a43fe81904480decad8d123722d8fae15fd77b347ed` |
| [HighLevel snapshots][snapshots] | `0921261dea46b90945770721b03be5e571539defc6102da989f27c666df43600` |
| [HighLevel snapshot views and tags][tags] | `8c3b6e8fd3be334f5afeb819bbc5920e67076897bb6fdce06a365c2c19e3fc77` |
| [HubSpot legacy workspace][legacy] | `13b16d668bc34536f026d8c9dd7bb5b8f4e3cd76810928f47592c77ac763e9aa` |
| [Pipedrive deal inactivity][pipedrive] | `a22414d76642cf6250dc9d7727fea133fe9f273d837bf4ca4f5daa9b6bbf8a7c` |
| [ActiveCampaign automation][active] | `68d493a98f639d5d3e514e798acc21107c6ba9b14065d88739ec237fbb68c065` |
| [Mailchimp A/B tests][mailchimp] | `c68fd8f44598ea0c13253879be2c7847f3faf5d8a03f7688c9c92fe3f412d45e` |
| [ClickFunnels features][clickfunnels] | `4da9c76fd314b5a7482b485548f65e68c2a9f463ceaa530af2fd94b15e31f667` |
| [Kajabi courses][kajabi] | `a5e3c4ec7257e31ae16c72d8c0c636d1575b1be04bd35110fc5d8ffe3d316d66` |
| [HubSpot current workspace][hubspot] | `0dad7c0a735d9f2d2319cbd91e72c1c98ca20b6ec77b23f7434bd74d48d70104` |
| [Keap small business CRM][keap] | `a9bb7ffa8f8abcdd56d75fcc800cc79fcd1397144cae92c4e4e49ba6238903fe` |
| [Kajabi memberships][memberships] | `7852774f59e6c45780ea9495479493d2f38038bb03f02c9bdb544b218a2784ae` |
| [ClickFunnels sites][site] | `ed075f02a88e115ced4809e27b220620da615a4db5ce6624feb1cf96eae21c01` |

</details>

<details>
<summary>Implementation files and licences</summary>

| Document | SHA-256 |
|---|---|
| [Mautic LeadModel][mautic-src] | `511e9ad16450f22f7b0b6c5e40e66e42c6786e0006817065fef5028c4c5fcb00` |
| [Mautic licence][mautic-law] | `7f2d9f57ab32b85d31936b9fb6cdfd3fedbfa5cc099558a5bbd0feb65d76b5af` |
| [Mautic CompanyApiController][company-src] | `f230b3cba18f6bf5c23b6f2ff475ce322322cbbe6f665646192ad382d5a90d8b` |
| [Mautic CompanyRepository][search-src] | `80e065278845a9b11fb5c64e8358b277f67ff771a77f3d6bd954a6304acb476a` |
| [Listmonk campaigns][listmonk-src] | `97ed4ccb18662226bd21e27ca9c702ed07c060a538c622cdd7acfdefa30b9b5a` |
| [Listmonk licence][listmonk-law] | `76a97c878c9c7a8321bb395c2b44d3fe2f8d81314d219b20138ed0e2dddd5182` |
| [Umami getFunnel][umami-src] | `790365b45427ffe5753effa59ad3969df7b722c073475c66f614877c174f1df1` |
| [Umami licence][umami-law] | `d59f69c3a56253a150adfc42b41acd49e9024410ad087c58a23d506623258dfe` |
| [Twenty source][twenty-src] | `3a101f9ea3b9b66d32355c38af4965df91c3928bbcd3f540917c05500fbd3691` |
| [Twenty licence][twenty-law] | `caece25ff05e7058a8fd98c34313757ed48d5e9304e0aeb7875d4b11de77bc01` |
| [Chatwoot source][chatwoot-src] | `ec07eb904a3cebe605e8ce05ec550563aeb9201e39b47ba73c800bc7c79619bf` |
| [Chatwoot licence][chatwoot-law] | `602d38a808315f221a5e72e2e90e40cb9300f09aa4b317a6a8f1a0c7a3d2175d` |
| [GrapesJS source][grapesjs-src] | `2746cba5f1f3ef674b65df116d8d01787986f6126350013d8b27be248bfb580e` |
| [GrapesJS licence][grapesjs-law] | `1a7603ac82661e3ec4f0ad015e37f68ab62c85c725f07659b81760edb459ff8d` |
| [MJML source][mjml-src] | `e6176efbdd091e5d753c9f004a16bc8303645378eec7d50f35eb499c1c26ec0b` |
| [MJML licence][mjml-law] | `0c4f37a6b1d7fdc8e2abb11cf49ba9dfe8128a4242861930d810f01f00ca4c49` |
| [Cal.diy source][cal.diy-src] | `08f8ed3ace0d81b44a575bbd746e109570d182364f528bb117fb5f1ef95c9628` |
| [Cal.diy licence][cal.diy-law] | `95f3d2c4bf316ccec41144d528fb9902de0bf91c635cc404bd94c7f7ebac321c` |
| [Typebot source][typebot.io-src] | `dc8b45b376c59951b95f0c62b873aa62dc8afb526285516ff35e8e453c224746` |
| [Typebot licence][typebot.io-law] | `29f1802604e2b84e0d67ab2e7efd977fdb602d3791f8275d6bce11dca1665f53` |

</details>

[catalogue]: https://www.gohighlevel.com/pricing
[support]: https://help.gohighlevel.com/support/solutions
[conversations]: https://help.gohighlevel.com/support/solutions/articles/155000006610
[opportunities]: https://help.gohighlevel.com/support/solutions/articles/155000002517-importing-opportunities-using-a-csv-file
[workflow]: https://help.gohighlevel.com/support/solutions/articles/48001239875-workflow-settings-overview
[experiments]: https://help.gohighlevel.com/support/solutions/articles/48001230348-how-to-set-up-a-b-testing-for-your-email-campaigns
[rss]: https://help.gohighlevel.com/support/solutions/articles/48001215372-how-to-send-rss-email-campaign-s
[forms]: https://help.gohighlevel.com/support/solutions/articles/155000001314-conditional-logic-in-forms
[snapshots]: https://help.gohighlevel.com/support/solutions/articles/48000982511-snapshots-overview
[tags]: https://help.gohighlevel.com/support/solutions/articles/155000008825-how-to-add-opportunity-smart-lists-and-smart-tags-to-snapshots
[legacy]: https://knowledge.hubspot.com/prospecting/review-sales-activity-in-the-sales-workspace
[pipedrive]: https://support.pipedrive.com/en/article/the-rotting-feature
[active]: https://www.activecampaign.com/marketing-automation
[mailchimp]: https://mailchimp.com/help/create-ab-tests/
[clickfunnels]: https://www.clickfunnels.com/features
[kajabi]: https://kajabi.com/features/online-courses
[hubspot]: https://knowledge.hubspot.com/sales-workspace/manage-sales-activities-in-the-updated-sales-workspace
[keap]: https://keap.com/
[memberships]: https://www.kajabi.com/product/memberships
[site]: https://www.clickfunnels.com/apps/site
[mautic-src]: https://github.com/mautic/mautic/blob/f28a0120d715a441b7a6e4a688076bd7e725c862/app/bundles/LeadBundle/Model/LeadModel.php#L875-L890
[mautic-law]: https://github.com/mautic/mautic/blob/f28a0120d715a441b7a6e4a688076bd7e725c862/LICENSE.txt
[company-src]: https://github.com/mautic/mautic/blob/f28a0120d715a441b7a6e4a688076bd7e725c862/app/bundles/LeadBundle/Controller/Api/CompanyApiController.php#L63-L70
[search-src]: https://github.com/mautic/mautic/blob/f28a0120d715a441b7a6e4a688076bd7e725c862/app/bundles/LeadBundle/Entity/CompanyRepository.php#L153-L171
[listmonk-src]: https://github.com/knadh/listmonk/blob/ef0a75872463f10a4848af6c547d1c057405453a/queries/campaigns.sql#L336-L360
[listmonk-law]: https://github.com/knadh/listmonk/blob/ef0a75872463f10a4848af6c547d1c057405453a/LICENSE
[umami-src]: https://github.com/umami-software/umami/blob/d3c62a805beda8643cb468924dda38617fb4c286/src/queries/sql/funnels/getFunnel.ts#L130-L158
[umami-law]: https://github.com/umami-software/umami/blob/d3c62a805beda8643cb468924dda38617fb4c286/LICENSE
[twenty-src]: https://github.com/twentyhq/twenty/blob/00e21fb892d3ef7196114067bff77fcf4d26df43/packages/twenty-server/src/engine/api/common/common-query-runners/common-find-duplicates-query-runner.service.ts#L44-L86
[twenty-law]: https://github.com/twentyhq/twenty/blob/00e21fb892d3ef7196114067bff77fcf4d26df43/LICENSE
[chatwoot-src]: https://github.com/chatwoot/chatwoot/blob/f2f360b04947dfc5005644cadec5d7f674633f52/app/services/auto_assignment/agent_assignment_service.rb#L11-L58
[chatwoot-law]: https://github.com/chatwoot/chatwoot/blob/f2f360b04947dfc5005644cadec5d7f674633f52/LICENSE
[grapesjs-src]: https://github.com/GrapesJS/grapesjs/blob/b2c8cadfd87d22e06a51f62493dc7e68a0707db6/packages/core/src/undo_manager/index.ts#L243-L268
[grapesjs-law]: https://github.com/GrapesJS/grapesjs/blob/b2c8cadfd87d22e06a51f62493dc7e68a0707db6/packages/core/LICENSE
[mjml-src]: https://github.com/mjmlio/mjml/blob/b1483fabafd3414f4d2f2bae7e4cca14a251396e/packages/mjml-core/src/index.js#L560-L649
[mjml-law]: https://github.com/mjmlio/mjml/blob/b1483fabafd3414f4d2f2bae7e4cca14a251396e/LICENSE.md
[cal.diy-src]: https://github.com/calcom/cal.diy/blob/ae027bb70e694e2d2c44569f398d6cbcee0389b1/packages/features/bookings/Booker/hooks/useAvailableTimeSlots.ts#L31-L49
[cal.diy-law]: https://github.com/calcom/cal.diy/blob/ae027bb70e694e2d2c44569f398d6cbcee0389b1/LICENSE
[typebot.io-src]: https://github.com/baptisteArno/typebot.io/blob/545b2dfbd43087a4cf98228150a84a9ef21d2766/packages/bot-engine/src/blocks/logic/condition/executeConditionBlock.ts#L7-L21
[typebot.io-law]: https://github.com/baptisteArno/typebot.io/blob/545b2dfbd43087a4cf98228150a84a9ef21d2766/LICENSE
