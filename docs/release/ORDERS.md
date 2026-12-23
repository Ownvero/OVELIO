# Orders and the customer portal

Use **CRM → Orders** (`/sales/orders`) as an administrator of the customer's installation. The order desk covers F10 and F12–16. Each order starts with an existing CRM contact and one to 25 different catalogue products on a single invoice. Customers can review and pay an invoice through the portal. An anonymous visitor cannot create a shopping basket or enrol directly from a public landing page.

## Before taking an order

1. Check the installation identity and migration ledger against the [installation guide](INSTALL.md). Deploy the app, worker, gateway and restore helper together. Commerce requires [096](../../migrations/096_orders.sql), [097](../../migrations/097_portal_discussions.sql) [098](../../migrations/098_referrals.sql) and [107](../../migrations/107_order_items.sql). Preserve the installation's `CONTACT_HMAC_KEY` with its protected configuration.
2. Set the correct HTTPS `APP_ORIGIN` and verify that the gateway serves `/portal/access` on that origin. Keep developer login off. Protect portal and invoice pages from shared caches. Never record codes, session cookies, payment URLs or full callback bodies in support tickets.
3. In **CRM → Revenue → Proposal and invoice settings**, review tax treatment with the business, confirm payment terms and bank instructions, and check overdue reminders. Set tax rates in **CRM → Products**. Keep the relay pointed at a local mail sink for rehearsal. Inspect invoice and payment automations before enabling a worker against live contacts.
4. In **Products**, create an active, positive-price, one-time product or service. Verify the base currency, price and assigned tax rate. Use the same base currency for all products in one order. Enter a whole quantity from 1 to 1,000 for a physical product or service. Course access is for one learner per product. Recurring proposal subscriptions follow a separate billing process.

## Sell and fulfil

1. For a membership, first open **Orders → Courses → New course**. Choose the product, a course title and 1–3,650 days of paid access. Create up to 50 lessons with module names, text, optional library images and PDF notes, and short-answer or multiple-choice questions. For a multiple-choice question include the correct answer among 2–8 distinct lines. Use **Move earlier** or **Move later** to reorder lessons, then check release days. Set the first lesson to day zero for immediate access. Release days must increase or stay the same and fall within the term. Review before saving. Revisions require a new course.
2. Choose **Orders → New order**, check the customer's identity and email, and select the product. Explicitly include the course for a membership. Select **Add product** for each additional line and review the quantity and course selection on each. An item without a course requires manual fulfilment. The first order for a member and course can include a trial of up to 30 days within the course term. Set zero to withhold access until settlement.
3. Check the per-item amounts, subtotal, tax and invoice total. The server checks every price and the combined amount again when you select **Create order and invoice**. This action issues the invoice and records an event. It does not charge a card or deliver an invitation. Configured workflows and reminders can still send messages. If the response is lost, search by email in Orders and refresh before starting another order. A fresh form creates a new request.
4. Open the invoice to reconcile actual receipts. For a verified bank transfer choose **Record a payment** and enter the amount, method and receipt date. Check the currency and outstanding balance first. Once the entire invoice is settled, deliver each product or service and choose **Mark fulfilled** on its own item. This confirms the full quantity on that line. Orders with different course or delivery states can show **Mixed**. Open the order to inspect each line. Course access activates from the recorded settlement and expires after the paid term.

### Existing orders and integrations

Migration 107 keeps each original order, invoice and course intact. Position zero is the original item. Additional products reference the frozen invoice lines and share one checkout, settlement and partner commission. Deploy the console, worker and portal together. Older builds cannot administer additional lines.

The admin console API still accepts the original single-product order. A basket uses `items` in place of the top-level product and course fields. Each item has `productId`, tax-inclusive `total`, and optional `quantity`, `courseId` and `trialDays`. Supply the combined `total`, `currency`, `contactId` and a new `requestId` at order level. Retry a lost response with the identical request ID and item order. Fulfilment and revocation on multi-item orders require the zero-based `position` from the order response.

## Give or withdraw access

Verify the recipient through an established private channel. Confirm the displayed contact and email before selecting **Issue code**. Share the portal address and single-use code securely. The code is shown once and expires after 24 hours. Anyone holding it can redeem it. A replacement invalidates the old code and signs the customer out. The separate portal session lasts up to seven days. Use **Sign customer out** to end it and invalidate outstanding codes across the account.

The account binds a contact ID to the recorded email. It shows linked orders, invoice links, active lessons, upcoming appointments and signed agreement summaries. Appointment and agreement matches also check the email. Review identity changes and merges manually. A copied invoice link is a separate bearer credential and can remain usable after portal sign-out.

