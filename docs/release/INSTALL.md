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

Use Docker Engine with BuildKit. Build `app` and `mautic-init` before starting the stack. The Mautic installer, web server, worker and scheduler use one locally patched image. Preserve both the application and contact engine image for rollback.

If interrupted, preserve `.env`. Verify that this is the intended project and inspect `docker compose ps -a`. To resume a new installation run `docker compose config --quiet`, `docker compose build app mautic-init`, then `docker compose up -d --wait --wait-timeout 600`. Do not delete existing project volumes.

Open `http://localhost:3100/setup` and sign in with `OVELIO_ADMIN_EMAIL` and `OVELIO_ADMIN_PASSWORD` from the generated `.env`.
Local email lands in Mailpit at `http://localhost:8025`. Leave outbound providers disabled. Confirm deployment mode and PostgreSQL at `/api/health`. Complete [guided onboarding](ONBOARDING.md).

For a synthetic demo without Compose, use a separate checkout with no environment file or engine variables, Node 22+ and npm. Run `npm ci`, `npm run build` and `OVELIO_DEV_PREVIEW=true npm start -- --hostname 127.0.0.1`. Use the developer button at `http://127.0.0.1:3000/login`. The preview runs embedded PostgreSQL and sample adapters in memory. Never enable this on a customer installation.

For the V3.1 image archives follow [section 8](#8-v31-private-image-evaluation). Both architectures use the same local tag. Load only the image for the host. Compare the application config digest with the [package inventory](V31.md#package-evidence). Do not publish the image to a registry.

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
   docker compose -f compose.yaml -f compose.production.yaml build app mautic-init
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

Keep each backup with its matching `.env` in encrypted storage. [Encrypted backup commands](../../README.md#backup-and-restore). Restore requires a new project name with no containers or project volumes. If interrupted, keep the partial project isolated and retry in a new one. The restore invalidates console and customer sessions, outstanding portal codes, open team invitations, chat visitor tokens, pending OAuth requests and analytics API keys. Reissue these after reviewing access. Existing chat histories remain available to operators. Before enabling traffic or workers, reconcile withdrawals, erasures, role changes, payment receipts and uncertain sends made since the snapshot. Review provider grants, stored connections, public links and webhooks independently. Verify a fresh-project restore locally. [Current evidence](V31.md) identifies rehearsal overrides.

## 6. Upgrades and rollback

These in-place instructions assume that the installation already uses the named Mautic child volumes described in section 5.


Before upgrading, set `REVIEWED_COMMIT` to the full approved revision. Pause all senders, reconcile holds, export newer withdrawals separately and protect the original configuration. Review outbound URL lists and [delivery trust settings](DELIVERY.md). Blank allowlists will block new Mautic destinations and production workflow webhooks. Check existing engine destinations separately. Migrations are forward-only and additive. Each is applied once and checksummed, so an edited migration stops start-up
instead of corrupting data.

```sh
sh deploy/backup.sh /secure/backups/pre-upgrade-$(date +%F)
git fetch origin
git checkout --detach "$REVIEWED_COMMIT"
export OVELIO_COMMIT=$(git rev-parse HEAD)
docker compose -f compose.yaml -f compose.production.yaml build app mautic-init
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

Use a fresh isolated Linux Docker host with an unused Compose project name and sufficient scratch space for the container storage driver. The VFS driver makes full layer copies and can exceed the general disk sizing above. Use a dedicated unprivileged operator account. Keep the browser and development inbox bound to loopback. Do not use customer data, public DNS, production keys or an external SMTP route.

Install Python 3, GNU coreutils including `sha256sum`, OpenSSL and the Docker Compose plugin. Allow room for an additional private copy of the image tar in `/tmp`. Use a trusted login shell with the correct HOME and PATH. Docker access grants extensive control over this host. Unset `DOCKER_CONTEXT`, `DOCKER_CONFIG`, `COMPOSE_FILE`, `COMPOSE_PROFILES` and `SMTP_RELAY_HOST`. Select a local Docker context or explicitly set `DOCKER_HOST` to the absolute Unix socket address for this installation. The socket file must exist and cannot itself be a symbolic link. Keep this host exclusive to the installer until setup finishes. Check that TCP ports 3100 and 8025 are free.

The helper passes only HOME, PATH and the selected Unix socket to Docker. Compose uses the extracted `compose.yaml` and the newly generated `.env`. Shell exports for ports, provider credentials, application settings and project name are ignored. Start follow-up inspections from the same directory and local daemon in a clean shell without application or Compose overrides.

1. Obtain the source archive, matching application image tar for the daemon architecture, the checksums and release record through a trusted private channel. Authenticate their origin separately. Keep a copy of the record off the host. Verify each file in the delivery directory with `sha256sum -c SHA256SUMS` when using the complete set. The source archive contains the Compose file, proxy, scripts and documentation. The image tar contains the application and commands for the worker, gateway to SMTP and migrator. Seven upstream images are fetched by digest. BuildKit derives the shared Mautic image locally from the pinned upstream base. Allow HTTPS access to deb.debian.org and snapshot.debian.org for the four [checksum-locked Apache packages](../../distribution/mautic/apache2.sha256). The installer verifies the files before installing them. A failed build stops startup. This is an online installation.
2. Extract the source archive into an empty directory. From its root run `sh distribution/install-local.sh ../ovelio-3.1.0-internal.1-linux-amd64.tar RUNTIME_GIT_SHA` using the full **runtime** revision from the release record. Use the arm64 archive only for a native qualification exercise. The helper refuses an existing environment file, application tag or local Mautic tag. It selects the [AMD64](evidence/v31/assembled-amd64.json) or [ARM64](evidence/v31/assembled-arm64.json) record from the authenticated source package. Before creating `.env` or loading any Docker image it checks the release tag, daemon platform, runtime revision, file size and SHA-256 of a private copy. Only those checked bytes can reach Docker. A different archive, including one with extra tags, fails this check. The helper checks project labels and generated container, network and volume names for collisions. After loading it requires the image ID to match the recorded application configuration or manifest digest, then checks platform, runtime user and revision before starting any service. An interrupted run can leave a private credential file, loaded image or partially started project. Inspect the cause and preserve the project. Do not start over on top of a failed installation.
3. Inspect `docker compose --env-file .env -f compose.yaml ps --all` and `curl -fsS http://localhost:3100/api/health`. Check the revision, production storage and all engine health states. At /setup use the generated administrator email and password in .env. Confirm local delivery in Mailpit on port 8025. Check the [acceptance plan](ACCEPTANCE-31.md) before granting any access.
4. For a source build use the original `sh deploy/install.sh` from a Git checkout of the **runtime** revision. The Dockerfile uses a separate build stage. A different build produces different image hashes. Rescan before considering it for use.

Run `sh distribution/test-preflight.sh` to check refusal paths with test data. To check a delivery without contacting Docker, run `sh distribution/test-preflight.sh IMAGE.tar amd64 RUNTIME_GIT_SHA` from the extracted source directory. Substitute `arm64` for that target. This optional exercise verifies the supplied bytes and revision against the release record. The Docker CLI, image inspection and startup are simulated in a temporary directory. Real image loading, service readiness and native installation still require separate qualification. Hold commercial distribution until the [decision register](V31.md) clears the engineering and independent gates.
