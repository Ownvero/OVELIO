# Comparison notes · 11 December 2026

The [capability register](CAPABILITIES.md) maps the owner’s inventory to named OVELIO behaviours. [HighLevel’s current product list](https://www.gohighlevel.com/pricing) and [support catalogue](https://help.gohighlevel.com/support/solutions) establish the comparison categories. Documentation identifies product scope. Only the [execution record](evidence/continuation/README.md) supports local acceptance claims. Plan availability, provider approvals and feature depth vary. There was no side-by-side test on a paid HighLevel tenant.

## Where the differences affect a customer

| Task | Published reference | OVELIO boundary |
|---|---|---|
| Move a live pipeline | [HighLevel opportunity import](https://help.gohighlevel.com/support/solutions/articles/155000002517-importing-opportunities-using-a-csv-file) | A10–14 cover contact files and staging. Pipeline mapping, undo after commit and contact-linked opportunity import still prevent a full migration. |
| Test a newsletter | [HighLevel email tests](https://help.gohighlevel.com/support/solutions/articles/48001230348-how-to-set-up-a-b-testing-for-your-email-campaigns) and [Mailchimp A/B campaigns](https://mailchimp.com/help/create-ab-tests/) | B10–11 assign both variants across the eligible audience in a single send. A timed sample, outcome selection and second delivery to the remainder are missing. |
| Schedule repeating content | [HighLevel RSS campaigns](https://help.gohighlevel.com/support/solutions/articles/48001215372-how-to-send-rss-email-campaign-s) | B08 creates the next draft from a launched issue. No external feed ingestion or unattended publishing. |
| Collect conditional answers | [HighLevel form logic](https://help.gohighlevel.com/support/solutions/articles/155000001314-conditional-logic-in-forms) | C10–11 cover visible-field validation, branching and scores. The OVELIO form is email-centred. The tests do not cover every action in the competing builder. |
| Stop following up after a reply | [HighLevel workflow settings](https://help.gohighlevel.com/support/solutions/articles/48001239875-workflow-settings-overview) | D08–09 check the published version and mailbox permissions. There is no claim for all channels, message attribution or full re-entry policy equivalence. |
| Reuse configuration across clients | [HighLevel snapshots](https://help.gohighlevel.com/support/solutions/articles/48000982511-snapshots-overview) | F01–07 distinguish a per-client installation, local campaign kits and a full disaster recovery backup from portable, secret-free account configuration. A backup contains private customer records. |
| Run an agency, storefront or learning community | [HighLevel product coverage](https://www.gohighlevel.com/pricing) | F separates products and payment records from order fulfilment, membership, learning, portal, community, affiliate and multi-client administration requirements. |
| Decide whether to release | [WCAG 2.2](https://www.w3.org/TR/WCAG22/) and [W3C evaluation guidance](https://www.w3.org/WAI/test-evaluate/tools/selecting/) | G includes automated rendering and accessibility checks. Full keyboard, screen reader and real-user evidence is still needed. H is an independent engineering gate. |

## Source inspections

Pinned engine checkouts were read independently of the application. Other repositories were inspected at the revisions below using their GitHub source trees and licence files. Dates are the observed source commit date for the three engine tags and repository push dates for the other projects. All six additional repositories were active and unarchived when checked. Activity is a maintenance signal only. No upstream business logic was copied.

| Project and source | Date | Licence boundary and observation |
|---|---|---|
| [Mautic 7.2.2, LeadModel.php](https://github.com/mautic/mautic/blob/7.2.2/app/bundles/LeadBundle/Model/LeadModel.php#L875) | 26 Oct 2026 | GPL. Keep lead changes in the engine adapter. A local transaction alone cannot reverse changes in the engine. |
| [Listmonk 6.2.0, campaigns.sql](https://github.com/knadh/listmonk/blob/v6.2.0/queries/campaigns.sql#L336-L358) | 26 Jun 2026 | AGPL. List membership uses a distinct union. A negative audience needs an explicit eligible list. See the [SMTP and archive probe](evidence/continuation/listmonk.md). |
| [Umami 3.5.0, getFunnel.ts](https://github.com/umami-software/umami/blob/v3.5.0/src/queries/sql/funnels/getFunnel.ts#L48-L68) | 11 Nov 2026 | MIT. Keep the engine’s ordered visit definition separate from CRM conversion and payment events. |
| [GrapesJS](https://github.com/GrapesJS/grapesjs/blob/b2c8cadfd87d22e06a51f62493dc7e68a0707db6/packages/core/src/undo_manager/index.ts#L243-L266) | 2026-11-29 | BSD-3-Clause in the pinned core. Reuse the editor history and keep commands out of active text edits. |
| [MJML](https://github.com/mjmlio/mjml/blob/b1483fabafd3414f4d2f2bae7e4cca14a251396e/packages/mjml-core/src/index.js#L560-L642) | 2026-12-11 | MIT. Validate generated MJML and inspect the resulting HTML at narrow widths. A valid template can still overflow. |
| [Cal.com → Cal.diy](https://github.com/calcom/cal.diy/blob/ae027bb70e694e2d2c44569f398d6cbcee0389b1/packages/features/bookings/Booker/hooks/useAvailableTimeSlots.ts#L31-L49) | 2026-11-13 | MIT in this checkout. Slot display accounts for duration. Server-side booking conflict checks remain necessary. |
| [Typebot](https://github.com/baptisteArno/typebot.io/blob/545b2dfbd43087a4cf98228150a84a9ef21d2766/packages/bot-engine/src/blocks/logic/condition/executeConditionBlock.ts#L7-L19) | 2026-12-10 | FSL-1.1-Apache-2.0. Inspect branch ordering only. Do not incorporate restricted source. |
| [Twenty](https://github.com/twentyhq/twenty/blob/00e21fb892d3ef7196114067bff77fcf4d26df43/packages/twenty-server/src/engine/api/common/common-query-runners/common-find-duplicates-query-runner.service.ts#L51-L68) | 2026-12-11 | Mixed AGPL, MIT and commercial files. Duplicate lookup needs the same read permissions as the main record query. |
| [Chatwoot](https://github.com/chatwoot/chatwoot/blob/f2f360b04947dfc5005644cadec5d7f674633f52/app/services/auto_assignment/agent_assignment_service.rb#L7-L53) | 2026-12-11 | MIT core with separate enterprise terms. Lock and recheck assignment before changing an owner. |
