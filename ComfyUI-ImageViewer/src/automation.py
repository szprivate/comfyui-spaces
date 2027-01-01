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
    if action == "pixels":
        from .automation_media import pixels
        return pixels(body, output, access)
    if action in ("publish", "team", "fetch"):
        return _library(action, body.get("data"), output, access)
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
    if action=="editCopy":
        from . import timeline_io
        source = os.path.abspath(body["source"])
        dest = os.path.join(output, "automation", token+".otio")
        if not source.lower().endswith(".otio") or not access.is_allowed(source) or not access.within(dest,output):
            raise ValueError("Invalid timeline path")
        os.makedirs(os.path.dirname(dest),exist_ok=True)
        timeline_io.save_as(dest,source,body["edit"],may_use=access.is_allowed)
        return {"otio":dest}
    if action not in ("input", "resolve", "copy"):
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
    timeline = action=="copy" and path.lower().endswith(".otio") and access.is_allowed(path)
    if not (timeline or access.may_serve(path)) or not os.path.isfile(path):
        raise ValueError("Missing or unavailable media: " + os.path.basename(path))
    if action == "copy":
        ext = Path(path).suffix.lower()
        if ext not in (".png", ".jpg", ".jpeg", ".tif", ".tiff", ".webp", ".exr", ".wav", ".mp4", ".mov", ".mkv", ".otio", ".gif"):
            raise ValueError("Export a picture, sound, movie or OTIO timeline")
        dest = Path(output) / "automation" / (token + ext)
        if not access.within(str(dest), output):
            raise ValueError("Invalid automation folder")
        dest.parent.mkdir(exist_ok=True, parents=True)
        with open(path, "rb") as src, dest.open("xb") as dst:
            shutil.copyfileobj(src, dst)
        return {"result": str(dest)}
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

def _library(action, data, output, access):
    """Shared by artists on this viewer host. Append-only, explicit imports."""
    folder = Path(output) / "automation" / "library"
    if not access.within(str(folder / "item.json"), output):
        raise ValueError("Invalid library folder")

    def read(path):
        if path.is_symlink() or path.stat().st_size > 4_000_000 or not access.within(str(path), output):
            raise ValueError("Invalid library item")
        return json.loads(path.read_text(encoding="utf-8"))

    if action == "fetch":
        key = str(uuid.UUID(str(data))).replace("-", "")
        return read(folder / (key+".json"))
    if action == "team":
        rows = []
        for path in folder.glob("*.json"):
            try:
                entry = read(path)
                rows.append(dict(id=path.stem, name=entry["name"], version=entry["version"]))
            except (ValueError, KeyError, TypeError, OSError):
                continue
        return {"items": rows}
    if not isinstance(data, dict) or not isinstance(data.get("node"), dict) or data["node"].get("kind") != "group":
        raise ValueError("Only subgraphs can be published")
    name = data["name"]
    if not isinstance(name, str) or not name.strip() or len(name)>160:
        raise ValueError("Give the subgraph a short name")
    if type(data["version"]) is not int or data["version"]<1:
        raise ValueError("Invalid subgraph version")
    # Reserve one deterministic filename per version, even if two artists
    # publish from the same stale list at the same time.
    key = uuid.uuid5(uuid.NAMESPACE_URL, json.dumps([name, data["version"]])).hex
    payload = json.dumps({"id": key, "name": name, "version": data["version"],
                          "node": data["node"]}, allow_nan=False).encode()
    if len(payload) > 4_000_000:
        raise ValueError("Subgraph exceeds 4 MB")
    folder.mkdir(exist_ok=True, parents=True)
    try:
        with (folder / (key+".json")).open("xb") as fh:
            fh.write(payload)
    except FileExistsError as exc:
        raise ValueError("This version already exists. Publish again to use the next version.") from exc
    return {"id":key}
