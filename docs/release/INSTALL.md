# Installing the OVELIO V3 evaluation build

Stable distribution is on hold. Use a disposable, private test host. Each customer installation is one Docker Compose project with its own
PostgreSQL database, engines, worker, SMTP policy gateway, media volume and generated credentials. There is no licence
server and no vendor-controlled service in the runtime path: an installation keeps working without network access to
the vendor.

## 1. Requirements

| Item | Minimum | Recommended for a production team |
| --- | --- | --- |
| Host | Linux x86-64 VM or server with Docker Engine and the Compose v2 plugin (v2.24.4+), OpenSSL | Same, dedicated to one customer |
| CPU / memory | 2 vCPU / 6 GB RAM (the three engines, two MariaDB/PostgreSQL engine databases and OVELIO) | 4 vCPU / 8–16 GB RAM |
| Disk | 30 GB SSD | 80 GB+ SSD, plus off-host encrypted backup storage |
| Network | Inbound 80/443 for a public install; outbound SMTP relay (587 or 465) and HTTPS to configured providers | Static IP, DNS name, reverse DNS matching the sending domain |
| Email | Any authenticated SMTP relay (provider credentials, verified From domain with SPF, DKIM, DMARC) | A dedicated sending subdomain |

[Operations](OPERATIONS.md) has measured database sizing and the services in the stack.

## 2. Evaluate locally

```sh
git clone --branch codex/ovelio-v3.1-completion-20261214 https://github.com/Ownvero/OVELIO.git
cd OVELIO
sh deploy/install.sh
```

From the extracted source archive, run only the last command. A checkout supplies a commit ID automatically. Set `OVELIO_COMMIT` to the published source revision if using an archive. The script checks the local daemon, refuses an existing environment and checks project volumes before building. Use a dedicated project name and a clean shell without SMTP or Compose overrides. Verify disk headroom including layer copies and a second restore project. The VFS driver exhausted a 32 GB filesystem during a parallel rehearsal. Prefer overlay storage with substantial free space.

If interrupted, preserve `.env`. Verify that this is the intended project and inspect `docker compose ps -a`. To resume a new installation run `docker compose config --quiet`, `docker compose build app`, then `docker compose up -d --wait --wait-timeout 600`. Do not delete existing project volumes.

Open `http://localhost:3100/setup` and sign in with `OVELIO_ADMIN_EMAIL` and `OVELIO_ADMIN_PASSWORD` from the generated `.env`.
Local email lands in Mailpit at `http://localhost:8025`. Leave outbound providers disabled. Confirm deployment mode and PostgreSQL at `/api/health`. Complete [guided onboarding](ONBOARDING.md).

For a synthetic demo without Compose, use a separate checkout with no environment file or engine variables, Node 22+ and npm. Run `npm ci`, `npm run build` and `OVELIO_DEV_PREVIEW=true npm start -- --hostname 127.0.0.1`. Use the developer button at `http://127.0.0.1:3000/login`. The preview runs embedded PostgreSQL and sample adapters in memory. Never enable this on a customer installation.

The local evaluation archives contain a Docker-compatible manifest. To inspect one privately, verify its SHA-256 and use `docker load -i ovelio-linux-amd64.oci.tar` on AMD64. The tag is `ovelio-review:3-amd64`. Verify the config ID against [the package inventory](evidence/completion/app-pins.txt). The standard source installer builds its own image. An independent Dockerfile rebuild will have its own digest and must be scanned. No registry publication is authorised.

## 3. Production configuration after release approval (HTTPS)

1. Point a DNS name at the server and allow inbound 80/443.
2. `sh deploy/init-env.sh`, then edit `.env`: set `OVELIO_HOST`, `APP_ORIGIN=https://<host>`, the `SMTP_RELAY_*`,
   `SMTP_FROM_EMAIL`, `SMTP_DKIM_SELECTOR` and `SMTP_VERIFIED_DOMAIN` settings (see the README's Production table).
3. Optional integrations, each switched on only by its own settings: Auth0 sign-in, Google/Microsoft mailboxes and
   calendars (OAuth clients), Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), SMS and WhatsApp providers (in
   Settings, see the README).
4. Build and start:

   ```sh
   export OVELIO_COMMIT=$(git rev-parse HEAD)
   docker compose -f compose.yaml -f compose.production.yaml build app
   docker compose -f compose.yaml -f compose.production.yaml up -d --wait --wait-timeout 420
   ```

5. Verify: `curl -s https://<host>/api/health` reports `status`, the exact `commit`, the runtime `mode` (must be
   `deployment`) and `storage` (must be `postgresql`). Then in Settings check engine connections, the DNS check for the
   sending domain, and send a test email to a seed inbox.

Caddy obtains and renews certificates automatically. Engine admin interfaces, databases and the SMTP policy listener
have no published ports.

## 4. Several customers on one host

Every customer gets a separate Compose project, port pair and generated `.env`; data, credentials and volumes are not
shared. The isolation check is configured in CI. Record a fresh result on each candidate before relying on client isolation.

```sh
OVELIO_PORT=3101 MAILPIT_PORT=8026 sh deploy/init-env.sh .env.client2
docker compose --env-file .env.client2 -p ovelio-client2 up -d --wait --wait-timeout 420
```

