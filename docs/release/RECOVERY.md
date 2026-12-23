# Operator runbook · V3.1 engineering evaluation

**Before stopping or recreating an older Mautic container**, [preserve the nested media](INSTALL.md#5-backups-and-restore). Its uploads may live in anonymous volumes. Keep the original container and volumes until the independent copy is verified. Follow [the current decision](V31.md) and [the restored access checklist](#v31-authority-after-a-restore). Use these steps on disposable test projects while release is on hold.

## Precautions

[The rehearsal](evidence/completion/README.md) needed additional disk space on Docker VFS. Budget for old and new images, writable layers, all four databases, engine volume copies and decrypted scratch space simultaneously. Check the result of automatic restart and verify every service, even after the archive verifies. The default restore refuses a populated destination. If interrupted, keep the partially restored project isolated, record completed stages and restore to a separate fresh project. Never bypass the non-empty database checks for a normal restore.

A restored workspace invalidates console sessions, unredeemed invitations and portal credentials where those tables exist. Check the restored grant history and reissue access only after identity verification. Reconcile withdrawals, refunds, provider deliveries and membership changes recorded since the snapshot before connecting outbound services. Verify each installation separately.


Use an isolated host and synthetic accounts for rehearsal. Review the [release gates](V31.md) before choosing an image. One Compose project, its keys, networks, database volumes and engine files belong to one installation. Never import a customer database into another customer’s project.

## Install and identify

Use Docker Engine, Compose v2.24.4 or later, Git and OpenSSL. For encrypted snapshots install [age](https://github.com/FiloSottile/age) separately. Start from a clean checkout on the desired commit. The run below builds the application at the packaged runtime revision. A source build creates its own image identity and requires a fresh scan. To load the supplied image, use [the archive procedure](INSTALL.md#8-v31-private-image-evaluation) instead. Preserve verified image digests and the old image in your private registry or offline image store.

```sh
git clone --branch codex/ovelio-v3.1-completion-20261214 https://github.com/Ownvero/Ownvero-CRM.git
cd Ownvero CRM
git switch --detach b7b5a5f38831e62ca6605a97824dcce048a8ba41
export COMPOSE_PROJECT_NAME=ownvero-crm-trial
export OWNVERO_CRM_COMMIT="$(git rev-parse HEAD)"
sh deploy/init-env.sh
chmod 600 .env
docker compose config --quiet
docker compose build app
docker compose up -d --wait --wait-timeout 600
docker compose ps --all
curl -fsS http://localhost:3100/api/health
```

Expect ready, the selected commit, deployment mode and postgresql storage. Check one-shot initialisers and migrate have exited successfully. Use the generated administrator credentials on localhost:3100. Visit /setup, save the workspace profile, set sender details and roles, and check engine connections. Validate a contact, a form submission, a task and a sample message to Mailpit on localhost:8025. Keep the local sink in place until sender identity, consent, unsubscribe and provider delivery have been reviewed. The [README](../../README.md#production) documents DNS, TLS, authentication, relay and optional provider configuration. Use the same Compose files throughout a rehearsal. A production configuration requires `COMPOSE_FILE=compose.yaml:compose.production.yaml` on Unix. Keep preview and developer login flags unset.

## Back up before a change

1. Record the installed SHA and project, image IDs, engine versions and migration ledger. Put the site into maintenance, drain writes and quiesce jobs. The helper stops running writers and **starts them again on exit**. Keep traffic and scheduled delivery isolated until the upgrade is accepted.
2. Protect a copy of the exact configuration outside the checkout. Include database secrets, mailbox encryption material, contact HMAC key, SMTP configuration and operator-supplied files. Inventory reverse proxy and DNS configuration separately. The seven payloads cover four databases and three engine file archives. They exclude .env, images, the test mail sink and external services.
3. Create a private key once on a secure operator machine with `age-keygen -o /secure/offline/identity`. Transfer its public recipient to the backup host. Keep identities out of the snapshot directory. Encrypt on a private scratch volume with enough free space for plaintext staging and ciphertext. Retain a trusted manifest of source identity, time and release. Restrict permissions. Check for scratch files after interruptions.

```sh
umask 077
export TMPDIR=/secure/scratch
snapshot=/secure/backups/ownvero-crm-pre-upgrade-001
sh deploy/encrypted-backup.sh backup "$snapshot" "$RECIPIENT"
sh deploy/encrypted-backup.sh verify "$snapshot" /secure/offline/identity
```

For an installed V2 checkout, use `sh deploy/backup.sh /secure/scratch/v2-copy` there. In the candidate checkout use `sh deploy/encrypted-backup.sh seal "$snapshot" "$RECIPIENT" /secure/scratch/v2-copy` followed by verify. Sealing leaves the original plaintext intact. Retain a verified off-host copy and perform an isolated restore before proceeding. Treat archives as trusted input only.

## Upgrade and verify

These in-place steps assume named Mautic child volumes. For any other layout, preserve the current installation and [rehearse recovery in a new project](INSTALL.md#5-backups-and-restore) first. Preserve the previous checkout with its matching image and credentials. Stop the old project with `docker compose down` after taking a verified backup. Keep all volumes. In the new checkout provide the original .env securely and export the **same** project name. Set OWNVERO_CRM_COMMIT from the selected checkout, run config validation, build app and bring up the stack as above. The migration service checks applied hashes and adds pending migrations. Expect 75 entries including the 13 additions from 100 through 117 when starting at the recovered 62-migration baseline. Never edit the ledger to bypass a mismatch.

```sh
docker compose logs --tail 100 migrate
docker compose exec -T ownvero-crm-db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT name FROM schema_migrations ORDER BY name"'
docker compose restart app worker
curl --retry 30 --retry-delay 2 --retry-all-errors -fsS http://localhost:3100/api/health
```

Check login, prior roles, private mailbox visibility, contacts, campaign and workflow status, uploaded asset type, published URLs, analytics history, queues and suppressions again after restart. Keep diagnostics private and redact identifiers and secrets. Do not run the integration suite against customer data.

## Failed upgrade or rollback

Stop ingress, outbound networking, webhooks and job processing. Preserve the failed state separately. A failed migration rolls back its own transaction. Earlier successful migrations can remain. Check logs, checksums, disk and permissions before retrying. Never point the old application at a partially upgraded database. Restore the **old snapshot, matching credentials and old image** into a fresh, unused project. Subsequent writes require a reconciliation plan. Real mail and charges cannot be undone by restoring a database.

Run the following from the checkout that contains the encrypted helper. Provide the old environment privately to both checkouts. The absolute Compose file selects the old service definitions. For a production configuration include both absolute Compose paths. Keep all new listeners isolated and stop conflicting listeners first.

```sh
export COMPOSE_PROJECT_NAME=ownvero-crm-recovery-001
export COMPOSE_FILE=/secure/previous/compose.yaml
export OWNVERO_CRM_COMMIT="$(git -C /secure/previous rev-parse HEAD)"
sh deploy/encrypted-backup.sh restore "$snapshot" /secure/offline/identity
cd /secure/previous
docker compose up -d --wait --wait-timeout 600
docker compose ps --all
curl -fsS http://localhost:3100/api/health
```

Restore refuses populated databases and clears stored Ownvero CRM sessions. Check the old SHA, sign in afresh and repeat the record and role checks. Verify pending retries against provider logs and reapply any opt-outs or erasure requests since the backup before resuming work. Keep the failed project offline for investigation. Switch traffic only after acceptance and explicit owner approval.

## V3.1 authority after a restore

Before recreating an **older Mautic web container**, preserve its nested files and images mounts using [the current backup procedure](INSTALL.md#5-backups-and-restore). Retain the original host and volumes. A historical parent-only tar may be missing uploads. Verify representative bytes, permissions, counts and thumbnails on the new host while isolated.

Run the restore offline. The [authority cleanup](../../deploy/revoke-restored-access.sql) expires console and visitor sessions, mailbox OAuth requests, analytics API keys, unused invitations and portal access. It removes department delegation and agency member grants, withdraws pending portal approvals, cancels approved Page posts, invalidates pending Ownvero Rank grants, disconnects provider inbox secrets and stops unsubmitted sample remainders. Reconcile ambiguous reservations and any already-scheduled messages **at the engines and providers**. Stopping a local remainder does not recall its sample.

Check current owners, administrators, employment, access, subscriptions, withdrawals, pending jobs, versions and contract state against evidence newer than the backup. Rotate installation secrets and external tokens through the documented account procedures. Preserve old decryption keys in protected storage until all required data has been re-encrypted. Reconnect providers and issue replacement credentials only after verification. Test that stale access is refused before reopening network paths or starting delivery. Do not restore a database into an unrelated client project.
