# Installing Ownvero CRM V3.1 for private evaluation

Stable distribution is on hold. Use a disposable, private test host. Each customer installation is one Docker Compose project with its own
PostgreSQL database, engines, worker, SMTP policy gateway, media volume and generated credentials. The running stack needs no vendor licence server. Initial installation requires network access to the image registries and Debian package archives.

## 1. Requirements

| Item | Minimum | Recommended for a production team |
| --- | --- | --- |
| Host | Linux x86-64 VM or server with Docker Engine with BuildKit and the Compose v2 plugin (v2.24.4+), OpenSSL | Same, dedicated to one customer |
| CPU / memory | 2 vCPU / 6 GB RAM (the three engines, two MariaDB/PostgreSQL engine databases and Ownvero CRM) | 4 vCPU / 8–16 GB RAM |
| Disk | 30 GB SSD | 80 GB+ SSD, plus off-host encrypted backup storage |
| Network | Inbound 80/443 for a public install; outbound SMTP relay (587 or 465) and HTTPS to configured providers | Static IP, DNS name, reverse DNS matching the sending domain |
| Email | Any authenticated SMTP relay (provider credentials, verified From domain with SPF, DKIM, DMARC) | A dedicated sending subdomain |

[Operations](OPERATIONS.md) has measured database sizing and the services in the stack.

## 2. Evaluate locally

```sh
git clone --branch codex/ovelio-v3.1-completion-20261214 https://github.com/Ownvero/Ownvero-CRM.git
cd Ownvero CRM
sh deploy/install.sh
```

From the extracted source archive, run only the last command. A checkout supplies a commit ID automatically. Set `OWNVERO_CRM_COMMIT` to the published source revision if using an archive. The script checks the local daemon, refuses an existing environment and checks project volumes before building. Use a dedicated project name and a clean shell without SMTP or Compose overrides. Verify disk headroom including layer copies and a second restore project. The VFS driver exhausted a 32 GB filesystem during a parallel rehearsal. Prefer overlay storage with substantial free space.

The source installer builds `app` and `mautic-init` before starting the stack. The Mautic installer, web server, worker and scheduler share one [locally patched image](../../Dockerfile.mautic). Allow HTTPS access to Docker Hub, the npm registry, `deb.debian.org` and `snapshot.debian.org`. Preserve both local images with the matching source revision and backup for rollback.

If interrupted, preserve `.env`. Verify that this is the intended project and inspect `docker compose ps -a`. To resume a new installation run `docker compose config --quiet`, `docker compose build app mautic-init`, then `docker compose up -d --wait --wait-timeout 600`. Do not delete existing project volumes.

Open `http://localhost:3100/setup` and sign in with `OWNVERO_CRM_ADMIN_EMAIL` and `OWNVERO_CRM_ADMIN_PASSWORD` from the generated `.env`.
Local email lands in Mailpit at `http://localhost:8025`. Leave outbound providers disabled. Confirm deployment mode and PostgreSQL at `/api/health`. Complete [guided onboarding](ONBOARDING.md).

For a synthetic demo without Compose, use a separate checkout with no environment file or engine variables, Node 22+ and npm. Run `npm ci`, `npm run build` and `OWNVERO_CRM_DEV_PREVIEW=true npm start -- --hostname 127.0.0.1`. Use the developer button at `http://127.0.0.1:3000/login`. The preview runs embedded PostgreSQL and sample adapters in memory. Never enable this on a customer installation.

