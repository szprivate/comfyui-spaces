"""Client registrations use disposable settings and never contact live clients."""
import json
from pathlib import Path
import tempfile
import tomllib
import unittest
from unittest.mock import patch

from desktop.register_mcp import register
from desktop.spaces_mcp import local_address


class ClientSetup(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.spec = {"command": r"C:\User Name\工具\python.exe", "args": ["-I", "spaces_mcp.py"]}
        self.path = self.root / "settings"

    def client(self, name):
        return {"id":name, "file":str(self.path), "settings":str(self.root / "plugins.json"), "cli":["claude"]}

    def test_codex_preserves_comments_and_is_repeatable(self):
        original = b'# account defaults\n[mcp_servers.other]\ncommand="other"\n'
        self.path.write_bytes(original)
        self.assertEqual(register(self.client("codex"), self.spec), "connected")
        updated = self.path.read_bytes()
        self.assertTrue(updated.startswith(original))
        self.assertEqual(tomllib.loads(updated.decode())["mcp_servers"]["spaces"], self.spec)
        self.assertEqual(register(self.client("codex"), self.spec), "already connected")
        self.assertEqual(updated, self.path.read_bytes())

    def test_desktop_preserves_preferences_and_servers(self):
        data = {"preferences":{"shortcuts":False}, "mcpServers":{"other":{"command":"other"}}}
        self.path.write_text(json.dumps(data))
        for _ in range(2):
            register(self.client("desktop"), self.spec)
        data["mcpServers"]["spaces"] = self.spec
        self.assertEqual(json.loads(self.path.read_bytes()), data)

    def test_never_replace_custom_or_broken_config(self):
        for name, value in (("desktop",'{"mcpServers":{"agentY":{"command":"custom"}}}'),
                            ("codex",'[mcp_servers.spaces]\ncommand="custom"')):
            client = self.client(name)
            self.path.write_text(value)
            self.assertEqual(register(client,self.spec), "existing entry kept")
            self.assertEqual(self.path.read_text(), value)
            self.path.write_text("{bad file")
            with self.assertRaises(ValueError):
                register(client, self.spec)
            self.assertEqual(self.path.read_text(), "{bad file")

    @patch("desktop.register_mcp.subprocess.run")
    def test_claude_code_uses_user_scope_and_respects_plugin(self, run):
        client = self.client("code")
        register(client,self.spec)
        self.assertEqual(run.call_args.args[0],["claude","mcp","add","--scope","user","--transport","stdio",
                                               "spaces","--",self.spec["command"],*self.spec["args"]])
        Path(client["settings"]).write_text('{"enabledPlugins":{"agenty@agentY":true}}')
        self.assertIn("plugin already enabled",register(client,self.spec))
        self.assertEqual(run.call_count,1)

    def test_read_only_local_build_address(self):
        for address in ("http://127.0.0.1:8189","https://localhost:9000"):
            self.path.write_text(json.dumps({"address":address}))
            self.assertEqual(local_address(self.path),address)
        for address in ("https://remote.test","http://user:pass@localhost","http://127.0.0.1?key=value"):
            self.path.write_text(json.dumps({"address":address}))
            self.assertIsNone(local_address(self.path))
