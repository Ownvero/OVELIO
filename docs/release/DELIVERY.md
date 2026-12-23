# Email delivery operations

**If a handoff is uncertain, pause retries and look up the delivery ID in the relay logs.** SMTP acceptance means the relay took responsibility. Only a signed `delivered` receipt contributes to the verified delivery count. Even that receipt cannot establish inbox placement or a human read.

## Configure the relay

Use the [installation and upgrade procedure](INSTALL.md) with migration [089](../../migrations/089_email_receipts.sql) applied before enabling sends. Back up PostgreSQL and the matching secret configuration together. The reservation and receipt records live in PostgreSQL and survive a gateway restart.

| Setting | Operator action |
| --- | --- |
| `SMTP_FROM_EMAIL`, `MAIL_FROM_NAME` | Choose a provider-approved envelope sender and display name. The gateway rejects other envelope senders. Check SPF, DKIM and DMARC for the sending domain with the provider. |
| `SMTP_RELAY_HOST`, `SMTP_RELAY_PORT`, `SMTP_RELAY_TLS` | Set all three explicitly in production. Use `starttls` (usually 587) or `smtps` (usually 465). The development defaults `mailpit`, `1025`, `local` capture mail privately. Production rejects `local`. |
| `SMTP_RELAY_USERNAME`, `SMTP_RELAY_PASSWORD` | Supply the relay credentials when authentication is required. A username requires a password. |
| `SMTP_LISTMONK_PASSWORD`, `SMTP_MAUTIC_PASSWORD`, `SMTP_OWNVERO_CRM_PASSWORD` | Keep separate passwords for the Compose accounts `newsletters`, `journeys`, `console`. The installer generates them. Add the third password to older installations or native sends return `not_sent`. |
| `SMTP_GATEWAY_RATE` | Integer 0–10000. Default 0 disables pacing. A positive value spaces SMTP transactions per second across accounts **per gateway process**, at MAIL FROM. Delays over 15 seconds return 451 before submission. |
| `CONTACT_HMAC_KEY` | Preserve this key across upgrades and restores. It identifies recipients in the suppression and engine records. Changing it breaks matching against existing records. |

Keep `smtp-policy:2525` on the private Compose network. It accepts authenticated PLAIN/LOGIN without STARTTLS. Only the outward relay connection uses provider TLS. Keep one policy process if relying on its rate limit. Pacing counts transactions, so a multi-recipient envelope consumes one slot. It does not enforce a daily quota or a provider-wide limit. The gateway allows 2 MiB per message and a 45-second socket timeout. The external transport allows 8 seconds each for connection and greeting and a 30-second socket timeout.

## Trust and sign delivery callbacks

The optional endpoint is `POST <APP_ORIGIN>/api/public/delivery` over HTTPS. **Only a trusted adapter may sign events.** The installation operator supplies that adapter. Verify the provider's original authentication, event origin, sending account and recipient association before normalization. Never expose a generic signing proxy. The endpoint authenticates the adapter with a shared key. It cannot verify a vendor's native payload or detect fabricated reports from a compromised signer.

1. Generate a dedicated key with `openssl rand -hex 32`. Set `DELIVERY_WEBHOOK_SECRET` on the app and the adapter. Use the literal text as the HMAC key. Compose passes it to the app only. A missing key, fewer than 32 characters after trimming, or equality with `SUPPRESSION_WEBHOOK_SECRET` or `CONTACT_HMAC_KEY` disables this route. Recreate the app after changing its environment. For rotation, buffer callbacks, update both ends, then sign queued events with the new key. There is one active key.
2. Preserve the **outbound** `X-Ownvero-CRM-Delivery-Id` UUID in authenticated provider metadata or a trusted correlation store. Use this UUID as `messageId`. The SMTP `Message-ID` and provider queue ID are separate identifiers. If correlation cannot be established, hold the event for investigation.
3. Send one UTF-8 JSON object per recipient with exactly the five fields below, at most 4096 bytes. This synthetic example illustrates the shape. A real event must reference an existing attempt and match its envelope recipient.

```json
{
  "eventId": "provider-a:evt_491",
  "messageId": "b1cb9b01-047a-47a3-b95c-779cb409a5d3",
  "email": "reader@example.test",
  "type": "delivered",
  "occurredAt": "2026-12-12T10:15:00Z"
}
```

Use a stable, globally unique, opaque `eventId` matching `^[a-zA-Z0-9_.:@-]{1,180}$`. Keep addresses and secrets out of identifiers. The email is lowercased and limited to 254 characters. Supported types are `delivered`, `bounce` (permanent only), `complaint` and `unsubscribe`. Exclude deferrals, transient bounces, opens and clicks. Provide the original ISO 8601 event time with a UTC designator or numeric offset. It may precede reservation creation by at most five minutes or exceed the app clock by at most five minutes.

4. Sign the exact bytes sent with a fresh 10-digit Unix timestamp in seconds. Synchronize clocks within 300 seconds. This Node.js fragment assumes a verified, normalized `event` and the configured `secret`.

```js
import { createHmac } from 'node:crypto'

const body = Buffer.from(JSON.stringify(event), 'utf8')
const timestamp = String(Math.floor(Date.now() / 1000))
const digest = createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex')
const headers = {
  'content-type': 'application/json',
  'x-ownvero-crm-timestamp': timestamp,
  'x-ownvero-crm-signature': 'sha256=' + digest
}
```

