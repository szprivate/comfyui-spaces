"""Offline installer tests. Run with python -m unittest discover -s checks."""
import hashlib
import os
import sys
import importlib.util
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

INSTALL = Path(__file__).resolve().parents[1] / "install.py"


class SetupTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "custom_nodes" / "Spaces trial"
        self.root.mkdir(parents=True)
        copy = self.root / "install.py"
        shutil.copyfile(INSTALL, copy)
        spec = importlib.util.spec_from_file_location("spaces_setup", copy)
        self.setup = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.setup)
        for file in ("SOURCES", "requirements.txt", "ComfyUI-ImageViewer/install.py",
                     "agentY/scripts/sync_deps.py", "agentY-core/pyproject.toml",
                     "agentY-mcp/src/mcp_server.py", "ComfyUI-SZToolset/__init__.py",
                     "agentY-comfyuiConnect/__init__.py"):
            path = self.root / file
            path.parent.mkdir(parents=True, exist_ok=True)
            path.touch()
        self.asset = self.root / "sample.spi1d"
        self.asset.write_bytes(b"test data")
        (self.root / "checks").mkdir()
        digest = hashlib.sha256(self.asset.read_bytes()).hexdigest()
        (self.root / "checks/luts.sha256").write_text(f"{digest}  sample.spi1d\n")

    def test_windows_uv_bootstrap_is_local_and_reusable(self):
        tools = self.root / ".spaces-tools"
        def bootstrap(*args):
            self.assertEqual(args[args.index("--target") + 1], tools)
            (tools / "Scripts").mkdir(parents=True)
            (tools / "Scripts" / "uv.exe").touch()
        with patch.dict(os.environ), patch("shutil.which", return_value=None), \
                patch.object(self.setup.util, "find_spec", return_value=True), \
                patch.object(self.setup, "run", side_effect=bootstrap) as run:
            self.setup.ensure_windows_uv()
            self.assertEqual(os.environ["PATH"].split(os.pathsep)[0], str(tools / "Scripts"))
            self.setup.ensure_windows_uv()
            run.assert_called_once()

    @unittest.skipUnless(os.name == "nt", "requires Windows cmd.exe")
    def test_batch_runs_from_another_directory_and_returns_installer_status(self):
        shutil.copyfile(INSTALL.with_name("install.bat"), self.root / "install.bat")
        (self.root / "install.py").write_text(
            "import sys, pathlib\n"
            "assert pathlib.Path.cwd() == pathlib.Path(__file__).resolve().parent\n"
            "assert sys.argv[1:] == ['install', '--agent']\n"
            "sys.exit(23)\n")
        env = dict(os.environ, COMFYUI_PYTHON=sys.executable, SPACES_NO_PAUSE="1")
        result = subprocess.run(["cmd.exe", "/d", "/c", "Spaces trial" + os.sep + "install.bat"],
                                cwd=self.root.parent, env=env)
        self.assertEqual(result.returncode, 23)

    def test_only_interactive_agent_installs_prompt(self):
        for args, tty, expected in [
            (["install", "--agent"], True, True),
            (["install", "--agent"], False, False),
            (["install", "--agent", "--non-interactive"], True, False),
            (["check", "--agent"], True, False),
            (["install"], True, False),
        ]:
            with self.subTest(args=args, tty=tty), patch("sys.stdin") as stdin, \
                    patch.object(self.setup, "install_base"), patch.object(self.setup, "check_base"), \
                    patch.object(self.setup, "setup_agent"), patch.object(self.setup, "run") as run:
                stdin.isatty.return_value = tty
                self.setup.main(args)
                if expected:
                    run.assert_called_once_with(self.setup.AGENT_PY, "-m", "scripts.spaces_setup",
                                                cwd=self.setup.AGENT)
                else:
                    run.assert_not_called()

    def test_manager_hook_does_not_repeat_pip_or_install_agent(self):
        with patch.object(self.setup, "run") as run, patch("runpy.run_path") as hook:
            self.setup.main([])
            run.assert_not_called()
            hook.assert_called_once()
            self.assertFalse(self.setup.VENV.exists())

    def test_duplicate_is_reported_before_install(self):
        sibling = self.root.parent / "ComfyUI-ImageViewer"
        sibling.mkdir()
        (sibling / "__init__.py").touch()
        with self.assertRaisesRegex(RuntimeError, "duplicate"):
            self.setup.main(["install"])
        self.assertTrue(sibling.exists())

    def test_check_does_not_repair_or_replace_assets(self):
        for data in (b"version https://git-lfs.github.com/spec/v1\n", b"edited"):
            self.asset.write_bytes(data)
            with self.assertRaisesRegex(RuntimeError, "colour table"):
                self.setup.main(["check"])
            self.assertEqual(self.asset.read_bytes(), data)

    def test_agent_sync_is_isolated_and_respects_host(self):
        py = self.setup.AGENT_PY
        py.parent.mkdir(parents=True)
        py.touch()
        (self.setup.VENV / "pyvenv.cfg").touch()
        self.setup.HOST.write_text('{"agent_server_port":5002}')
        with patch.object(self.setup, "ensure_windows_uv"), patch.object(self.setup, "run") as run:
            self.setup.setup_agent(None)
            run.assert_called_once_with(py, "scripts/sync_deps.py", "--strict", cwd=self.setup.AGENT)
        self.assertEqual(self.setup.HOST.read_text(), '{"agent_server_port":5002}')

    def test_failed_install_does_not_register_host(self):
        with patch.object(self.setup, "ensure_windows_uv"), patch.object(self.setup, "run", side_effect=subprocess.CalledProcessError(1, "venv")):
            with self.assertRaises(subprocess.CalledProcessError):
                self.setup.setup_agent(None)
        self.assertFalse(self.setup.HOST.exists())

    def git(self, *args, cwd=None):
        return subprocess.check_output(["git", "-c", "user.name=Local", "-c", "user.email=test@example.org",
                                        "-c", "commit.gpgsign=false", *args],
                                       cwd=cwd or self.root, text=True).strip()

    def init_git(self):
        self.git("init", "-q", "-b", "trial")
        (self.root / ".gitignore").write_text("agentY/.env\n")
        self.git("add", ".")
        self.git("commit", "-qm", "base")

    def test_missing_remote_and_dirty_tree(self):
        self.init_git()
        with self.assertRaisesRegex(RuntimeError, "upstream"):
            self.setup.main(["update"])
        self.asset.write_text("changed")
        with self.assertRaisesRegex(RuntimeError, "local changes"):
            self.setup.main(["update"])

    @unittest.skipUnless(shutil.which("git-lfs"), "Git LFS required")
    def test_fast_forward_restarts_new_installer_and_keeps_user_data(self):
        self.init_git()
        upstream = self.root.parent.parent / "upstream"
        self.git("clone", "-q", str(self.root), str(upstream))
        self.git("remote", "add", "origin", str(upstream))
        self.git("fetch", "-q", "origin")
        self.git("branch", "--set-upstream-to=origin/trial")
        local = self.root / "agentY/.env"
        local.write_text("local")
        (upstream / "install.py").write_text(
            'from pathlib import Path\nimport sys\nPath("args").write_text(" ".join(sys.argv[1:]))\n')
        self.git("commit", "-qam", "new installer", cwd=upstream)
        self.setup.main(["update", "--agent", "--devices"])
        self.assertEqual((self.root / "args").read_text(), "install --agent --devices --non-interactive")
        self.assertEqual(local.read_text(), "local")
        self.assertEqual(self.git("rev-parse", "HEAD"), self.git("rev-parse", "HEAD", cwd=upstream))
        # An upstream accidentally tracking a normally ignored secret must
        # never replace this machine's file.
        (upstream / "agentY/.env").write_text("upstream")
        self.git("add", "-f", "agentY/.env", cwd=upstream)
        self.git("commit", "-qm", "ignored collision", cwd=upstream)
        before = self.git("rev-parse", "HEAD")
        with self.assertRaises(subprocess.CalledProcessError):
            self.setup.main(["update"])
        self.assertEqual(self.git("rev-parse", "HEAD"), before)
        self.assertEqual(local.read_text(), "local")
        self.git("commit", "--allow-empty", "-qm", "local commit")
        with self.assertRaisesRegex(RuntimeError, "ahead or diverged"):
            self.setup.main(["update"])
