# Operating Ownvero CRM V3

Use [installation and upgrade](INSTALL.md), [imports](IMPORTS.md), [delivery](DELIVERY.md), [orders](ORDERS.md) and [disaster recovery](RECOVERY.md) together. Avoid enabling external senders, callbacks or live payments during evaluation.

## Client accounts and access

1. Provision a separate project, hostname, engine accounts, secrets, volumes, backups and storage for each client. Use separate hosts or browser profiles. Cookies are scoped to hosts and paths, so ports alone cannot isolate sign-ins. A saved link has no authority to provision, suspend, transfer or erase a client.
2. In **Settings → Workspaces → Client links**, enter the HTTPS origin only. Links are personal to the administrator. Validate the hostname before signing in at the destination. Removing the shortcut has no effect on remote access.
3. In **Invitations**, choose analyst or marketer. Pass the one-time code privately after verifying identity. It expires after 24 hours. Use **Use an invitation** at the destination login. Revoke unused invitations and disable accounts in Team when access ends. Role changes revoke prior sessions. Review separate provider grants as well.
4. In **Pipeline snapshots**, export one pipeline, inspect the JSON for confidential names, then paste it into the target installation and review the proposed stages. Confirm only after checking currency and required fields. Conflicting names require manual resolution. Identical configuration is safe to repeat. Records, credentials, settings, forms, sites and automations do not transfer.
5. Before restoring service after a rollback, quarantine outbound network traffic, compare post-snapshot consent withdrawals, erasures, provider receipts and payment events, and invalidate any recent grants. Restore removes console sessions and clears invitation and portal credentials. Test login and isolation before re-enabling the worker.

## Daily checks

Check the commit, mode and storage from `/api/health`. Inspect Settings connection health and worker status, delivery holds, scheduler lag and dead jobs. Check queue age as well as counts. A complete directory reconciliation pass rests for five minutes before cycling again. Explicit sync work and suppression polling have independent schedules. Treat unknown relay or checkout outcomes as unresolved until independently reconciled. Review successful and refused privileged changes against the audit trail. Back up before changing versions or identity keys.

## Network boundaries

Set `OWNVERO_CRM_WEBHOOK_ORIGINS` to approved HTTPS origins for workflow POSTs. Use `OWNVERO_CRM_MAUTIC_ASSETS` and `OWNVERO_CRM_MAUTIC_HOOKS` for distinct comma-separated, canonical, complete HTTPS targets without query strings, fragments or credentials. Only approve destinations with controlled DNS and no redirects. Removing a destination from configuration does not deactivate an existing hook inside the engine. Disable those hooks directly before rotating destinations. Restrict outbound access to trusted networks and endpoints independently of application checks.

## Services in one installation

| Service | Role | State |
| --- | --- | --- |
| `gateway` (Caddy 2.11.9) | HTTPS, routing of public paths, the only published ports | certificates volume |
| `app` (Next.js) | Console, console API, public pages, forms, booking, proposals, payments, webhooks | stateless |
| `worker` | Platform jobs: workflows, sequences, reminders, calendar and mailbox sync, engine sync, suppressions | stateless |
| `migrate` | Applies checksummed migrations once at start-up, creates the first administrator | none |
| `smtp-policy` | Consent and suppression check before relaying any email to the provider | none |
| `ownvero-crm-db` (PostgreSQL 17.12) | Ownvero CRM records: CRM, sales, revenue, designs, pages, flows, events, audit, media index | `ownvero-crm-data` |
| `mautic` + `mautic-cron` + `mautic-worker` + `mautic-db` (Mautic 7.2.4 and MariaDB 11.8.10) | Contact/company master, segments, scoring | volumes |
| `listmonk` + `listmonk-db` (Listmonk 6.2.0) | Newsletter delivery, bounces, archives | volumes |
| `umami` + `umami-db` (Umami 3.5.1) | Website analytics collection | volume |
| `mailpit` (1.35.1) | Development inbox (local profile only) | volume |

The engines' admin interfaces are not exposed; Ownvero CRM talks to them through authenticated server-side adapters.

## Sizing

Measured Ownvero CRM database growth: 50,000 deals, 2,000,000 events, 300,000 activities and 60,000 tasks use about 706 MB
(560 MB of it events). Plan roughly 300 bytes per recorded event and keep at least three times the database size free
for backups and maintenance. [Performance evidence](PERFORMANCE.md) lists measured latency and throughput.

| Team size (guide) | VM | Disk | Notes |
| --- | --- | --- | --- |
| Evaluation, up to 5 users | 2 vCPU / 6 GB | 30 GB | Everything on one host |
| 5–50 users, up to ~5 M events | 4 vCPU / 8–16 GB | 80 GB SSD | Default Compose stack |
| Larger | 8 vCPU / 32 GB, or managed PostgreSQL for `ownvero-crm-db` | 200 GB+ | Point `DATABASE_URL` at the managed database; keep the worker on a host, not serverless |

## Operating cost model

Ownvero CRM has no per-seat or per-contact runtime fee and no licence server. An operator's recurring costs are:

| Cost | Driver | How to estimate |
| --- | --- | --- |
| Compute | One VM per customer installation (table above) | Provider's monthly price for that VM class |
| Storage and backups | Database + media volumes, plus encrypted off-host backup copies (daily, 30-day retention ≈ 30× the compressed backup) | Provider's per-GB storage price |
| Email delivery | Messages relayed through the customer's SMTP provider | Provider's per-thousand price × monthly sends |
| Optional providers | Stripe card fees, Twilio SMS / Meta WhatsApp conversation fees, Google/Microsoft workspace plans | Those providers' published tariffs for the customer's country |
| Support time | Upgrades (one command plus a backup), backup checks, DNS/sender reputation | Operator's own rate |

Prices vary by provider and region, so this document does not quote them.

## Monitoring and routine tasks

- `GET /api/health` → `status`, `commit`, `mode`, `storage`; Compose health checks gate start-up of every service.
- `docker compose ps --all` shows unhealthy services; `docker compose logs worker` shows job failures (they are also
  visible to users as notifications and in workflow run logs).
- Daily: `sh deploy/backup.sh <dir>` to encrypted storage, keeping the matching `.env`. Rehearse a restore quarterly
  (the restore path runs in CI on every push).
- Upgrades and rollback: [Installation guide §6](INSTALL.md#6-upgrades-and-rollback).

## Licence obligations (summary — read [NOTICE.md](../../NOTICE.md))

- Mautic (GPL-3.0-or-later) and Listmonk (AGPL-3.0-only) run as separate, unmodified upstream images reached over HTTP.
  Whoever distributes those images must offer their corresponding source; Listmonk's AGPL also requires a source offer
  to network users if you modify it. Ownvero CRM never copies their code.
- Umami (MIT): keep its copyright and permission notice.
- Keep package notices and review the actual licence inventory, including transitive and embedded dependencies. `npm sbom --omit=dev --sbom-format spdx` produces the runtime inventory for a release.
- The terms on which Ownvero CRM's own code is sold (for example a perpetual licence per installation) are set by its owner.
  Nothing in the runtime checks a licence, phones home or depends on vendor infrastructure.
