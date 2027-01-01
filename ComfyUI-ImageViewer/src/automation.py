"""File boundary for Automation. Never accept a destination from a graph."""
import os
import shutil
import uuid


def process(body, folders, access):
    if not isinstance(body, dict):
        raise ValueError("Expected an object")
    action = body.get("action")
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
