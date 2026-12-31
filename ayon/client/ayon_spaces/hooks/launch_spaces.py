from ayon_applications import LaunchTypes, PreLaunchHook
from ayon_core.lib import get_ayon_launcher_args, is_dev_mode_enabled, is_staging_enabled
from ayon_spaces import ROOT


class LaunchSpaces(PreLaunchHook):
    app_groups = {"spaces"}
    launch_types = {LaunchTypes.local}
    order = 20

    def execute(self):
        flags = []
        if is_dev_mode_enabled():
            flags.append("--use-dev")
        elif is_staging_enabled():
            flags.append("--use-staging")
        self.launch_context.launch_args = get_ayon_launcher_args(
            *flags, "run", str(ROOT / "launch.py")
        )
