"""One private mailbox per desktop process. No listener on the network."""
import json
import os
from pathlib import Path
import time
import uuid


def launch_context(env):
    keys = ("AYON_PROJECT_NAME", "AYON_FOLDER_PATH", "AYON_TASK_NAME")
    project, folder, task = (env.get(key, "").strip() for key in keys)
    folder = folder.replace("\\", "/").rstrip("/")
    if not all((project, folder, task)) or "|" in project + folder + task:
        raise ValueError("Launch Spaces from a project, folder and task in AYON.")
    return {"project": project, "folder": folder, "task": task}


def desktop(env, directory):
    root = Path(env.get("SPACES_ROOT", "")).expanduser()
    app = root / "desktop"
    runtime = app / "node_modules" / "electron"
    if not root.is_absolute() or not (app / "ayon.cjs").is_file():
        raise ValueError("Set SPACES_ROOT to the absolute path of the Spaces checkout with AYON support.")
    marker = runtime / "path.txt"
    binary = runtime / "dist" / marker.read_text().strip() if marker.is_file() else None
    if not binary or not binary.is_file():
        raise RuntimeError("Run the Spaces desktop installer once on this workstation.")
    # Keep AYON's login and Python runtime in the Launcher process.
    child_env = {k: v for k, v in env.items()
                 if not k.upper().startswith(("AYON_", "AVALON_", "PYTHON", "QT_", "PYSIDE", "PYBLISH_"))
                 and k != "ELECTRON_RUN_AS_NODE"}
    child_env["SPACES_AYON_SESSION"] = str(directory)
    return [str(binary), str(app), "--resume-build"], child_env


def read_graph(path):
    with open(path, encoding="utf-8-sig") as stream:
        graph = json.load(stream)
    if not isinstance(graph, dict) or not isinstance(graph.get("nodes"), list):
        raise ValueError(f"{path} is not a ComfyUI UI workflow.")
    return graph


def latest(items):
    # Use AYON's task-specific workfile records and template version parsing.
    # A stray settings.json in a work directory is not a workfile.
    candidates = []
    for item in items:
        path = Path(item.filepath)
        if item.version is None or path.suffix.lower() != ".json" or not path.is_file():
            continue
        candidates.append((int(item.version), path.stat().st_mtime_ns, path))
    return max(candidates)[2] if candidates else None


def write_json(path, data, *, replace=False):
    """Stage complete JSON beside the destination, never overwrite a new version."""
    temp = path.with_name("." + uuid.uuid4().hex + ".tmp")
    try:
        with temp.open("x", encoding="utf-8") as stream:
            json.dump(data, stream, ensure_ascii=False, allow_nan=False)
        if replace:
            os.replace(temp, path)
        else:
            # Reserve the name exclusively, including on shares without hard links.
            with path.open("xb"):
                pass
            try:
                os.replace(temp, path)
            except OSError:
                path.unlink(missing_ok=True)
                raise
    finally:
        temp.unlink(missing_ok=True)


class Session:
    def __init__(self, directory, process):
        self.directory = directory
        self.process = process

    def call(self, operation, payload=None, timeout=90):
        key = uuid.uuid4().hex
        request = self.directory / f"request-{key}.json"
        response = self.directory / f"result-{key}.json"
        write_json(request, {"op": operation, "payload": payload}, replace=True)
        deadline = time.monotonic() + timeout
        try:
            while not response.exists():
                if self.process.poll() is not None:
                    raise RuntimeError("Spaces has closed.")
                if time.monotonic() >= deadline:
                    raise TimeoutError(f"Spaces did not respond to {operation}. Check the desktop window.")
                time.sleep(.05)
            result = json.loads(response.read_text(encoding="utf-8"))
            if result.get("error"):
                raise RuntimeError(result["error"])
            return result.get("value")
        finally:
            request.unlink(missing_ok=True)
            response.unlink(missing_ok=True)
