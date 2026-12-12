# O3C newsletter verification, 11 December 2026

## Local scope

Native macOS ARM64. PostgreSQL 17.3 in an empty, loopback-only data directory. Listmonk v6.2.0
(`ef0a7587`) from the [Darwin ARM64 release](https://github.com/knadh/listmonk/releases/tag/v6.2.0).
The downloaded archive matched GitHub's SHA-256
`692ebcbec722319c1d0c7705ea0d7191e1be38e8ec40b417f2f9210fbe4c601b`.
A local `smtp-server` process accepted synthetic fixture addresses only and captured messages without forwarding.
All three processes were stopped. No real delivery, full Compose deployment, Mautic sync or OVELIO SMTP policy run
is implied by the engine results.

## Commands and reproduction

```sh
node --import tsx --test test/unit/listmonk.test.ts test/unit/o3c-newsletters.test.ts
npm run typecheck
npm run test:e2e:preview -- --project=journeys --no-deps o3c-editions
```

The two unit files passed 22 and 15 tests respectively. Incremental TypeScript and targeted ESLint passed.
The browser command belongs to the integrated build and is recorded separately.

For the manual engine probe, use a disposable PostgreSQL cluster, `listmonk --install --idempotent --yes --config=''`
and `listmonk --config=''` with private local environment variables as in `deploy/listmonk-init.sh`.
Use `createListmonk` with the temporary API account. Configure the loopback mail sink via `configureDelivery` **before
creating any subscribers**. Confirm every SMTP host and port via `GET /api/settings`. During the first fixture setup
an unconfirmed subscriber triggered Listmonk's default SMTP connection. That attempt timed out before an SMTP
exchange. The sink was set and checked before launching any campaign.

| Probe | Observed result |
|---|---|
| Two private double opt-in lists with 56 synthetic members, 28 on the excluded list and one additional unconfirmed | `createAudienceSnapshot` returned a separate list. `newsletterMembers` matched all 27 expected identities. |
| Schedule, remove schedule, send now | Before the fix, the status update reported running while a GET still showed scheduled. After clearing the retained time, GET showed running with null send time, then finished. The sink captured exactly 27 unique messages. |
| Archive opt-in and withdrawal | A direct archive URL was already readable while scheduled. The listing contained the issue once sent. `updateCampaignArchive` disabled access and the URL then returned HTTP 404. |
| One Listmonk campaign created with `combineVariants` + two approved MJML designs | A preliminary run exposed a duplicate tracking pixel, corrected by relying on the outer template. In the corrected run the sink captured 27 unique messages, 10 A and 17 B. Each subject and body agreed with the independent SHA-256 assignment. Each message had Reply-To, an unsubscribe link and one tracking pixel. |
| Follow three local tracked links without following the destination redirect | Three HTTP 307 responses with matching URL fragments. `campaignLinks` returned one click for A and two for B. Provider delivery remained unknown. |

For the split, use the fixture id and address numbering in O3C-21. Compare the first hexadecimal digit of
SHA-256 over the draft id, a colon and the lowercased address with 8. Digits 0–7 receive A. Blank archive recipients
receive A. The generated fragment distinguishes static HTTP(S) links without anchors. Repeat requests and scanners
can count, so these totals cannot establish a winner. A public copy can also contribute clicks.

Pinned source references cover [campaign union and status](https://github.com/knadh/listmonk/blob/v6.2.0/queries/campaigns.sql#L330-L452),
[query-based list membership](https://github.com/knadh/listmonk/blob/v6.2.0/cmd/subscribers.go#L642-L691),
[template compilation](https://github.com/knadh/listmonk/blob/v6.2.0/models/campaigns.go#L141-L197),
[Sprig registration](https://github.com/knadh/listmonk/blob/v6.2.0/internal/manager/manager.go#L657-L681) and
[archive access by identifier](https://github.com/knadh/listmonk/blob/v6.2.0/internal/core/campaigns.go#L73-L84).
