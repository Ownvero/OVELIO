# Agency delivery and service margin

## Operating procedure

1. Use an internal agency installation. As an administrator, open **Agency → Add client**. Set the stage and permanent service currency. Optionally use one of your personal HTTPS shortcuts from **Settings → Workspaces**. Opening that shortcut leads to a fresh sign-in on the independent installation. No customer credentials, engine settings or sessions travel.
2. Use **Edit client** for objectives, renewal date, health and your hourly cost. Add trusted internal users in **Team** and set their rates. An administrator owns each record. Other administrators have no implicit client access. A marketer or administrator assigned as an employee sees the brief and delivery plan. An assigned contractor sees their own tasks. Both record time and finish assigned tasks. Only the owner administers client access, financials, review requests and scheduling.
3. Under **Work**, add tasks, milestones, campaigns or deliverables. Use the same project name to group items. Choose an existing task to block progress until that prerequisite is complete. **Plan** changes the date or assignment. **Log time** records actual minutes at the current hourly rate. A later rate change leaves earlier costs intact. Revoke a member to return outstanding assignments to the owner. Role changes and account disablement clear delegated memberships, return open assignments to the owner and invalidate stale edit forms. Refresh before assigning work again. New contractor access excludes completed tasks from previous grants. Owners retain the attribution and recorded costs. At upgrade, review existing open assignments. Active assignments carry forward, orphaned open work returns to the owner and completed work from before migration 123 is visible only to users with client-wide access.
4. Under **Costs**, link one of your existing issued invoices by number. Only open and paid invoices in this client's currency qualify. Each invoice belongs to at most one client. Verify the customer, currency and amount first. Service income comes from ordinary Ownvero CRM invoices. There is no software metering or rebilling.
5. To request client approval, use a paid order for that client from **Sales → Orders** and link its invoice. Activate the client. Select **Request approval** for the deliverable, choose the named portal recipient, confirm the address and enter the exact text to share. Check it for confidential information. Issue a portal code from Orders after independently verifying identity. No email is sent. Only the review text, invoice reference, version, feedback and decision are shown in the portal. Project details and internal rates stay private.
6. At `/portal/access` the customer can approve that version or request changes with feedback. A request for changes leaves the task open for a new version. Approval finishes it. **Withdraw** removes a pending version. A refund, revoked or expired entitlement, inactive owner or client leaving Active hides the review. Pausing freezes delivery actions. Restoring Active makes pending reviews available again. The activity panel lists the latest 50 actions.
7. **Agency → Capacity** compares remaining estimated minutes on work due through the next seven calendar days, including overdue work, against owner-configured minutes per person. Logged time covers today and the prior six days. Dates use the database calendar. **Financials** separates currencies and includes archived accounts. Net receipts are payments less refunds, reduced by proportional invoice tax. Gross profit subtracts recorded advertising, other expenses and time costs. Margin divides this result by positive net receipts. Concentration divides each client's net receipts by the owner's total in that currency. Enter expenses net of recoverable tax. These are cash-based management figures. Review statutory accounts separately.
8. **Agency → Social & ads** covers connected active accounts. Recording a Campaign item is a delivery commitment only. Recording an advertising expense is manual. Avoid double-counting costs. Check each provider connection independently.
9. Offboard by finishing work, withdrawing unnecessary pending versions and removing access. Archiving requires no open work, removes staff grants and makes the record read-only. These actions affect the agency records only. Use each client's own administration process for service suspension, migration, transfer or deletion.

The assignment controls govern this agency feature. Other console permissions still apply to employees and contractors. Use customer portal access for external clients. Never grant a console login solely for a customer approval. Review recipients, data retention and access after restoration. Each installation still requires its own database, secrets, storage, domain and backups.

## Engineering and limits

Migration 105 adds client-scoped data. Console endpoints use the existing session and origin checks. The access query requires a current administrator as owner. Every change locks the client and checks the submitted revision. Refresh and review a conflict before trying again. A transaction records the revision and audit action. Invoice and review ownership use composite foreign keys. The portal rechecks the existing member session, order, version and access on each decision.

The implementation covers internal projects grouped by name, one immutable predecessor per item, dated campaign commitments, text approvals, manual expense and labour records and linked invoice receipts. It does not provision remote installations, issue single sign-on grants, move ownership between accounts or replace a client CRM. File approvals, arbitrary questionnaire flows, automated service reporting, forecast modelling, independent financial review and correction workflows for erroneous links or costs remain open. Deliverables require an eligible reviewer before completion. Plan internal work as tasks. Disabled owners require administrator resolution before their records can be managed again.

