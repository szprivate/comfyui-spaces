import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from dotenv import dotenv_values
from scripts import spaces_setup as setup


class SetupTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.local = self.root / "config/mcp.local.json"
        self.env = self.root / ".env"
        env = patch.dict("os.environ", {}, clear=True)
        env.start()
        self.addCleanup(env.stop)

    def test_skip(self):
        with patch("builtins.input", side_effect=["", ""]), patch("builtins.print"):
            setup.configure(self.root)
        self.assertFalse(self.env.exists())
        self.assertFalse(self.local.exists())

    def test_preserve_existing_and_keep_new_keys_out_of_config(self):
        self.env.write_text("ANTHROPIC_API_KEY=existing\n")
        original = self.root / "config/mcp.json"
        original.parent.mkdir()
        original.write_text('{"servers":{"custom":{"enabled":false}}}')
        preset = setup.presets.find("elevenlabs")
        with patch("builtins.input", side_effect=["999", "1, 2", "1", "n"]), \
                patch.object(setup.presets, "load_catalog", return_value=[preset]), \
                patch("getpass.getpass", side_effect=["test-openai", "test-eleven"]), \
                patch("builtins.print") as output, patch("subprocess.run") as run:
            setup.configure(self.root)
            run.assert_not_called()
        self.assertEqual(dotenv_values(self.env), {"ANTHROPIC_API_KEY": "existing",
            "OPENAI_API_KEY": "test-openai", "ELEVENLABS_API_KEY": "test-eleven"})
        self.assertIn("OPENAI_API_KEY=test-openai", self.env.read_text().splitlines())
        self.assertEqual(setup.presets.active_config(self.root), self.local)
        self.assertEqual(set(json.loads(self.local.read_text())["servers"]), {"custom", "elevenlabs"})
        self.assertNotIn("elevenlabs", original.read_text())
        self.assertNotIn("test-eleven", self.local.read_text() + str(output.mock_calls))

    def test_recipe_requires_opt_in_and_targets_local_file(self):
        preset = setup.presets.find("playwright")
        with patch("builtins.input", side_effect=["", "1", "yes"]), patch("builtins.print"), \
                patch.object(setup.presets, "load_catalog", return_value=[preset]), \
                patch("subprocess.run") as run:
            setup.configure(self.root)
        self.assertEqual(run.call_args.args[0][-4:], ["--config", str(self.local), "setup", "playwright"])

    def test_malformed_local_config_preserved(self):
        self.local.parent.mkdir()
        self.local.write_text("invalid")
        with patch("builtins.input", side_effect=["", "1"]), patch("builtins.print"):
            with self.assertRaises(ValueError):
                setup.configure(self.root)
        self.assertEqual(self.local.read_text(), "invalid")

    def test_graphical_setup_keeps_secrets_out_of_catalog_and_server_config(self):
        self.local.parent.mkdir()
        self.local.write_text('{"servers":{"studio":{"enabled":false}}}')
        settings = self.root / "config/settings.local.json"
        settings.write_text('{"memory":{"existing":true}}')
        self.env.write_text("OPENAI_API_KEY=keep-this\n")
        data = {"keys":{"OPENAI_API_KEY":"replacement", "ELEVENLABS_API_KEY":"private-value"},
                "tools":["elevenlabs"],"mode":"hybrid","embedder":"local","features":[],"recipes":False}
        with patch("subprocess.run") as run:
            setup.configure_desktop(self.root, data)
            run.assert_not_called()
        self.assertEqual(dotenv_values(self.env), {"OPENAI_API_KEY":"keep-this","ELEVENLABS_API_KEY":"private-value"})
        self.assertEqual(set(json.loads(self.local.read_text())["servers"]), {"studio","elevenlabs"})
        self.assertEqual(json.loads(settings.read_text()), {
            "execution":{"mode":"hybrid"},"memory":{"existing":True,"embedder":{"preset":"local"}}})
        catalog = setup.desktop_catalog(self.root)
        for value in ["keep-this","private-value","replacement"]:
            self.assertNotIn(value, json.dumps(catalog)+self.local.read_text()+settings.read_text())

    def test_graphical_setup_validates_before_writing(self):
        for keys in [{"OPENAI_API_KEY":"abc\nOTHER=1"}, {"NOT_ALLOWED":"example"}]:
            with self.assertRaises(ValueError):
                setup.configure_desktop(self.root, {"keys":keys,"tools":[],"mode":"","embedder":"","features":[]})
        self.assertFalse(self.env.exists())