Send `body` unchanged with `headers`. No login cookie or bearer token is needed. Preserve the event ID, recipient, event time, type and delivery ID on retries.

| HTTP result | Meaning and response |
| --- | --- |
| 202, 200 | Recorded, or already recorded. Stop retrying. Each delivery ID, recipient and type can be counted once, even under a new event ID. |
| 400, 413 | Correct malformed fields, event time or body size. |
| 401 | Check the clock, key, raw bytes and lowercase hex signature. |
| 404, 409 | Investigate an unknown delivery/recipient pair or a previously recorded event ID reused with different data. Avoid generating another ID to bypass the conflict. |
| 429 | The installation allows 6000 authenticated requests per fixed minute. Back off and re-sign. |
| 503, other 5xx or network loss | Check configuration and health. Retain the event and retry with backoff after recovery. |

## Suppression and reporting

Each new signed adverse receipt records the event and suppresses the address in the same transaction. A known contact is marked suppressed and a worker job propagates the change. Check worker health if upstream preferences lag. A delivery report arriving later cannot lift suppression. Replaying the same receipt after a consent change has no effect. The gateway checks current consent and suppression at RCPT and again after DATA. A single-recipient relay rejection with 550 and enhanced status 5.1.0 or 5.1.1 also records a permanent bounce suppression.

The separate compatibility route `POST /api/delivery/suppress` accepts `Authorization: Bearer <SUPPRESSION_WEBHOOK_SECRET>` (at least 32 characters) and JSON such as `{"email":"reader@example.test","reason":"complaint"}`. It accepts only `bounce`, `complaint` or `unsubscribe`, up to 4096 bytes and 1200 authenticated requests per minute. Its bearer can suppress an address without delivery correlation. Restrict it to trusted senders. This route supplies no signed delivery evidence or event-ID replay protection.

Active administrators can open **Marketing → Deliverability → Delivery receipts** at `/marketing/deliverability`. The four receipt views cover the last 30 days by receipt arrival time and show opaque delivery and event IDs. Counts can overlap when a delivery later attracts a complaint. The window is a reporting filter. It does not delete old rows. Missing receipts leave delivery unknown. The review panel excludes mailbox messages.

## Reconcile an uncertain result

1. In **Needs review**, find a handoff older than ten minutes. This queue has no 30-day cutoff. Match the ID to the relay log. A missing log entry alone is inconclusive. Leave unresolved attempts pending.
2. A signed receipt can resolve a pending handoff automatically. A permanent bounce marks it failed. Other supported receipts establish acceptance. Later receipts leave earlier settled handoff status intact.
3. If logs prove the result, choose **Review handoff**, **Relay accepted** or **Relay rejected**, enter a provider log reference matching `^[A-Za-z0-9_.:-]{4,80}$`, and select **Record result**. Keep personal data and secrets out. The decision is audited. It sends no mail and creates no delivered receipt. Refresh on a 409 because another reviewer or receipt may have resolved it.
4. For a newsletter stuck in **Waiting for launch confirmation**, use **Check launch status** and inspect the engine campaign and logs. Editing and duplication remain locked during uncertainty. After ten minutes, an active administrator with evidence of zero sends can choose **Review unsent launch → Confirm unsent**. A linked campaign must still be an unscheduled draft with zero recorded sends. When there is no linked ID, check the engine logs for a campaign created before the response was lost. The audited release marks the launch failed. It never starts another send.

### Retry boundaries

- Native sends reserve before SMTP. A lost acknowledgement or a gateway 451 can leave the result `unconfirmed`. The same recipient, source and subject are held even with a new request key. A 550 is blocked and other explicit 5xx replies fail. Keep the same idempotency key when recovering an operation.
- Engine attempts use sorted recipient keys and the engine account. Listmonk uses a valid campaign UUID when supplied because a retry can regenerate its Message-ID ([v6.2.0 campaign header](https://github.com/knadh/listmonk/blob/v6.2.0/internal/manager/manager.go#L525-L527), [message generation](https://github.com/knadh/listmonk/blob/v6.2.0/internal/messenger/email/email.go#L179-L189)). Otherwise the gateway uses Message-ID or a hash of the message, with a subject-based guard while pending. Explicit upstream 4xx replies release the engine reservation for retry. A dropped connection leaves it pending. A 5xx retains a failed record.
- Changing the envelope or identifiers can defeat duplicate matching. Reusing them can coalesce intended sends. With multiple recipients the handoff has one shared status, while receipts are per recipient. Prefer one recipient per transaction when individual outcomes matter. No local guard can guarantee exactly-once delivery across a remote SMTP server.

## Verification

From the repository root with dependencies installed and Node.js 22 or newer, run the isolated synthetic checks.

```sh
node --import tsx --test test/unit/b14-delivery.test.ts test/unit/o3c-newsletters.test.ts
```

At implementation commit `455f7c6`, **26 tests passed, 0 failed, 0 skipped**. B14-01 exercised eight concurrent calls and one SMTP submission. B13-01/02 covered signature, timestamp, target, replay, collision and adverse events. B14-02 through B14-07 covered acknowledgement loss, engine retries, administrator checks and launch recovery. B15-01/02 covered campaign counts and test-message access.

These checks use simulated transports. Before enabling production traffic, verify the chosen relay preserves correlation, confirm a provider sandbox receipt appears once after a replay, and confirm a synthetic complaint blocks future mail. Live provider authentication, header retention, relay pacing under load and inbox placement remain unverified by this test run.