## Verification

- F02-31, F03-31–33, F02-32 and F02-33 in [the unit suite](../../test/unit/agency.test.ts) cover ownership, assignment, revision conflicts, time, invoice settlement, refunds and portal decisions. F02-34 in [the preview journey](../../test/e2e/preview/o3f-agency.spec.ts) covers creation, reload and phone completion. Refer to the integrated run for actual outcomes.
- [Native PostgreSQL benchmark](evidence/agency/benchmark.json) ran on the isolated agency branch at f96c3dc with the prior 62 migrations and 105. A private AMD64 PostgreSQL 17.12 cluster, shared four-core host and five concurrent loops completed all 100 operations in 7.80 seconds. Owner portfolio p95 was 732.3 ms across 40 reads. Staff portfolio p95 was 58.0 ms, client board 135.1 ms and profile writes 64.2 ms across 20 calls each. It checked 500 local records, 25 contractors, 5,000 tasks, 5,000 time entries, invoices, expenses and expected financial results. It also checked that a contractor could see only the expected 20 clients and nine assigned tasks per client, with no financial summaries.
- This measures application services against one synthetic database. It establishes no capacity for independent deployments, HTTP latency, long-running workloads, WAN switching or external services.

Repeat in a disposable Linux test environment with PostgreSQL 17 on PATH. The private directory protects the trust-authenticated local socket. Keep all other installations stopped or isolated from this shell. Run from a clean terminal without application or engine credentials. Remove the temporary cluster after reviewing the results.

```sh
set -eu
p=$(mktemp -d /tmp/ov-agency.XXXXXXXX)
initdb -D "$p/data" --locale=C --encoding=UTF8 --auth-local=trust --auth-host=reject
pg_ctl -D "$p/data" -o "-k $p -c listen_addresses='' -c shared_buffers=32MB" -l "$p/server.log" -w start
trap 'pg_ctl -D "$p/data" -m fast -w stop' EXIT
createdb -h "$p" agency_bench
export DATABASE_URL="postgresql://$(id -un)@localhost/agency_bench?host=$p"
OWNVERO_CRM_ADMIN_EMAIL=owner@agency.example.test OWNVERO_CRM_ADMIN_PASSWORD="$(openssl rand -hex 32)" npm run migrate
OWNVERO_CRM_AGENCY_BENCH=synthetic node --import tsx scripts/bench-agency.ts
```

## Integrated preview check · 14 December 2026

The [client lifecycle exercise](evidence/v31/agency/result.json) used the application at b7b5a5f with an isolated embedded database. A synthetic lead passed through onboarding, active work, pause, reactivation, offboarding and archive. The service rejected a stale update, premature completion, archiving open work, paused time entry and a change to the archived record. Archival removed membership and retained the financial history. Thirty-five minutes at £60 per hour, £120 of advertising and £15 of expenses with no receipts produced a £170 loss. The contractor’s estimated work exceeded capacity by 30 minutes.

The script used authenticated HTTP requests for record changes and Chromium for mode selection, reload and populated views. It measured document and main-panel overflow and ran axe on nine viewports. All nine reported zero overflow and no violations. This is limited to those states and rules. Portal decisions and payments are separate tests. These screens use synthetic records.

| View | Desktop | Tablet | Phone |
|---|---|---|---|
| Clients | [1,440](evidence/v31/agency/Clients-1440.png) | [820](evidence/v31/agency/Clients-820.png) | [390](evidence/v31/agency/Clients-390.png) |
| Capacity | [1,440](evidence/v31/agency/Capacity-1440.png) | [820](evidence/v31/agency/Capacity-820.png) | [390](evidence/v31/agency/Capacity-390.png) |
| Financials | [1,440](evidence/v31/agency/Financials-1440.png) | [820](evidence/v31/agency/Financials-820.png) | [390](evidence/v31/agency/Financials-390.png) |

For a fresh local preview with no client records, installed development dependencies and Playwright Chromium, run the [check](evidence/v31/agency/journey.mjs) from the repository root. Supply the loopback origin and a new private output directory. For example, use `node --import tsx docs/release/evidence/v31/agency/journey.mjs http://127.0.0.1:3255 /tmp/ownvero-crm-client-trial` if the preview runs on port 3255. The script requires the developer preview with embedded storage.
