# Messages, calls and reviews

Use **Sales → Inbox → Messages, calls and reviews** on the client's own installation. Each connection has one active administrator as its owner. Each deployment supports one Facebook Page, one Twilio Voice number and one Google location at a time. A second administrator has no access to those histories. No caller number, profile name or reviewer automatically creates a CRM contact.

Set a public HTTPS `APP_ORIGIN` and a 32-byte `MAILBOX_ENCRYPTION_KEY`. Use different credentials, encryption keys and databases for each client. Connection secrets use the mailbox AES-GCM vault. Message content, numbers and review text live in PostgreSQL and its backups. Include these in the client's retention, access and erasure procedures. The developer preview disables these integrations.

**Validation boundary.** The unit tests in `test/unit/chn-provider-inbox.test.ts` use local request and response fixtures. They exercise persistence, provider formats and permission checks. Authorised sandbox accounts, provider terms, webhook reachability, live delivery, accessibility review and local consent requirements remain separate gates. No credentials are bundled.

## E08 · Facebook Messenger

1. Configure an authorised Page app with messaging and metadata permissions. Enter the Page ID, Page access token, app secret and your own strong webhook verification token. Ownvero CRM compares the token's Page ID with the selected Page.
2. Register the displayed callback ending in `/api/public/channels/messenger` in Meta. Use the same verification token and subscribe the Page to `messages` and `message_echoes`. Check gateway logs for token redaction. Verification uses a query parameter.
3. From a controlled account send a message to the Page. Refresh the inbox, expand **Identify this person**, label the thread and select a CRM contact only after confirming the match. Removing the selected contact unlinks it. Identity is scoped to the Page and its Page-scoped ID. Attachments remain in Messenger.
4. Send a text response within 24 hours of the last customer message. An echo or an HTTP acceptance records provider handoff. Neither proves reading or delivery. An uncertain response keeps the thread on hold until a matching signed echo arrives. Check the Page and provider logs before escalation. Do not retry through another channel as a workaround. The inbox shows the latest 30 messages per conversation.

