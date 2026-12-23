"""F02-35 to F02-42. Standard library fixtures only. Never access Docker."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("fleet_local", Path(__file__).with_name("local.py"))
fleet = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fleet)


class ClientProjects(unittest.TestCase):
    def setUp(self):
        mask = os.umask(0o077)
        self.addCleanup(os.umask, mask)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = patch.object(fleet, "ROOT", Path(tmp.name) / "clients")
        root.start()
        self.addCleanup(root.stop)
        block = patch.object(fleet, "check_socket", side_effect=AssertionError("Unexpected Docker command"))
        block.start()
        self.addCleanup(block.stop)

    def prepare(self, slug="north", port=3300):
        return fleet.main(["prepare", slug, "--port", str(port), "--mail", str(port + 1),
                           "--confirm", "prepare:" + slug])

    def action(self, action):
        return fleet.main([action, "north", "--confirm", action + ":north"])

    def test_35_plan_without_io_and_reject_bad_input(self):
        plan = fleet.main(["plan", "north", "--port", "3300", "--mail", "3301"])
        self.assertEqual(plan["origin"], "http://north.localhost:3300")
        self.assertFalse(fleet.ROOT.exists())
        for client in ("../etc", "A", "a/b", "n;echo", ".env", "a" * 25):
            with self.assertRaises(fleet.Refused):
                self.prepare(client)
        for port in (10, 65535):
            with self.assertRaises(fleet.Refused):
                self.prepare(port=port)
        with self.assertRaises(fleet.Refused):
            fleet.main(["pause", "north", "--confirm", "pause:south"])
        self.assertFalse(fleet.ROOT.exists())

    def test_36_unique_credentials_and_no_inherited_overrides(self):
        with patch.dict(os.environ, DOCKER_HOST="tcp://remote", COMPOSE_FILE="override.yaml",
                        SMTP_RELAY_HOST="example.test", OWNVERO_CRM_ADMIN_PASSWORD="inherited"):
            north, south = self.prepare(), self.prepare("south", 3400)
        self.assertNotEqual(north["project"], south["project"])
        secrets = set()
        for item in (north, south):
            path = fleet.ROOT / item["client"] / ".env"
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            env = dict(line.split("=", 1) for line in path.read_text().splitlines())
            self.assertEqual(env["SMTP_RELAY_HOST"], "mailpit")
            self.assertEqual(env["APP_ORIGIN"], item["origin"])
            self.assertEqual(env["OWNVERO_CRM_ADMIN_EMAIL"], item["admin"])
            values = {v for k, v in env.items() if v and k.endswith(("_PASSWORD", "_KEY", "_SECRET"))}
            self.assertTrue(values.isdisjoint(secrets | {"inherited"}))
            self.assertTrue(all(v not in json.dumps(item) for v in values))
            self.assertEqual(fleet.main(["inspect", item["client"]]), item)
            secrets.update(values)
        with self.assertRaises(fleet.Refused):
            self.prepare("east", 3301)
        with self.assertRaises(fleet.Refused):
            self.prepare("north", 4400)

    def test_37_detect_changed_or_linked_files(self):
        self.prepare()
        folder = fleet.ROOT / "north"
        (folder / "compose.yaml").write_text("changed")
        with self.assertRaises(fleet.Refused):
            self.action("provision")
        (fleet.ROOT / "east").symlink_to(folder, target_is_directory=True)
        with self.assertRaises(fleet.Refused):
            fleet.main(["inspect", "east"])

    def test_38_scope_and_daemon_denial(self):
        info = self.prepare()
        project = info["project"]
        folder = fleet.ROOT / "north"
        state = fleet.load(folder)
        state["daemon"] = "old"
        services = {s: {"image": "local"} for s in ("app", "gateway", "worker", "mailpit", "mautic", "listmonk", "umami")}
        for service, port, target in (("gateway", 3300, 80), ("mailpit", 3301, 8025)):
            services[service]["ports"] = [{"host_ip": "127.0.0.1", "target": target, "published": port}]
        config = {"name": project, "services": services, "volumes": {"client": {"name": project + "_client"}},
                  "networks": {"edge": {"name": project + "_edge"}}}
        with patch.object(fleet, "docker", return_value="new"):
            with self.assertRaisesRegex(fleet.Refused, "daemon"):
                fleet.scope(folder, state)
        with patch.object(fleet, "docker", side_effect=["new", json.dumps(config), "", project + "-app-1"]):
            with self.assertRaisesRegex(fleet.Refused, "already in use"):
                fleet.scope(folder, state, True)
        config["volumes"]["client"]["name"] = "shared"
        with patch.object(fleet, "docker", side_effect=["new", json.dumps(config)]):
            with self.assertRaisesRegex(fleet.Refused, "Unscoped"):
                fleet.scope(folder, state, True)

    def test_39_controlled_lifecycle_and_terminal_archive(self):
        self.prepare()
        with patch.object(fleet, "scope", return_value={"app"}), patch.object(fleet, "compose") as command, \
                patch.object(fleet, "running", side_effect=[{"app"}, set(), set(), {"app"}, set(), set()]):
            for action, target in (("provision", "running"), ("pause", "paused"), ("resume", "running"),
                                   ("pause", "paused"), ("archive", "archived")):
                self.assertEqual(self.action(action)["phase"], target)
            self.assertEqual([call.args[2] for call in command.call_args_list], ["up", "stop", "start", "stop"])
            args = command.call_args_list[0].args
            self.assertIn("--no-recreate", args)
            self.assertIn("--no-build", args)
            self.assertIn("never", args)
            for action in ("resume", "provision", "pause"):
                with self.assertRaises(fleet.Refused):
                    self.action(action)
        self.assertTrue((fleet.ROOT / "north" / ".env").exists())

    def test_40_interruption_fails_closed(self):
        self.prepare()
        with patch.object(fleet, "scope", return_value={"app"}), patch.object(fleet, "compose", side_effect=OSError()):
            with self.assertRaises(OSError):
                self.action("provision")
        self.assertEqual(fleet.main(["inspect", "north"])["phase"], "provisioning")
        with self.assertRaises(fleet.Refused):
            self.action("provision")

    def test_41_recipient_confirmation_bound_to_key(self):
        self.prepare()
        recipient = "age1" + "a" * 58
        with self.assertRaisesRegex(fleet.Refused, "fingerprint"):
            fleet.main(["export", "north", "--recipient", recipient, "--confirm", "export:north"])
        state = fleet.load(fleet.ROOT / "north")
        fleet.save(fleet.ROOT / "north", state, "running")

        def fake_backup(args, folder, env=None, timeout=None):
            if args[0] == "age":
                self.assertEqual(args[1:], ["--armor", "-r", recipient])
                return
            self.assertEqual(args[:3], ["/bin/sh", "deploy/encrypted-backup.sh", "backup"])
            self.assertEqual(env["COMPOSE_PROJECT_NAME"], state["project"])
            self.assertEqual(args[-1], recipient)
            (folder / args[3]).mkdir()
            (folder / args[3] / "SHA256SUMS.age").touch()

        with patch.object(fleet, "scope", return_value={"app"}), patch.object(fleet, "running", return_value={"app"}), \
                patch.object(fleet, "check_socket"), patch.object(fleet, "run", side_effect=fake_backup):
            result = fleet.main(["export", "north", "--recipient", recipient, "--confirm",
                                 "export:north:" + fleet.digest(recipient.encode())[:16]])
        self.assertEqual(result["last_export"]["recipient_sha256"], fleet.digest(recipient.encode()))

    def test_42_cli_subprocess_uses_only_local_socket(self):
        with patch.dict(os.environ, DOCKER_HOST="tcp://remote", DOCKER_CONTEXT="remote", COMPOSE_PROFILES="other"):
            with patch.object(fleet, "check_socket"), patch.object(fleet.subprocess, "run") as run:
                run.return_value.returncode = 0
                run.return_value.stdout = b""
                fleet.compose(fleet.ROOT, {"project": "ovf-test"}, "ps")
        env = run.call_args.kwargs["env"]
        self.assertEqual(env["DOCKER_HOST"], "unix:///run/docker.sock")
        self.assertNotIn("DOCKER_CONTEXT", env)
        self.assertNotIn("COMPOSE_PROFILES", env)
        self.assertEqual(run.call_args.args[0][1:], ["--host=unix:///run/docker.sock", "compose", "--project-name",
                                                    "ovf-test", "--env-file", ".env", "--file", "compose.yaml", "ps"])


if __name__ == "__main__":
    unittest.main()
