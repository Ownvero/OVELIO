# Timed newsletter sample and automatic remainder

**VERIFIED locally** on 14 December 2026, 22:27:44–22:30:19 UTC, against the disposable restored Compose stack built from `b7b5a5f38831e62ca6605a97824dcce048a8ba41`. [Sanitised observations](result.json) and [method](METHOD.md) accompany the [acceptance script](accept.mjs).

The console reviewed a private list of eight synthetic opt-ins and two MJML designs. Review returned zero blockers and two warnings. Native Listmonk sent four messages through the local SMTP policy to Mailpit. Each recipient's subject and body matched the independently calculated assignment. Mailpit received two A messages and two B messages. Replaying the launch returned the existing sample.

The worker set a one-hour observation deadline with 3,598 seconds remaining when checked. A local B tracking request returned the expected 307 and tagged destination. The script did not follow it. One held recipient withdrew consent and a new subscriber joined. No additional messages arrived before the simulated deadline.

Only this test's decision deadline and three pending poll times were advanced. The worker read one B click and no A clicks, then sent B to the three still-eligible held recipients. Seven messages reached seven distinct synthetic addresses, each with an unsubscribe link. The withdrawn contact and late subscriber received none. The draft reached sent, the temporary cohort records were cleared and replay after completion caused no additional messages during the five-second observation. The temporary fictional postal address was reverted and the effective company profile matched its original value.

Production delivery, provider receipts, live consent, external tracking destinations and a full uninterrupted hour remain outside this check.