The adapter uses the [Messenger Send API](https://developers.facebook.com/documentation/business-messaging/messenger-platform/send-messages), [signed webhook contract](https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks) and [message echoes](https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks/webhook-events/message-echoes). It does not initiate conversations, send campaigns or operate Instagram accounts.

## E09 · Twilio Voice

1. Use a dedicated number you already control. Save its current voice and status URLs, HTTP methods and fallback configuration before proceeding. Ensure voice capability, remove unrelated fallbacks and use a number without a trunk or TwiML application. Review local recording rules and enable authenticated access to recordings in Twilio.
2. Supply the account SID, incoming number SID, full international number and auth token. Confirm the routing change. Ownvero CRM verifies the existing number and configures its voice and status webhooks. The operation replaces those two routes. It does not buy a number or configure SMS. If confirmation fails, inspect Twilio before trying again because the routing change may already have taken effect.
3. Test both consent choices. The prompt gives callers eight seconds to press 1. Another key, timeout or hangup does not start recording. An affirmative decision permits a voicemail of up to two minutes for this call. The history includes the decision, final status and any completed recording ID. Use Twilio with authorised credentials to listen or delete. Audio stays with the carrier.
4. Restore previous callbacks at Twilio before disconnecting locally. Test a fresh call afterwards. Review provider charges and retention.

The adapter uses [IncomingPhoneNumber](https://www.twilio.com/docs/phone-numbers/api/incomingphonenumber-resource), [Gather](https://www.twilio.com/docs/voice/twiml/gather) and [Record](https://www.twilio.com/docs/voice/twiml/record). This path covers inbound voicemail. Outbound calls, agent routing, shared numbers, billing and number purchasing are outside this path.

## E14 · Google Business Profile

1. Use a verified business location with Google API access and a dedicated OAuth client. Obtain an offline grant for `https://www.googleapis.com/auth/business.manage` through your approved [Google OAuth flow](https://developers.google.com/identity/protocols/oauth2/web-server). Enter the account and location IDs, client ID, client secret and refresh token. Interactive Google enrolment is external.
2. **Sync reviews** retrieves up to 20 pages of 50 reviews. A longer or incomplete response leaves the previous list in place. The worker schedules another poll every 30 minutes on success and after one hour on failure. It stops for disconnected accounts and revoked administrator access. Disconnect and reconnect to resume a stopped monitor.
3. **Dismiss** marks a local decision. It cannot hide a review on Google. Save a draft, check it and select **Approve reply** to confirm publication. Approval is an explicit second action by the owner. It does not implement a separate second approver. A changed provider review invalidates approval. Sync and review again. Google can still moderate or reject an acknowledged response.
4. A timeout or unexpected receipt holds the reply. A later complete sync matching the submitted text reconciles the hold. Escalate differences to the account owner. Do not treat an ambiguous result as a failed send.

The adapter uses Google's [list](https://developers.google.com/my-business/reference/rest/v4/accounts.locations.reviews/list), [review schema](https://developers.google.com/my-business/reference/rest/v4/accounts.locations.reviews) and [updateReply](https://developers.google.com/my-business/reference/rest/v4/accounts.locations.reviews/updateReply) contracts. The provider API allows updates without a conditional revision field. Concurrent edits made directly on Google between a final read and publication remain possible.

## Disconnect and recovery

Disconnecting clears local credentials, changes the job revision and hides the previous history. Reconnecting as the same owner to the same account restores access to retained records. Revoke tokens and remove subscriptions at the provider separately. Disable the relevant provider credentials before restoring an older database or encryption key. Verify owner access, routing, active jobs and held operations before re-enabling network access.

## SMS and WhatsApp handoffs

A settings administrator connects the client account under **Settings → SMS & WhatsApp**. Changing an account or sender requires entering its credentials again. A disabled or demoted administrator's credentials are retired. Restoring a role requires a fresh connection. Check the phone number, contact ownership, channel-specific consent and the WhatsApp reply window before sending. Marketers cannot read restricted histories through a second contact sharing the same number.

When a provider response is missing or malformed, the original reservation stays on hold. Further attempts on that channel to the same number cannot submit, even with a new request ID. An administrator can check the provider logs, allow at least five minutes, then use **Review send** to record the observed outcome and a log reference. The audit trail stores the reference hash. This action does not send a message. Leave uncertain cases unresolved. After a confirmed refusal, use a new request only if a new attempt is warranted. An operator decision cannot establish delivery or reconstruct a missing provider ID.

## Connected email

A mailbox membership and the linked CRM record permissions are both required. A restricted participant hides the entire thread, including notes and files. Removing and regranting access invalidates an in-progress export. Disconnecting a mailbox with an unconfirmed handoff clears its credentials and retains a revoked identity until the original owner reconnects and reviews the outcome. A role restoration does not reactivate retired credentials.

### C11 local query benchmark

Use Node 24 and the locked dependencies in the checkout. Set `DATABASE_URL` to an empty disposable PostgreSQL database named `inbox` on localhost or 127.0.0.1. Leave engine and production environment variables unset. Run `OWNVERO_CRM_DEV_PREVIEW=true node --import tsx scripts/bench-inbox-query.ts --local-fixture`. The script checks for an empty schema, runs migrations, loads synthetic contacts and retains the generated records. Dispose of that database after saving the JSON.

Ten rounds exercise the CSV handler with 100,000 activities on 100 contacts and import 1,000 additional synthetic messages through mailbox ingestion. Each round checks complete counts for the owner and member, two requests racing a grant removal, and an empty post-removal response. Racing requests must return a 403 or an empty CSV. Latencies include parsing the CSV and exclude seeding. This isolates the application query and local directory. Run `scripts/bench-inbox-concurrency.ts` separately on an isolated full stack for HTTP, Mautic, job and contact import coverage.
