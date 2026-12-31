from pathlib import Path

from ayon_core.addon import AYONAddon, IHostAddon

try:
    from .version import __version__
except ModuleNotFoundError:  # Source checkout in AYON developer mode
    from runpy import run_path
    __version__ = run_path(str(Path(__file__).resolve().parents[2] / "package.py"))["version"]

ROOT = Path(__file__).resolve().parent


class SpacesAddon(AYONAddon, IHostAddon):
    name = host_name = "spaces"
    label = "Spaces"
    version = __version__

    def get_launch_hook_paths(self, app):
        return [str(ROOT / "hooks")] if app.host_name == self.host_name else []

    def get_workfile_extensions(self):
        return [".json"]
