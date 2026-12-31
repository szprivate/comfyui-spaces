"""Entry point executed by AYON Launcher, not by ComfyUI's Python."""
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import traceback

from ayon_core.pipeline import install_host
from ayon_core.tools.utils import get_ayon_qt_app
from qtpy import QtCore, QtWidgets

from ayon_spaces.host import SpacesHost
from ayon_spaces.session import Session, desktop, launch_context, write_json


def main():
    app = get_ayon_qt_app()
    app.setQuitOnLastWindowClosed(False)
    with TemporaryDirectory(prefix="spaces-ayon-") as directory:
        root = Path(directory)
        context = launch_context(os.environ)
        command, env = desktop(os.environ, root)
        write_json(root / "context.json", context)
        host = SpacesHost(None, context)
        install_host(host)
        child = subprocess.Popen(command, env=env, cwd=command[1])
        host.session = Session(root, child)
        timer = QtCore.QTimer()

        def dispatch():
            if child.poll() is not None:
                app.quit()
                return
            # One request at a time, even when a native tool opens a modal dialog.
            timer.stop()
            try:
                for path in sorted(root.glob("action-*.json")):
                    name = json.loads(path.read_text(encoding="utf-8"))
                    path.unlink()
                    host.action(name)
            except Exception as exc:
                traceback.print_exc()
                QtWidgets.QMessageBox.warning(None, "Spaces · AYON", str(exc))
            finally:
                timer.start(200)

        timer.timeout.connect(dispatch)
        timer.start(200)
        app.exec_()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        traceback.print_exc()
        qt_app = get_ayon_qt_app()
        QtWidgets.QMessageBox.critical(None, "Spaces launch failed", str(exc))
        raise
