"""Host-only, loopback-only client projects. Run with python3 -I -B fleet/local.py."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import secrets
import stat
import subprocess
import sys
import time

SOURCE = Path(__file__).resolve().parents[1]
HOME = Path(pwd.getpwuid(os.getuid()).pw_dir).resolve()
ROOT = HOME / ".ownvero-crm-fleet"
SOCKET = Path("/run/docker.sock")
FILES = ("compose.yaml", "deploy/Caddyfile", "deploy/listmonk-init.sh",
         "deploy/mautic-init.sh", "deploy/backup.sh", "deploy/backup-mautic-files.sh",
         "deploy/encrypted-backup.sh", "deploy/check-snapshot.sh")
ALLOWED = {"provision": ("prepared",), "pause": ("running", "pausing", "resuming"),
           "resume": ("paused",), "archive": ("paused",), "export": ("running",)}
PATH = "/usr/bin:/bin:/usr/local/bin"


class Refused(Exception):
    pass


def require(test, reason):
    if not test:
        raise Refused(reason)


def private(path, directory=False):
    info = path.lstat()
    valid = stat.S_ISDIR(info.st_mode) if directory else (
        stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
    require(valid and info.st_uid == os.getuid() and info.st_mode & 0o077 == 0,
            "Expected a private owner-only path without links.")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def run(args, cwd, extra=None, timeout=90):
    # No inherited CLI contexts, Compose overrides, relay settings or plugin paths.
    env = {"PATH": PATH, "HOME": str(ROOT), "DOCKER_CONFIG": str(ROOT / ".docker"),
           "DOCKER_HOST": "unix://" + str(SOCKET), "LC_ALL": "C"}
    result = subprocess.run(args, cwd=cwd, env={**env, **(extra or {})},
                            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, timeout=timeout, check=False)
    # Compose errors and command output can contain connection strings.
    require(result.returncode == 0, "Host command failed. Inspect local project state before retrying.")
    return result.stdout.decode().strip()


def validate_client(client):
    require(re.fullmatch(r"[a-z][a-z0-9]{1,23}", client), "Use 2–24 lowercase letters or digits, first a letter.")


def identity(client, port, mail):
    validate_client(client)
    require(all(type(p) is int and 1024 <= p <= 65535 for p in (port, mail)) and port != mail,
            "Choose distinct app and Mailpit ports from 1024 to 65535.")
    return {"client": client, "port": port, "mail": mail,
            "origin": f"http://{client}.localhost:{port}", "admin": f"admin@{client}.test"}


def save(folder, state, phase):
    state["phase"] = phase
    state["updated"] = int(time.time())
    tmp = folder / (".pending-" + secrets.token_hex(8))
    with tmp.open("x") as f:
        json.dump(state, f, sort_keys=True)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(folder / "state.json")
    fd = os.open(folder, os.O_DIRECTORY | os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def fingerprint(folder):
    private(folder / "deploy", True)
    hashes = {}
    for name in FILES + (".env",):
        path = folder / name
        private(path)
        hashes[name] = digest(path.read_bytes())
    return hashes


def load(folder):
    private(folder, True)
    path = folder / "state.json"
    private(path)
    state = json.loads(path.read_text())
    ident = identity(folder.name, state["port"], state["mail"])
    require(all(state.get(k) == v for k, v in ident.items()) and
            re.fullmatch("ovf-" + folder.name + "-[0-9a-f]{16}", state["project"]),
            "Invalid client identity.")
    require(fingerprint(folder) == state["files"], "Configuration changed. Review the stored installation.")
    return state


def prepare(folder, ident):
    require(not folder.exists() and not folder.is_symlink(), "Client already reserved.")
    for other in ROOT.iterdir():
        if other.name.startswith("."):
            continue
        previous = load(other)
        require({ident["port"], ident["mail"]}.isdisjoint({previous["port"], previous["mail"]}),
                "Port already reserved by another client, including paused or archived installations.")
    copies = {name: (SOURCE / name).read_bytes() for name in FILES}
    folder.mkdir(mode=0o700)
    (folder / "deploy").mkdir(mode=0o700)
    for name, data in copies.items():
        (folder / name).write_bytes(data)
    run(["/bin/sh", "deploy/init-env.sh", str(folder / ".env")], SOURCE,
        {"OWNVERO_CRM_PORT": str(ident["port"]), "MAILPIT_PORT": str(ident["mail"])})
    path = folder / ".env"
    private(path)
    env = dict(line.split("=", 1) for line in path.read_text().splitlines())
    keys = [v for k, v in env.items() if k.endswith(("_PASSWORD", "_SECRET", "_KEY"))
            and k != "SMTP_RELAY_PASSWORD"]
    require(len(set(keys)) == len(keys) >= 17 and all(re.fullmatch("[a-f0-9]{32,64}", v) for v in keys),
            "Incomplete credential generation.")
    require(env["OWNVERO_CRM_BIND"] == "127.0.0.1" and env["SMTP_RELAY_HOST"] == "mailpit",
            "Local defaults changed.")
    env.update(APP_ORIGIN=ident["origin"], OWNVERO_CRM_ADMIN_EMAIL=ident["admin"],
               MAUTIC_ADMIN_EMAIL=f"journeys@{folder.name}.test")
    path.write_text("".join(f"{key}={value}\n" for key, value in env.items()))
    state = {**ident, "project": "ovf-" + folder.name + "-" + secrets.token_hex(8),
             "files": fingerprint(folder)}
    save(folder, state, "prepared")
    return state


def check_socket():
    info = SOCKET.lstat()
    require(stat.S_ISSOCK(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o002,
            "Require the local root-owned Docker socket, inaccessible to other users.")


def docker(folder, *args):
    check_socket()
    return run(["docker", "--host=unix://" + str(SOCKET), *args], folder, timeout=900)


def compose(folder, state, *args):
    return docker(folder, "compose", "--project-name", state["project"], "--env-file", ".env",
                  "--file", "compose.yaml", *args)


def scope(folder, state, fresh=False):
    project = state["project"]
    daemon = docker(folder, "info", "--format", "{{.ID}}")
    require(daemon and (fresh or daemon == state["daemon"]), "Wrong Docker daemon.")
    config = json.loads(compose(folder, state, "config", "--format", "json"))
    require(config["name"] == project, "Unexpected Compose project.")
    services = config["services"]
    require({"app", "gateway", "mailpit", "worker", "mautic", "listmonk", "umami"} <= services.keys(),
            "Incomplete Compose configuration.")
    published = {(name, port.get("host_ip"), str(port["published"]), str(port["target"]))
                 for name, spec in services.items() for port in spec.get("ports", [])}
    require(published == {("gateway", "127.0.0.1", str(state["port"]), "80"),
                          ("mailpit", "127.0.0.1", str(state["mail"]), "8025")},
            "Unexpected port bindings.")
    expected = {"container": {project + "-" + key + "-1" for key in services}}
    for kind in ("network", "volume"):
        collection = config[kind + "s"]
        require(collection and all(not spec.get("external") and spec["name"] == project + "_" + key
                                   for key, spec in collection.items()), "Unscoped Compose resource.")
        expected[kind] = {spec["name"] for spec in collection.values()}
    for kind, names in expected.items():
        listing = [kind, "ls", "--format", "{{.Names}}" if kind == "container" else "{{.Name}}"]
        if kind == "container":
            listing.append("--all")
        owned = set(docker(folder, *listing, "--filter",
                           "label=com.docker.compose.project=" + project).splitlines())
        require(owned == (set() if fresh else names), "Unexpected or missing project resources.")
        if fresh:
            existing = set(docker(folder, *listing).splitlines())
            require(names.isdisjoint(existing), "Resource name already in use.")
    if fresh:
        # Resolve every image locally before creating anything. No builds or pulls.
        for image in sorted({svc["image"] for svc in services.values()}):
            docker(folder, "image", "inspect", "--format", "{{.Id}}", image)
        state["daemon"] = daemon
    return {key for key, spec in services.items() if spec.get("restart") == "unless-stopped"}


def running(folder, state):
    return set(compose(folder, state, "ps", "--status", "running", "--services").splitlines())


def operate(folder, state, action, recipient=None):
    require(state["phase"] in ALLOWED[action], "Action unavailable in the current phase.")
    expected = scope(folder, state, fresh=action == "provision")
    wait = ["--wait", "--wait-timeout", "600"]
    if action == "archive":
        require(not running(folder, state), "Archive requires stopped services.")
        save(folder, state, "archived")
        return
    if action == "pause":
        save(folder, state, "pausing")
        compose(folder, state, "stop", "--timeout", "60")
        require(not running(folder, state), "Services remain active.")
        save(folder, state, "paused")
        return
    if action == "export":
        require(running(folder, state) == expected, "Export requires all services.")
        # Refuse an invalid key before transitioning out of the running phase.
        run(["age", "--armor", "-r", recipient], folder)
        target = "handoff-" + secrets.token_hex(12)
        save(folder, state, "exporting")
        check_socket()
        run(["/bin/sh", "deploy/encrypted-backup.sh", "backup", target, recipient], folder,
            {"COMPOSE_PROJECT_NAME": state["project"], "COMPOSE_FILE": "compose.yaml",
             "COMPOSE_ENV_FILES": ".env", "TMPDIR": str(folder)}, timeout=7200)
        private(folder / target, True)
        private(folder / target / "SHA256SUMS.age")
        state["last_export"] = {"directory": target, "recipient_sha256": digest(recipient.encode())}
    elif action == "provision":
        save(folder, state, "provisioning")
        compose(folder, state, "up", "--detach", "--no-recreate", "--no-build", "--pull", "never", *wait)
    else:
        require(not running(folder, state), "Resume requires stopped services.")
        save(folder, state, "resuming")
        compose(folder, state, "start", *wait)
    scope(folder, state)
    require(expected and running(folder, state) == expected, "Check service state before continuing.")
    save(folder, state, "running")


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("action", choices=["plan", "prepare", "inspect", "status", *ALLOWED])
    parser.add_argument("client")
    parser.add_argument("--port", type=int)
    parser.add_argument("--mail", type=int)
    parser.add_argument("--recipient")
    parser.add_argument("--confirm")
    opts = parser.parse_args(argv)
    action, client = opts.action, opts.client
    if action in ("plan", "prepare"):
        ident = identity(client, opts.port, opts.mail)
    else:
        validate_client(client)
        require(opts.port is None and opts.mail is None, "Ports are immutable after preparation.")
    token = action + ":" + client
    if action == "export":
        require(opts.recipient and re.fullmatch("age1[0-9a-z]{58}", opts.recipient),
                "Supply a verified X25519 public age recipient.")
        token += ":" + digest(opts.recipient.encode())[:16]
    else:
        require(opts.recipient is None, "Only export accepts a recipient.")
    if action == "plan":
        return {**ident, "phase": "plan", "bind": "127.0.0.1", "smtp": "mailpit"}
    if action not in ("inspect", "status"):
        require(opts.confirm == token, "Confirm the exact action, client and applicable recipient fingerprint.")
    require(not ROOT.is_relative_to(SOURCE), "Keep project credentials outside the checkout.")
    if action == "prepare":
        ROOT.mkdir(mode=0o700, exist_ok=True)
    private(ROOT, True)
    lock = os.open(ROOT, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        folder = ROOT / client
        state = prepare(folder, ident) if action == "prepare" else load(folder)
        if action in ALLOWED:
            operate(folder, state, action, opts.recipient)
        if action == "status":
            scope(folder, state, fresh=state["phase"] == "prepared")
            state["running_services"] = sorted(running(folder, state))
        return {k: v for k, v in state.items() if k not in ("files", "daemon")}
    finally:
        os.close(lock)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        print(json.dumps(main(sys.argv[1:]), sort_keys=True))
    except Refused as exc:
        sys.exit(str(exc))
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        sys.exit("Request stopped. Check local files, locks and daemon, then inspect the client before retrying.")