For the V3.1 image archives follow [section 8](#8-v31-private-image-evaluation). Both architectures use the same local tag. Load only the image for the host. Compare the application config digest with the platform record in the authenticated source archive. Do not publish the image to a registry.

## 3. Production configuration after release approval (HTTPS)

1. Point a DNS name at the server and allow inbound 80/443.
2. `sh deploy/init-env.sh`, then edit `.env`: set `OWNVERO_CRM_HOST`, `APP_ORIGIN=https://<host>`, the `SMTP_RELAY_*`,
   `SMTP_FROM_EMAIL`, `SMTP_DKIM_SELECTOR` and `SMTP_VERIFIED_DOMAIN` settings (see the README's Production table).
3. Optional integrations, each switched on only by its own settings: Auth0 sign-in, Google/Microsoft mailboxes and
   calendars (OAuth clients), Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), SMS and WhatsApp providers (in
   Settings, see the README).
4. Build and start:

   ```sh
   export OWNVERO_CRM_COMMIT=$(git rev-parse HEAD)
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
OWNVERO_CRM_PORT=3101 MAILPIT_PORT=8026 sh deploy/init-env.sh .env.client2
docker compose --env-file .env.client2 -p ownvero-crm-client2 up -d --wait --wait-timeout 420
```

## 5. Backups and restore

**Before removing or recreating an older Mautic web container**, use the V3.1 backup scripts from the original project directory. Mautic 7.2.2 and 7.2.4 declare volumes for `docroot/media/files` and `docroot/media/images`. Earlier Compose files named only the parent directory, so an older archive can omit actual uploads. The revised backup reads the web container's mounts while writers are stopped. Keep the source installation and original volumes intact until a restore has been checked. If the web container has already been removed, preserve the remaining volumes for manual recovery.

For the first migration to named child volumes, take a fresh snapshot with the new scripts before any `compose up`, restore to a fresh project, verify known attachments and images in both directories, then switch traffic. Stop the old senders before enabling the new ones. Do not apply the ordinary in-place upgrade to an installation using anonymous child volumes.


```sh
sh deploy/backup.sh /secure/backups/ownvero-crm-$(date +%F)
COMPOSE_PROJECT_NAME=ownvero-crm-restored sh deploy/restore.sh /secure/backups/ownvero-crm-YYYY-MM-DD
docker compose -p ownvero-crm-restored up -d --wait --wait-timeout 420
```

Keep each backup with its matching `.env` in encrypted storage. [Encrypted backup commands](../../README.md#backup-and-restore). Restore requires a new project name with no containers or project volumes. If interrupted, keep the partial project isolated and retry in a new one. The restore invalidates console and customer sessions, outstanding portal codes, open team invitations, chat visitor tokens, pending OAuth requests and analytics API keys. Reissue these after reviewing access. Existing chat histories remain available to operators. Before enabling traffic or workers, reconcile withdrawals, erasures, role changes, payment receipts and uncertain sends made since the snapshot. Review provider grants, stored connections, public links and webhooks independently. Verify a fresh-project restore locally. [Current evidence](REMEDIATION.md) identifies rehearsal overrides.

## 6. Upgrades and rollback

These in-place instructions assume that the installation already uses the named Mautic child volumes described in section 5. Review the [service changes](evidence/v31/remediation/UPDATES.md) before replacing the database images. For a PostgreSQL 17.9 upgrade, check the 17.11 and 17.12 cleanup and index repair guidance on all three PostgreSQL services. Take a new full backup after the upgrade. Confirm Mautic role grants and point insight category integrity on the restored copy.


Before upgrading, set `REVIEWED_COMMIT` to the full approved revision. Pause all senders, reconcile holds, export newer withdrawals separately and protect the original configuration. Review outbound URL lists and [delivery trust settings](DELIVERY.md). Blank allowlists will block new Mautic destinations and production workflow webhooks. Check existing engine destinations separately. Migrations are forward-only and additive. Each is applied once and checksummed, so an edited migration stops start-up
instead of corrupting data.

```sh
sh deploy/backup.sh /secure/backups/pre-upgrade-$(date +%F)
git fetch origin
git checkout --detach "$REVIEWED_COMMIT"
export OWNVERO_CRM_COMMIT=$(git rev-parse HEAD)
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

**Use a disposable, isolated Linux host with synthetic data.** Keep the console and Mailpit on loopback. Leave external SMTP, public DNS, production credentials and provider connections disabled. Use the kit only for a fresh installation. Follow sections 5 and 6 for existing projects.

### Prepare the host

- Install Docker Engine with BuildKit, Compose v2.24.4 or newer, OpenSSL, Python 3, GNU tar and GNU coreutils. Allow space for the extracted kit, a private copy of the image tar in the temporary directory, image layers, volumes and a separate restore project. The VFS storage driver can exceed the general disk sizing above.
- Use a dedicated operator account, trusted HOME and PATH, and a local Linux AMD64 or ARM64 Docker daemon. Docker access grants extensive host control. Select a local context or set `DOCKER_HOST` to an absolute Unix socket address. The socket must exist and cannot be a symbolic link. Unset `DOCKER_CONTEXT`, `DOCKER_CONFIG`, `COMPOSE_FILE`, `COMPOSE_PROFILES` and `SMTP_RELAY_HOST`. Keep the daemon exclusive to the installer and leave ports 3100 and 8025 free.
- **This is an online installation.** The supplied application tar also powers migration, worker and SMTP policy services. Compose and BuildKit retrieve seven upstream images by digest. The [Mautic build](../../Dockerfile.mautic) downloads four [checksum-locked Apache packages](../../distribution/mautic/apache2.sha256) over HTTPS from `deb.debian.org` with a dated `snapshot.debian.org` fallback. Keep Docker Hub and both Debian hosts reachable. It checks every archive before installing any of them. A failed build stops startup.

### Authenticate and extract one kit

Obtain the private release record and its checksums through a trusted channel. Authenticate them independently before unpacking. Checksums alone cannot authenticate their publisher. With the entire delivery in one directory, run `sha256sum -c SHA256SUMS`. For one installation kit, run the following from its download directory. Use `arch=arm64` for a Linux ARM64 daemon.

```sh
set -eu
arch=amd64
kit="ownvero-crm-3.1.0-internal.2-install-linux-$arch.tar"
awk -v name="$kit" '$2 == name { print $0 }' SHA256SUMS | sha256sum -c -
mkdir "ownvero-crm-$arch"
tar -xf "$kit" -C "ownvero-crm-$arch"
cd "ownvero-crm-$arch"
sha256sum -c SHA256SUMS
mkdir source
tar -xzf ownvero-crm-3.1.0-internal.2-source.tar.gz -C source --strip-components=1
cd source
cat ../README.md
cat docs/release/REMEDIATION.md
```

If using standalone files, independently verify the exact source and platform image hashes, then extract the source into an empty `source/` directory beside the image tar as above. Keep the trusted outer record off the installation host.

### Check the runtime and start the stack

Compare the `revision` in `docs/release/evidence/remediation/assembled-amd64.json` or `assembled-arm64.json` with the full **runtime revision** in the trusted release record. Documentation, checksums and receipts can have a later source commit. From the extracted source root, with the same `arch` value, run the following only after that comparison.

```sh
record="docs/release/evidence/remediation/assembled-$arch.json"
runtime=$(python3 -I -B -c 'import json, sys; print(json.load(open(sys.argv[1]))["revision"])' "$record")
image="../ownvero-crm-3.1.0-internal.2-linux-$arch.tar"
sh distribution/test-preflight.sh "$image" "$arch" "$runtime"
sh distribution/install-local.sh "$image" "$runtime"
docker compose --env-file .env -f compose.yaml ps --all
curl -fsS http://localhost:3100/api/health
docker compose --env-file .env -f compose.yaml exec -T mautic \
  dpkg-query -W apache2 apache2-bin apache2-data apache2-utils
```

The preflight uses a simulated Docker CLI and checks the supplied bytes. Run `sh distribution/test-preflight.sh` without arguments for the refusal tests. The live installer passes only HOME, PATH and the selected socket setting to Docker. It refuses an existing environment file, either local image tag or conflicting project resources. It checks the release tag, platform, runtime revision, file size and SHA-256 of a private copy before creating `.env` or importing the image. After import it verifies the application config or manifest digest, platform, runtime user and revision. Only then does it build the Mautic image, check its platform and start the services.

Require `ready`, the expected runtime commit, `deployment` mode and `postgresql` storage. Verify engine health, successful completion of initialization jobs and package version `2.4.72-1~deb12u1` on all four Apache rows. Sign in at `http://localhost:3100/setup` with the private administrator credentials in `.env`. Confirm local delivery at `http://localhost:8025`. Keep the host isolated if any check fails. Preserve the environment file, images and project for diagnosis. Restarting a first-install helper over partially created resources can fail.

A source build uses `sh deploy/install.sh` as described in section 2. Rebuilding changes image identities. Verify the resulting images and rerun the [acceptance plan](ACCEPTANCE-31.md) before granting access. Keep commercial distribution on hold pending the [release decision](REMEDIATION.md).
