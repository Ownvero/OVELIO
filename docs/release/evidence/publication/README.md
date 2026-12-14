# Publication and campaign kit checks

## Reproduce from the repository root

Use the repository Node version and installed dependencies. The two scripts create a local output directory and use developer preview fixtures. The kit check asserts the embedded database is active before creating drafts. No credentials, network requests to destinations or live sends are needed.

```sh
checks=docs/release/evidence/publication
output=$(mktemp -d)
node --import tsx "$checks/audit-library.mjs" "$output"
node --import tsx "$checks/audit-kits.mjs" "$output"
for file in library.tsv followups.tsv kits.tsv kit-copy.tsv
do
  diff -u "$checks/$file" "$output/$file"
done
node --import tsx --test --test-concurrency=1 test/unit/{o3c-write-mode,o3c-newsletters,o3d-sites-publish,o3e-templates,o3e-kits,jrn-advanced,jrn-reply-exit,jrn-experiments}.test.ts
```

## G11-31

[Library inventory](library.tsv) records 313 email designs, 252 pages and 152 sections. All 717 passed. Each row includes source and rendered hashes. Two runs produced identical inventories. Checks include repeated compilation or sanitisation, required copy markers, footer tokens, image sources, button destinations, existing local targets, accessibility labels and a limited numeric claim scan. The sweep found zero missing local targets or empty links.

| Library | Items | Editable destination fields | Required copy markers |
|---|---:|---:|---:|
| Email | 313 | 659 | 745 |
| Pages | 252 | 619 | 1,707 |
| Sections | 152 | 152 | 256 |

The sample addresses are intentional draft fields. Change or remove them. In the page builder, select **links or dates to set**. In email Write mode, edit button and formatted text links separately. The server checks page publication and historical restoration, newsletter preflight and personalised design delivery. Sending proofs requires active workspace membership and consent. A disconnected developer preview can still store sample contact renderings without a relay.

[Follow-ups](followups.tsv) includes 42 items with sample countdowns. Replace the date with a confirmed future instant including its time zone, or remove the countdown. Update visible event details too. Six section layouts share visible copy with another layout. Their rendered hashes differ.

## D12-31

[Kit inventory](kits.tsv) records 50/50 successful local checks covering 359 planned steps. For each kit the script checks analyst denial, injects a failure at the last step, checks rollback and retries. It verifies unpublished status, bindings, delays, campaign assets, tracked link, idempotent replay and zero enrolments. The calendar fixture has one active booking type. [Email inventory](kit-copy.tsv) records all 113 subjects, previews and purposes.

- 34 kits need the original form and a matching accepted submission with email opt-in.
- Five booking kits require a completed appointment whose end has passed for the contact and the active booking type pinned at publication. Use a dedicated type. The audience includes eligible appointments of this type from any source. A changed page binding requires workflow republication.
- Eleven retention or reactivation kits use a unique campaign tag. Verify eligibility, apply the tag and enrol the contact if the tagging tool did not emit an event.
- 93 designs are in draft workflows. Review and save each automatic email, check consent and publish the necessary assets before enabling a workflow. Older kit workflows missing the consent binding need a fresh installation and review.
- 20 designs remain separate. Schedule seven reminders for current registrants before the confirmed event, seven follow-ups for verified attendees afterwards and six announcements once the launch and waitlist are confirmed.

## Coverage limits

These checks exercise drafts and selected trigger paths on local fixtures. They cannot establish the truth of an owner's copy, the legal suitability of consent language, external URL reachability, inbox rendering, deliverability or live provider behaviour. Colour checks cover only measurable inline foreground and background pairs. Width columns join the historical 2,151-row [browser inventory](../continuation/catalogue.tsv) by key. This run did not capture new browser screenshots. Full visual, editorial and accessibility review remains separate.
