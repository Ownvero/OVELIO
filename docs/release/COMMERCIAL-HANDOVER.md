# Commercial handover · V3.1 private evaluation

**Do not release or sell this build.** Review [the completion branch](https://github.com/Ownvero/Ownvero-CRM/tree/codex/ovelio-v3.1-completion-20261214) against draft PR 7 and main. Follow [the current decision](V31.md) and [expanded outcome matrix](MISSION.md). The [register](CAPABILITIES.md) counts 67 verified, 43 partial and 6 externally blocked product outcomes, plus two explicit exclusions. Infrastructure is separate. The [test record](V31.md) identifies what was actually exercised. This is not an assertion of feature parity, regulatory compliance, email deliverability or production safety.

## Decision owners

| Owner | Evidence required before approval |
|---|---|
| Product | Complete B11, E08, E09, E14, F11, F17 and G12. Close the remaining 36 partial outcomes, including site, editor, calendar, automation, reporting and CRM dependencies. Demonstrate the four end-to-end journeys on representative data. Obtain human sign-off on setup, mobile interaction, permission and recovery states. |
| Engineering | Resolve [C11–12, C14–19 and C28](DEFECTS.md). Retain the C29–31 regression checks. Repeat full native service, isolation, role revocation, concurrent import/export and interrupted-send tests. Verify the full worker cadence against queued and overdue items. Provide an uninterrupted clean-install, upgrade, restore and image rollback on both platforms. |
| Security | Independently review every object boundary, author-supplied content, media, outbound destinations and restored authority. Investigate each [critical/high package match](evidence/v31/priority/README.md), reachability and remediation. Require a fresh report for each replacement digest. No exceptions have been granted. |
| Owner and counsel | Decide the repository terms independently of PR 5. Review distribution rights, notices, marks, processor agreements, evidence retention, consent, tax and payout handling. Assemble exact corresponding source and build materials for each binary distributed, including upstream changes and packaging. |
| Provider and operations owners | Supply authorised test accounts, domains, callbacks and data-processing approvals. Exercise opt-out, actual delivery, bounce and complaint, OAuth refresh/revocation, free/busy conflict, refund, webhook replay, rate limits and reconnect. Verify native hardware, accessibility and device-store acceptance separately. |

## Private evaluation package

Use the [installer](INSTALL.md) and [guided setup](ONBOARDING.md) with a private synthetic client. Keep test email in Mailpit. The [operator handbook](OPERATIONS.md) links to the import, order, delivery and recovery procedures. Separate clients require separate projects, volumes, credentials, engine instances, backup identities and hostnames. No central account provisioning or shared login is certified.

Verify the supplied `SHA256SUMS` in the artifact directory. The source archive includes the current documentation and the runtime code. The OCI archives identify runtime commit `b7b5a5f38831e62ca6605a97824dcce048a8ba41`. Check [the measured installation scope](V31.md) before handling any existing client. The ARM64 image was cross-assembled. Require native host and device matrix results separately.

The report archive includes raw native image reports, CycloneDX files, both lockfile SBOMs, npm audit results, the package inventory and assembly records. The seven engine and infrastructure images are pulled separately from pinned registries. The package does not bundle corresponding source for those images. Verify exact source, build recipes and source delivery obligations with each supplier and counsel. [Notices](../../NOTICE.md) and [licences](../../deploy/licenses) are part of this review. The current evaluation does not authorise redistribution, sale or a claim of independent approval.

## Optional contracts

The [integration register](INTEROPERABILITY.md) records all eight repositories, revisions and specific interface limits. The company-only Ownvero Leads path, signed Ownvero Sign completion receipts, outbound Ownvero Rank payment conversions and existing conversational event formats have local evidence. Ownvero Rank domain and SEO intake, Ownvero Automate, Customer Service OS, Video Communication Platform and Business-Core require additional engineering. No cross-product sharing is enabled by default. Verify each recipient, permitted purpose, data retention, revocation and recovery before enabling any exchange.

## Engineering sources and choices

- [Matt Pocock’s skills](https://github.com/mattpocock/skills/tree/8497ce434abe59d36dc159ef47d46b4f84912c4f), MIT. Test-driven slices reproduced concurrent enrolment, revoked authority, destination validation and ambiguous SMTP behaviour before fixes.
- [Meta Astryx](https://github.com/meta/astryx/tree/ad4c139ae2d3f64bac901f5e78d366991be05818), MIT. Kept installed core and theme 0.7.17. Reused the seven-workspace shell, native form components, selectors and modal patterns. Public customer pages retain separate branded HTML.
- [Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop/tree/896748a3220f50b16070b065941d9abba9e9b4f3), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Applied its review approach to navigation, action priority, labels and narrow layouts. The tablet order search hint was shortened after inspection. No methodology text or graphics were imported.
- [REA](https://github.com/morluto/rea/tree/4acbc17e9058441e635265adefe10b968f2d8fe8), MIT. Used public documentation, authorised source inspection, immutable references and explicit gaps. No paid-account walkthrough or instrumented competitor session was conducted. [Competitor and implementation evidence](COMPARISON.md).
- Retained Next.js, PostgreSQL, Mautic, Listmonk and Umami. The directory batch follows Mautic 7.2.2 CommonRepository.php lines 1669–1684. Listmonk 6.2.0 queries/campaigns.sql lines 336–358 and Umami 3.5.0 getFunnel.ts lines 48–62 informed delivery and analytics review. Independent installations keep engine permissions and customer storage separate. Shared tenancy and third-party control planes were not introduced.
