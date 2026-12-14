# B11 local campaign acceptance

Use a disposable restored Compose project with the production worker, PostgreSQL, Mautic, Listmonk and a local Mailpit relay. The script requires a pre-authorised synthetic administrator and local ports 3100 and 8025. Never use a customer deployment, production mail relay or real recipients. Run only after the operator verifies Mailpit confinement and restored service health.

The console creates two MJML designs and eight consented synthetic contacts on a new private list. Their addresses balance the assignment hash. Launch a 50% sample with one hour of observation. Retry the same launch key to test deduplication. Compare recipients, subjects and bodies in Mailpit against the independently computed A/B assignment.

After the sample finishes, inspect the worker's decision deadline, issue one local request to the B tracking endpoint and check its tagged redirect without following it. Withdraw consent for one held contact and opt in a late subscriber. Confirm no extra messages arrived before the deadline.

The clock is simulated. Only this test's holdback deadline and its pending worker polls can move earlier. The worker evaluates the real Listmonk click report and the current audience. Check that three eligible held contacts receive B once each, that neither the late subscriber nor the withdrawn contact receives it, and that the draft reaches sent. Replay the launch and check for duplicate messages again. The original snapshot is untouched.

The disposable clone may temporarily need a fictional company postal address to exercise the compliance gate. The explicit address fixture option restores the prior company profile on exit. Temporary fixture contacts, designs and local sink messages belong to the disposable project, which the operator can discard. This check does not qualify external delivery, provider receipts, live recipients or an uninterrupted one-hour wait.

## 14 December 2026

The [result](result.json) covers the restored AMD64 project at b7b5a5f. Eight initial opt-ins yielded a two-person A arm, two-person B arm and four reservations. B won 1–0 on locally tracked clicks. The worker released three eligible reservations after the test moved the deadline forward. Seven unique messages reached Mailpit. The excluded addresses received no remainder. Both duplicate launch checks passed. The prior company settings were restored. The review returned two warnings and zero blockers.

The [test script](accept.mjs) belongs in a disposable engineering fixture only. It checks for the specific isolated project name, local URLs, Mailpit transport and no matching test messages in the inbox. It writes synthetic contacts, designs, settings and a campaign and changes the scheduled time for this draft. Never repoint a real deployment at the test. From the repository root of a new test checkout with the dependencies installed and that dedicated local project active, use the synthetic credentials in the project’s private environment file. Run once with `COMPOSE_PROJECT_NAME=ov31-restored node --import tsx docs/release/evidence/v31/b11/accept.mjs --address-fixture`. Keep the generated local evidence and the private environment file out of version control. Independently inspect SMTP routing before the run. Do not retry on a non-empty mailbox or a shared project.
