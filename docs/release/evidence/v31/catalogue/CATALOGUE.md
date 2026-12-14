# Template and campaign kit audit

**PARTIAL** for visual and editorial approval. **VERIFIED** for the library compilation and structural checks below. The source snapshot used the `src/templates` tree `bb302119e18637ffea93c6a4b56beb754a3731eb` from 3f2cac1. Production delivery, live enrolments and inbox clients were outside this run.

## Library

[Inventory](library.tsv) covers 313 emails, 252 pages and 152 sections. Each email compiled twice through the application’s MJML compiler with matching HTML. All 290 marketing emails retained their unsubscribe and address tokens. For the pages, the preview handler returned repeatable HTML. All pages passed the catalogue validator and all sections retained their element counts after sanitisation. Each item has source and rendered SHA-256 values for the fixture used.

The earlier Chromium report at `docs/release/evidence/continuation/catalogue.tsv` matched all 717 keys at 390, 768 and 1440 px. Its corrected measurements showed no horizontal overflow, blank renders or broken images. This run did not repeat browser measurements.

### Review queue

- 120 pages contain 317 buttons targeting absent sections. 224 pages have at least one missing fragment destination. 252 pages have bare `#` links such as Privacy or Terms that need real addresses. 10 pages label a jump to their own top as home navigation.
- 48 reusable sections need anchors supplied by the containing page. Check them after assembly.
- Email `b2b-report` claims “Benchmarks from 1,200 teams” in the preheader. Verify or replace the figure and direct the download button to the actual report.
- 122 emails route multiple distinct action labels to the same sample homepage. Assign real destinations before sending. Links were parsed offline.
- 227 emails, 221 pages and 65 sections have required sample fields. These are intentional editing requirements.
- 299 email links had inline hexadecimal foreground and background colours plus a pixel font size. None fell below a contrast ratio of 4.5 to 1 for standard text or 3 to 1 for large text in this check. This cannot establish accessibility or rendering across clients.

[Follow-ups](followups.tsv) gives the affected key, rule and label. Categories overlap. Review suggestions include generic link labels, countdown dates and links that require customer configuration.

## Campaign kits

[Kit results](kits.tsv) cover all 50 kits across 10 industries and 359 planned steps. Each rejected an analyst, rolled back an injected failure after the final step and created the planned drafts on retry. In an empty calendar, the booking validator rejected unbound links for all five booking kits. All five passed [a second run](kits-bookings.tsv) with an active synthetic booking type. Each draft rendered the expected booking URL. Across both runs the checks covered 39 landing pages and tracked links, 34 form and thank-you bindings, 113 email designs and 50 workflow graphs. Replaying each successful request preserved its asset IDs and counts. Enrolments stayed at zero.

[Purpose and copy comparison](kit-copy.tsv) pairs all 113 steps with their sample subjects and review notes. Seven event kits invite contacts who already registered and use waits relative to registration. Five booking kits send a promotion after booking and a win-back message two days later. Review copy, consent, timing and destinations before activation.

## Reproduction

Run `node --import tsx path/to/audit-kits.mjs OUTPUT_DIR` and then `node --import tsx path/to/audit-library.mjs OUTPUT_DIR` from the repository root using installed lockfile dependencies. Use only an isolated developer environment. For the additional active calendar fixture append `--bookings` to the kit command. The kit command reports five intentional blockers on an empty calendar and exits with status 1. Evaluate the supplemental booking rows separately. The library fixtures use sample contact data and the 2026 year. Future year-dependent template values may change hashes.