## 5. Backups and restore

**Before removing or recreating an older Mautic web container**, use the V3.1 backup scripts from the original project directory. Mautic 7.2.2 declares volumes for `docroot/media/files` and `docroot/media/images`. Earlier Compose files named only the parent directory, so an older archive can omit actual uploads. The revised backup reads the web container's mounts while writers are stopped. Keep the source installation and original volumes intact until a restore has been checked. If the web container has already been removed, preserve the remaining volumes for manual recovery.

For the first migration to named child volumes, take a fresh snapshot with the new scripts before any `compose up`, restore to a fresh project, verify known attachments and images in both directories, then switch traffic. Stop the old senders before enabling the new ones. Do not apply the ordinary in-place upgrade to an installation using anonymous child volumes.


```sh
sh deploy/backup.sh /secure/backups/ovelio-$(date +%F)
COMPOSE_PROJECT_NAME=ovelio-restored sh deploy/restore.sh /secure/backups/ovelio-YYYY-MM-DD
docker compose -p ovelio-restored up -d --wait --wait-timeout 420
```

Keep each backup with its matching `.env` in encrypted storage. [Encrypted backup commands](../../README.md#backup-and-restore). Restore requires a new project name with no containers or project volumes. If interrupted, keep the partial project isolated and retry in a new one. The restore invalidates console and customer sessions, outstanding portal codes, open team invitations, chat visitor tokens, pending OAuth requests and analytics API keys. Reissue these after reviewing access. Existing chat histories remain available to operators. Before enabling traffic or workers, reconcile withdrawals, erasures, role changes, payment receipts and uncertain sends made since the snapshot. Review provider grants, stored connections, public links and webhooks independently. Verify a fresh-project restore locally. [Current evidence](evidence/completion/README.md) identifies rehearsal overrides.

## 6. Upgrades and rollback

These in-place instructions assume that the installation already uses the named Mautic child volumes described in section 5.


Before upgrading, set `REVIEWED_COMMIT` to the full approved revision. Pause all senders, reconcile holds, export newer withdrawals separately and protect the original configuration. Review outbound URL lists and [delivery trust settings](DELIVERY.md). Blank allowlists will block new Mautic destinations and production workflow webhooks. Check existing engine destinations separately. Migrations are forward-only and additive. Each is applied once and checksummed, so an edited migration stops start-up
instead of corrupting data.

```sh
sh deploy/backup.sh /secure/backups/pre-upgrade-$(date +%F)
git fetch origin
git checkout --detach "$REVIEWED_COMMIT"
export OVELIO_COMMIT=$(git rev-parse HEAD)
docker compose -f compose.yaml -f compose.production.yaml build app
docker compose -f compose.yaml -f compose.production.yaml up -d --wait --wait-timeout 420
curl -s https://<host>/api/health
```

To roll back, check out the previous tag and restore the pre-upgrade backup into a fresh project (section 5), then
switch DNS or the Compose project name back. Do not run an older build against a database migrated by a newer one.

## 7. Hosted preview on Vercel

Vercel can host the developer preview (labelled sample data on an embedded or Neon/Vercel PostgreSQL). It cannot run
the worker, the SMTP gateway, queues or the engines, so it is never a production installation. `/api/health` reports
`mode: developer_preview` there.

## 8. V3.1 private image evaluation

Use a fresh isolated Linux Docker host with an empty project name and sufficient scratch space for the container storage driver. The VFS driver makes full layer copies and can exceed the general disk sizing above. Use a dedicated unprivileged operator account. Keep the browser and development inbox bound to loopback. Do not use customer data, public DNS, production keys or an external SMTP route.

1. Obtain the source archive, matching application image tar for the daemon architecture, the checksums and release record through a trusted private channel. Authenticate their origin separately. Keep a copy of the record off the host. Verify each file in the delivery directory with `sha256sum -c SHA256SUMS` when using the complete set. The source archive contains the Compose file, proxy, scripts and documentation. The image tar contains the application and commands for the worker, gateway to SMTP and migrator. The seven upstream images are fetched by digest from their registries. This is an online installation.
2. Extract the source archive into an empty directory. From its root run `sh distribution/install-local.sh ../ovelio-3.1.0-internal.1-linux-amd64.tar RUNTIME_GIT_SHA` using the full **runtime** revision from the release record. Use the arm64 archive only for a native qualification exercise. The helper rejects a populated environment, an existing image tag and a platform or revision mismatch. It leaves generated credentials in a private file if setup fails. Inspect the cause and preserve the project. Do not start over on top of a failed installation.
3. Inspect `docker compose ps --all` and `curl -fsS http://localhost:3100/api/health`. Check the revision, production storage and all engine health states. At /setup use the generated administrator email and password in .env. Confirm local delivery in Mailpit on port 8025. Check the [acceptance plan](ACCEPTANCE-31.md) before granting any access.
4. For a source build use the original `sh deploy/install.sh` from a Git checkout of the **runtime** revision. The Dockerfile uses a separate build stage. A different build produces different image hashes. Rescan before considering it for use.

The installation helper has a local preflight test. Successful preflight alone gives no assurance of a clean native installation. Hold commercial distribution until the [decision register](V31.md) clears the engineering and independent gates.