| Situation | Operator action and effect |
|---|---|
| Trial ends unpaid | Access stops. The invoice remains payable. Review reminders and void an unwanted unpaid invoice. |
| Renewal | After expiry, create another order for the same contact, email and course. Progress carries over. There is no automatic renewal charge. |
| Cancel membership | Choose **Revoke access** to stop further course access. On an invoice with no payments this voids the **entire invoice** and stops all its trials. After any payment the selected course alone loses access. Reconcile partially or fully paid invoices separately. Revocation does not issue a refund. |
| Refund | Any recorded refund against this invoice, even a partial one, stops **all** course access on the order and blocks further fulfilment. Use separate invoices where products need independent refund policies. For manual payments return funds separately and record the refund once. For Stripe, the refund action requests money back from the provider. Reconcile uncertain outcomes before another attempt. |
| Marketing unsubscribe | Purchased access continues. A purchase never authorises marketing. |
| Contact erasure | The request retires portal credentials, hides contributions and stops the contact's partner links. The erasure job clears their post text and profile fields. Financial records, member details, learning history, certificates and backups still require a documented retention and erasure review. |

## Teach and moderate

Learners finish released lessons in sequence. Short answers ignore case and surrounding whitespace. Passing the last lesson produces a completion certificate. A trial includes released course content and can allow completion. Check attempts and progress on the order. Select **Orders → Courses → Learner report** for current paid and trial learners, certificates, release-day counts and attempts per lesson. The report counts each current learner once. Renewals keep prior lesson progress, so an earlier completion can count before a new term reaches that release day. It excludes expired, refunded and revoked memberships.

Treat library illustrations and PDFs as public files. Keep restricted material out of the public media store.

Use **Orders → Discussions** to review the display name, profile and text of each proposed post or reply. Approve only content suitable for all current members of that course, including trial users. Hiding a parent also hides its replies. The portal shows recent discussions, pending counts and replies to the learner. It does not send discussion email or push alerts.

## Review partner commissions

In **Orders → Partners → New link**, select a partner contact, enter the public programme name, commission percentage and payment window of 1–365 days. Share the link only after approving terms. The signed-in customer selects **Credit this referral** for an open order with no payments. The first credit is final. The window starts on that choice. Stopping a link prevents new credits and preserves previous terms.

A qualifying settlement earns the percentage of the tax-inclusive order total less refunds, in that order's currency. For example, 12.5% of a £20 order earns £2.50. A £4 refund lowers earnings to £2. If £2.50 was already transferred, recover £0.50.

Review the invoice and agreement, then **Approve commission**. Arrange any authorised transfer outside Ownvero CRM. Record the completed payout with a unique bank reference. A changed balance requires fresh review. Record a recovery only after the partner returns the funds. Use a separate financial reviewer where required. The application does not enforce two different approvers or transfer funds.

## Verify and recover

Use an isolated checkout with installed dependencies, synthetic records and no production credentials. Run the targeted checks from the repository root. The browser journey uses the production build in developer preview mode.

```sh
node --import tsx --test test/unit/rev-orders.test.ts test/unit/rev-revenue.test.ts test/unit/rev-reconciliation.test.ts
npm run build
npm run test:e2e:preview -- --project=journeys --no-deps o3f-orders.spec.ts
```

- [ORD-01–05 and ORD-07–11](../../test/unit/rev-orders.test.ts) cover duplicate operations, private access, trials, expiry, refunds, fulfilment, moderation, checkout sessions, attribution, recovery and erasure. [ORD-06](../../test/e2e/preview/o3f-orders.spec.ts) checks phone access before payment, completion and withdrawal after refund.
- [ORD-12–14](../../test/unit/rev-orders.test.ts) check mixed quantities, tax, duplicate requests, independent course access, line-level fulfilment and partial refunds. [ORD-15](../../test/e2e/preview/o3f-orders.spec.ts) exercises two-product creation and fulfilment on a phone.
- [F14-01–02](../../test/unit/rev-orders.test.ts) target current enrolment counts, gated materials, choice validation and certificates.
- Before enabling cards, obtain approval for a Stripe test account. Configure the matching `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Register `<APP_ORIGIN>/api/public/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `payment_intent.payment_failed` and `charge.refunded`. Verify signature rejection, redelivery, asynchronous failure, delayed refunds and the hosted checkout domain. A browser return alone proves no payment.
- Rehearse concurrent payments, cancellations, approval races and revocation on PostgreSQL. Investigate unmatched callbacks in `rev_stripe_events` and outstanding entries in `rev_stripe_refund_queue` against provider records. Hold fulfilment during discrepancies. Avoid combining manual payment with an outstanding hosted checkout. Voiding an invoice locally cannot recall a provider transaction.
- Follow [recovery procedures](RECOVERY.md). The restore helper clears portal codes and sessions. Keep traffic, jobs and outbound delivery isolated until post-backup payments, returns, transfers, erasures, consent changes and revocations are reconciled. Recheck an old session, an old code and a second customer's account before issuing replacement credentials.

Live provider acceptance, customer identity procedures, privacy and retention decisions, independent security review and owner approval remain release gates. Local fixtures do not establish these outcomes.
