# Local client projects · 10.04

**PARTIAL.** This host utility targets isolated Linux evaluation with synthetic records. F02-35–42 exercise credential generation, guards and command construction offline. Actual Compose provisioning, suspension, recovery and encrypted handoff still need qualification. No capacity for independently deployed clients is established.

## Boundary

Use a trusted release checkout and a dedicated host operator account. Docker access gives effective root privileges. Keep the host single-operator during changes. Anyone with Docker or host administrator access can inspect all client credentials. Every project uses the same host kernel and local images. Use separate hosts where the trust boundary requires them. Restrict local access to Mailpit and the HTTP gateways. Do not expose these ports or connect live services.

Use Python 3.10+, OpenSSL, Docker with the root-owned local socket at `/run/docker.sock` and a system-wide Compose plugin supporting JSON configuration, `up --wait` and `start --wait`. Preload all pinned images and the reviewed local Ownvero CRM image for this checkout. Keep that image tag stable. The utility neither builds nor pulls images. The host must have enough free ports, disk and Docker network address space. The utility does not run in the application or mount the Docker socket into a service.

## Prepare and inspect

From the repository root, choose a unique 2–24 character client key using lowercase letters and digits, starting with a letter. Reserve separate application and Mailpit ports above 1023. These commands show an example for fictional client north.

```sh
python3 -I -B fleet/local.py plan north --port 3310 --mail 8310
python3 -I -B fleet/local.py prepare north --port 3310 --mail 8310 --confirm prepare:north
python3 -I -B fleet/local.py inspect north
python3 -I -B fleet/local.py status north
```

- **plan** validates the requested identity and ports without writing files or checking availability.
- **prepare** locks the operator's private `~/.ownvero-crm-fleet` directory, checks existing reservations and invokes the release's [credential generator](../deploy/init-env.sh) once. The client directory contains a private `.env`, its own Compose file, deployment helpers and an integrity record with a randomised project name. No credentials are printed. Ports stay reserved even after archival. A port in use by another host program can still prevent startup.
- **inspect** checks local metadata and file hashes. **status** checks the local Docker daemon, project resources and running service names. Before initial provisioning it also checks local images and name collisions. Host environment variables cannot select a remote CLI context, Compose overlay, relay or credentials.
- **Do not edit** the generated directory or adopt existing resources. Integrity hashes detect changes. A host administrator can rewrite both files and hashes. Record the trusted source revision and actual image checksums separately.

## Provision, pause and resume

Review the status and selected client before each confirmed action. Plan downtime and verify the correct account before stopping a project.

```sh
python3 -I -B fleet/local.py provision north --confirm provision:north
python3 -I -B fleet/local.py status north
python3 -I -B fleet/local.py pause north --confirm pause:north
python3 -I -B fleet/local.py resume north --confirm resume:north
```

Provisioning uses one new Compose project with project-scoped networks and volumes. It rejects existing labelled resources or colliding names. Later commands check daemon identity and the expected labelled resource names. Pause stops services and preserves volumes. Resume starts the existing project. Neither operation changes the CRM client stage, revokes existing sessions nor updates application permissions.

Open `http://north.localhost:3310/setup` in a browser that resolves that hostname to loopback. Use the generated administrator identity and private password for this installation. Keep separate browser profiles per client. Check `/api/health` against the expected release commit, PostgreSQL and deployment mode, then verify the engines and local Mailpit. Repeat checks after resuming. A running service list alone cannot verify readiness.

## Optional encrypted export and archival

1. Confirm authorisation to create a local encrypted copy, reserve maintenance time and protect temporary plaintext with encrypted host storage. Check storage for both plaintext and encrypted archives. Install the system `age` CLI. Verify the intended owner's public X25519 recipient independently. Never supply a private identity to this utility.
2. With the client running, set the shell variable `recipient` to that public key. Check the SHA-256 fingerprint against the independently verified key. Use the first 16 lowercase hex characters in the confirmation value.

```sh
printf '%s' "$recipient" | sha256sum
python3 -I -B fleet/local.py export north --recipient "$recipient" --confirm export:north:REPLACE_WITH_16_HEX
```

3. The [encrypted backup helper](../deploy/encrypted-backup.sh) temporarily stops writers, takes the seven-file backup, checks it and encrypts it in a new private `handoff-*` directory inside the client directory. The backup helper uses temporary archive containers. Check service health after the operation. Verify the encrypted copy with the offline identity and rehearse a fresh isolated restore as described in [installation and recovery](../docs/release/INSTALL.md). An encrypted manifest alone does not prove recoverability.
4. No data is sent or ownership changed. Protect the matching environment secrets separately under the [recovery procedures](../docs/release/RECOVERY.md). Resolve recipient access, revocations, key rotation and independent restore acceptance before any transfer. An archive can contain private records, tokens and messages.
5. For permanent retirement within this tool, pause the project, inspect its status, then use `python3 -I -B fleet/local.py archive north --confirm archive:north`. This records an archived state and blocks subsequent changes. It preserves all credentials, volumes, containers and backups. It does not implement erasure, retention policy or protection from a Docker administrator.

## Interrupted operations

Inspect the private state and local daemon before any further action. A repeated pause can finish a partial stop. A failed provision or export retains its intermediate phase to prevent accidental adoption or repeated effects. Preserve all artifacts and check for running services, incomplete backups and residual plaintext. Follow [recovery guidance](../docs/release/RECOVERY.md) with an authorised operator. There is no automatic takeover, rollback, destructive cleanup or arbitrary command facility.

## Offline checks

Run `python3 -I -B fleet/test_local.py -v`. The tests use private temporary directories, the real local environment generator, synthetic resources and intercepted command calls. No daemon, remote host, provider or real tenant is accessed. Future acceptance needs two independently provisioned projects, distinct credentials and content, successful pause of only one, verified export and restore, and proof that the other remains operable throughout.

## Repeat configuration acceptance

Run `python3 -I -B fleet/check-compose.py` on a host with Docker Compose installed. This uses two temporary directories, the actual credential generator and Compose's JSON renderer. It checks the two origins, service set, distinct network and volume names, secret separation and loopback port bindings. It discards generated configuration on exit. The test never starts services. [Recorded result](../docs/release/evidence/v31/config.log).
