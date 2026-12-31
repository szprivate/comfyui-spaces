"""Exercise the actual launcher without installing packages into the host."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


@unittest.skipUnless(os.name == "posix", "requires a POSIX shell")
class ShellInstallerTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.comfy = Path(tmp.name).resolve() / "Comfy UI"
        self.root = self.comfy / "custom_nodes" / "comfyui-spaces"
        self.root.mkdir(parents=True)
        self.script = self.root / "install.sh"
        shutil.copy(Path(__file__).resolve().parents[1] / "install.sh", self.script)
        (self.root / "install.py").write_text(
            "import sys, pathlib\n"
            "assert pathlib.Path.cwd() == pathlib.Path(__file__).resolve().parent\n"
            "assert sys.argv[1:] == ['install', '--agent', '--agent-python', 'some path']\n"
            "print(sys.executable)\n"
            "sys.exit(23)\n"
        )

    def launch(self, **env):
        return subprocess.run(
            [self.script, "--agent-python", "some path"], cwd=self.comfy,
            env={"PATH": os.defpath, **env}, capture_output=True, text=True,
        )

    def test_standalone_opens_build_installer_without_python(self):
        root = self.comfy / "Standalone Spaces"
        root.mkdir()
        shutil.copy(self.script, root / "install.sh")
        launch = root / "start_spaces.sh"
        launch.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
        launch.chmod(0o755)
        result = subprocess.run([root / "install.sh"], cwd=self.comfy, env={"PATH": os.defpath},
                                capture_output=True, text=True, check=True)
        self.assertEqual(result.stdout.strip(), "--install")

    def test_auto_detection_and_override(self):
        env = {}
        for folder, var in (("conda", "CONDA_PREFIX"), ("active", "VIRTUAL_ENV"),
                            ("venv", None), (".venv", None), ("custom", "COMFYUI_PYTHON")):
            with self.subTest(folder=folder):
                exe = self.comfy / folder / "bin" / ("python3" if folder == "venv" else "python")
                exe.parent.mkdir(parents=True)
                exe.symlink_to(sys.executable)
                if var:
                    env[var] = str(exe.relative_to(self.comfy) if var == "COMFYUI_PYTHON" else exe.parents[1])
                result = self.launch(**env)
                self.assertEqual(result.returncode, 23, result.stderr)
                self.assertEqual(Path(result.stdout.splitlines()[-1]), exe)

    def test_missing_python_and_bad_override_stop_setup(self):
        for env in ({}, {"COMFYUI_PYTHON": "missing", "VIRTUAL_ENV": sys.prefix}):
            result = self.launch(**env)
            self.assertEqual(result.returncode, 1)
            self.assertIn("COMFYUI_PYTHON", result.stderr)
