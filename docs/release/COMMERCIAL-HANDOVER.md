# Commercial handover · V3.1 private evaluation

**Do not release or sell this build.** Review [the completion branch](https://github.com/Ownvero/OVELIO/tree/codex/ovelio-v3.1-completion-20261214) against draft PR 7 and main. Follow [the current decision](V31.md) and [expanded outcome matrix](MISSION.md). The [register](CAPABILITIES.md) counts 67 verified, 43 partial and 6 externally blocked product outcomes, plus two explicit exclusions. Infrastructure is separate. The [test record](V31.md) identifies what was actually exercised. This is not an assertion of feature parity, regulatory compliance, email deliverability or production safety.

## Decision owners

| Owner | Evidence required before approval |
|---|---|
| Product | Complete B11, E08, E09, E14, F11, F17 and G12. Close the remaining 36 partial outcomes, including site, editor, calendar, automation, reporting and CRM dependencies. Demonstrate the four end-to-end journeys on representative data. Obtain human sign-off on setup, mobile interaction, permission and recovery states. |
| Engineering | Resolve [C11–12, C14–19 and C28–31](DEFECTS.md). Repeat full native service, isolation, role revocation, concurrent import/export and interrupted-send tests. Verify the full worker cadence against queued and overdue items. Provide an uninterrupted clean-install, upgrade, restore and image rollback on both platforms. |
| Security | Independently review every object boundary, author-supplied content, media, outbound destinations and restored authority. Investigate each [critical/high package match](evidence/completion/priority.tsv), reachability and remediation. Require a fresh report for each replacement digest. No exceptions have been granted. |
| Owner and counsel | Decide the repository terms independently of PR 5. Review distribution rights, notices, marks, processor agreements, evidence retention, consent, tax and payout handling. Assemble exact corresponding source and build materials for each binary distributed, including upstream changes and packaging. |
| Provider and operations owners | Supply authorised test accounts, domains, callbacks and data-processing approvals. Exercise opt-out, actual delivery, bounce and complaint, OAuth refresh/revocation, free/busy conflict, refund, webhook replay, rate limits and reconnect. Verify native hardware, accessibility and device-store acceptance separately. |

## Private evaluation package

Use the [installer](INSTALL.md) and [guided setup](ONBOARDING.md) with a private synthetic client. Keep test email in Mailpit. The [operator handbook](OPERATIONS.md) links to the import, order, delivery and recovery procedures. Separate clients require separate projects, volumes, credentials, engine instances, backup identities and hostnames. No central account provisioning or shared login is certified.

Verify the supplied `SHA256SUMS` in the artifact directory. The source archive identifies the documentation head. The OCI archives identify runtime commit `c0de032a07d4b2e20b16d18c93f6b7f2c2331d5b`. The AMD64 application image ran with the restored PostgreSQL database. The ARM64 image was cross-assembled and scanned. Guard test logs and backups as confidential. Do not distribute secrets, browser sessions, payment data, test credentials or customer records.

The private archives of Mautic, Listmonk and Umami contain application source at their inspected tags. These alone do not constitute verified corresponding source for every shipped image, OS package, image recipe or transitive dependency. [Notices](../../NOTICE.md), [licences](../../deploy/licenses), the lock, the [production SBOM](evidence/completion/prod-app.cdx.json) and [image identities](evidence/completion/IMAGES.md) are inputs for review. No root grant or new legal conclusion has been added.

## Optional contracts

The following are integration boundaries from repository inspection. Only the PROSPECTRA shortlist has a new adapter here. The other rows describe possible handoffs. They do not establish API compatibility, authorise sharing, or introduce runtime dependencies.

| Source and revision | Boundary |
|---|---|
| Business-Core `f5737244b4cf29265181c3d8854be8521092af85` | Private development foundation. Retain the local identity and installation contracts. Do not bundle its code. |
| PACTORA `660c7b1e5b614145a998305aac671e9963788592` | Optional signing handoff would need an immutable document hash, approved signers, case ID and verified, idempotent completion receipt. Local proposal acceptance remains independent. |
| PROSPECTRA `a483a7dfce6726a2a875d9ad92e3fa1f608a91af` | Company-only shortlist review using contact_data.py lines 25–29 and 437–454 and workspace.py lines 319–322 and 550–553. No automatic contact creation or outreach. [Import conditions](IMPORTS.md). |
| Seo-Signal `dd54b17dcb0600b6901db580063e6196ec676a7f` | Potential aggregate, dated search metrics per verified domain. Do not infer revenue or identity from search traffic. |
| AI-WORKFORCE-OPERATING-SYSTEM `6f8caf16df069b5cd3cb99603df928ec440e38bb` | Reviewable task exports would require scoped inputs, an approved budget, expiry, validation and an audit log. No automatic write access. |
| CUSTOMER-SERVICE-OPERATING-SYSTEM `aeea44e3eca9a6f20351567e3655a23a0abbf53c` | Potential ticket or commitment handoff with a case key, owner, deadline and explicit customer disclosure policy. Never forward a mailbox wholesale. |

No separate conversational automation repository was conclusively identified in the accessible catalogue. The dictation, voice and publishing tools examined were insufficient evidence of such a contract. Leave this integration unconfigured.

## Engineering sources and choices

- [Matt Pocock’s skills](https://github.com/mattpocock/skills/tree/8497ce434abe59d36dc159ef47d46b4f84912c4f), MIT. Test-driven slices reproduced concurrent enrolment, revoked authority, destination validation and ambiguous SMTP behaviour before fixes.
- [Meta Astryx](https://github.com/meta/astryx/tree/ad4c139ae2d3f64bac901f5e78d366991be05818), MIT. Kept installed core and theme 0.7.17. Reused the seven-workspace shell, native form components, selectors and modal patterns. Public customer pages retain separate branded HTML.
- [Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop/tree/896748a3220f50b16070b065941d9abba9e9b4f3), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Applied its review approach to navigation, action priority, labels and narrow layouts. The tablet order search hint was shortened after inspection. No methodology text or graphics were imported.
- [REA](https://github.com/morluto/rea/tree/4acbc17e9058441e635265adefe10b968f2d8fe8), MIT. Used public documentation, authorised source inspection, immutable references and explicit gaps. No paid-account walkthrough or instrumented competitor session was conducted. [Competitor and implementation evidence](COMPARISON.md).
- Retained Next.js, PostgreSQL, Mautic, Listmonk and Umami. The directory batch follows Mautic 7.2.2 CommonRepository.php lines 1669–1684. Listmonk 6.2.0 queries/campaigns.sql lines 336–358 and Umami 3.5.0 getFunnel.ts lines 48–62 informed delivery and analytics review. Independent installations keep engine permissions and customer storage separate. Shared tenancy and third-party control planes were not introduced.
