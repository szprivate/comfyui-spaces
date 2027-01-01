"""File boundary for Automation. Never accept a destination from a graph."""
import json
import os
from pathlib import Path
import shutil
import uuid


_OFFICIAL = (Path(__file__).resolve().parents[2] / "agentY-core" /
             "comfyui_workflow_templates_official" / "templates")


def _official_templates(name=None):
    """Only indexed official files. Never substitute customized or user workflows."""
    if not (_OFFICIAL / "index.json").is_file():
        raise ValueError("The ComfyUI templates package is unavailable.")
    groups = json.loads((_OFFICIAL / "index.json").read_text(encoding="utf-8"))
    result = []
    for group in groups:
        if group.get("moduleName", "default") != "default":
            continue
        items = []
        for item in group["templates"]:
            key = item["name"]
            if name is not None and name != key:
                continue
            path = _OFFICIAL / (key + ".json")
            if path.parent != _OFFICIAL or path.is_symlink() or not path.is_file():
                continue
            if name is not None:
                return json.loads(path.read_text(encoding="utf-8"))
            items.append({k: item[k] for k in ("name", "title", "tags", "models") if k in item})
        if items:
            result.append({"title": group["title"], "templates": items})
    if name is not None:
        raise ValueError("Unknown official ComfyUI template")
    return result


def process(body, folders, access):
    if not isinstance(body, dict):
        raise ValueError("Expected an object")
    action = body.get("action")
    if action == "templates":
        return _official_templates()
    if action == "template":
        if not isinstance(body.get("name"), str):
            raise ValueError("Missing template name")
        return _official_templates(body["name"])
    output = folders.get_output_directory()
    token = uuid.uuid4().hex
    if action in ("comp", "motion"):
        suffix = ".comp.json" if action == "comp" else ".mgscene.json"
        path = os.path.join(output, "automation", token + suffix)
        if not access.within(path, output):
            raise ValueError("Invalid automation folder")
        if action == "comp":
            from . import comp_io
            comp_io.write(path, body["data"])
        else:
            from . import mg_scene_io
            mg_scene_io.write(path, body["data"])
        return {"path": path}
    if action not in ("input", "resolve"):
        raise ValueError("Unknown action")
    source = body.get("source")
    if isinstance(source, dict):
        kind = source.get("type") or "output"
        if kind not in ("input", "output", "temp"):
            raise ValueError("Unknown media folder")
        root = folders.get_directory_by_type(kind)
        path = os.path.abspath(os.path.join(root, source.get("subfolder") or "", source["filename"]))
        if not access.within(path, root):
            raise ValueError("Invalid media location")
    elif isinstance(source, str):
        path = os.path.abspath(source)
    else:
        raise ValueError("Missing media")
    if not access.may_serve(path) or not os.path.isfile(path):
        raise ValueError("Missing or unavailable media: " + os.path.basename(path))
    # A preview disappears when ComfyUI clears temp. Keep a durable copy for
    # subsequent stages and review across sessions.
    preview = action == "resolve" and access.within(path, folders.get_directory_by_type("temp"))
    if action == "resolve" and not preview:
        return {"path": path, "size": os.path.getsize(path)}
    root = output if preview else folders.get_input_directory()
    if not preview and access.within(path, root):
        return {"name": os.path.relpath(path, root).replace(os.sep, "/")}
    name = "automation/" + token + os.path.splitext(path)[1]
    dest = os.path.join(root, name)
    if not access.within(dest, root):
        raise ValueError("Invalid automation folder")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(path, "rb") as src, open(dest, "xb") as dst:
        shutil.copyfileobj(src, dst)
    if preview:
        return {"path": dest, "size": os.path.getsize(dest)}
    return {"name": name}
