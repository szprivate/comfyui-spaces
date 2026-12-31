"""AYON host. Qt tools and AYON access stay in the Launcher Python process."""
from pathlib import Path

import ayon_api
import pyblish.api
from ayon_core.host import HostBase, ILoadHost, IPublishHost, IWorkfileHost
from ayon_core.pipeline import register_creator_plugin_path, register_loader_plugin_path
from ayon_core.pipeline.workfile import save_next_version

from . import ROOT
from .session import latest, read_graph, write_json


class SpacesHost(HostBase, ILoadHost, IPublishHost, IWorkfileHost):
    name = "spaces"
    change_context_before_workfile_open = True

    def __init__(self, session, context):
        super().__init__()
        self.session = session
        self.launch = context
        self.current = None
        self.publish_item = None
        self.publisher = None
        self.metadata = {}

    def install(self):
        plugins = ROOT / "plugins"
        register_loader_plugin_path(str(plugins / "load"))
        register_creator_plugin_path(str(plugins / "create"))
        pyblish.api.register_host(self.name)
        pyblish.api.register_plugin_path(str(plugins / "publish"))

    def get_workfile_extensions(self):
        return [".json"]

    def get_current_workfile(self):
        return self.current

    def get_containers(self):
        return self.session.call("containers")

    def get_context_data(self):
        return dict(self.metadata)

    def update_context_data(self, data, changes):
        self.metadata = dict(data)

    def set_current_context(self, folder_entity, task_entity, **kwargs):
        # A session owns one task, including its History and output routing.
        if (not folder_entity or not task_entity or
                folder_entity["path"] != self.launch["folder"] or
                task_entity["name"] != self.launch["task"]):
            raise ValueError("Launch Spaces from the target task to switch context.")
        return super().set_current_context(folder_entity, task_entity, **kwargs)

    def open_latest(self):
        project = self.launch["project"]
        folder = ayon_api.get_folder_by_path(project, self.launch["folder"])
        task = folder and ayon_api.get_task_by_name(project, folder["id"], self.launch["task"])
        if not task:
            raise RuntimeError("The launch task is unavailable in AYON.")
        path = latest(self.list_workfiles(project, folder, task))
        if path:
            self.open_workfile(str(path))
        else:
            self.session.call("new")
            self.current = None
            self.metadata = {}

    def open_workfile(self, filepath):
        graph = read_graph(filepath)
        self.session.call("open", {"name": Path(filepath).stem, "graph": graph})
        self.current = str(filepath)
        self.metadata = (graph.get("extra") or {}).get("spacesPublish") or {}
        return True

    def save_workfile(self, dst_path=None):
        target = dst_path or self.current
        if not target:
            raise ValueError("Use Save next version to create a workfile.")
        path = Path(target)
        if path.suffix.lower() != ".json":
            raise ValueError("Spaces workfiles must use .json.")
        graph = self.session.call("snapshot")
        if not isinstance(graph, dict) or not isinstance(graph.get("nodes"), list):
            raise ValueError("The active tab did not return a workflow.")
        graph.setdefault("extra", {})["spacesPublish"] = self.metadata
        write_json(path, graph, replace=not dst_path and target == self.current)
        self.current = str(path)

    def action(self, name):
        from ayon_core.tools.utils import host_tools
        from qtpy import QtWidgets
        if name == "ready":
            self.open_latest()
        elif name == "workfiles":
            host_tools.show_workfiles(use_context=True)
        elif name == "loader":
            host_tools.show_loader(use_context=True)
        elif name == "save":
            save_next_version()
            QtWidgets.QMessageBox.information(None, "Workflow saved", self.current)
        elif name in ("publish", "publishWorkflow"):
            self.show_publish(name == "publishWorkflow")

    def show_publish(self, workflow):
        from ayon_core.tools.publisher.window import PublisherWindow
        from qtpy import QtWidgets

        if self.publisher and self.publisher.isVisible():
            self.publisher.raise_()
            self.publisher.activateWindow()
            return
        if workflow:
            save_next_version()
            files = [self.current]
        else:
            files = self.session.call("selection")
        paths = [Path(p) for p in files]
        if not paths or any(not p.is_absolute() or not p.is_file() for p in paths):
            raise ValueError("Select one saved History item accessible on this workstation.")
        if len({(p.parent, p.suffix.lower()) for p in paths}) != 1:
            raise ValueError("Select a single file or a sequence of the same format in one folder.")
        if not workflow:
            from .media import MEDIA_EXTENSIONS
            if paths[0].suffix[1:].lower() not in MEDIA_EXTENSIONS:
                raise ValueError("Select a saved image, image sequence or video.")
        details = f"{self.launch['project']} · {self.launch['folder']} · {self.launch['task']}"
        question = QtWidgets.QMessageBox()
        question.setWindowTitle("Prepare AYON publish")
        question.setText("Open Publisher for this workflow?" if workflow else
                         f"Open Publisher for {len(paths)} selected file(s)?")
        question.setInformativeText(f"{details}\n{paths[0]}")
        question.setDetailedText("\n".join(map(str, paths)))
        question.setStandardButtons(QtWidgets.QMessageBox.Ok | QtWidgets.QMessageBox.Cancel)
        question.setDefaultButton(QtWidgets.QMessageBox.Cancel)
        if question.exec_() != QtWidgets.QMessageBox.Ok:
            return
        self.publish_item = {"kind": "workfile" if workflow else "render", "files": list(map(str, paths))}
        self.publisher = PublisherWindow()
        self.publisher.show()
