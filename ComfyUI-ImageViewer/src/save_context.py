"""Resolve shot paths for Spaces Save and other ComfyUI output nodes at queue time."""
import json
import re
import sys

PATH_KEYS = ["pathRoot", "pathImages", "pathVideo", "pathMatte"]
# "auto": images for pictures and 3D files, videos for films.
KEY_CHOICES = ["auto"] + PATH_KEYS
AGENTY_CONTEXT_TYPE = "AgentYContext"


def _folder_of(d):
    if isinstance(d, dict):
        return d.get("folderPath") or d.get("folder_path")
    return None


def ayon_folder_path(ctx):
    """The folder path of a parsed AYON context: the active instance's, then any instance's,
    then one at the top or under ``context``. None without one."""
    if not isinstance(ctx, dict):
        return None
    inst = ctx.get("instances")
    if isinstance(inst, list):
        found = [i for i in inst if _folder_of(i)]
        for i in found:
            if i.get("active"):
                return _folder_of(i)
        if found:
            return _folder_of(found[0])
    return _folder_of(ctx) or _folder_of(ctx.get("context"))


def split_folder_path(folder_path):
    """'/03_sequences/spec/spec_0210' -> ('spec', 'spec_0210'); one part is the shot."""
    segs = [s for s in str(folder_path or "").replace("\\", "/").split("/") if s]
    if len(segs) >= 2:
        return segs[-2], segs[-1]
    if len(segs) == 1:
        return "", segs[0]
    return "", ""


def _ayon(nodes):
    for node in nodes:
        if not isinstance(node, dict) or node.get("mode") in (2, 4):
            continue
        if "ayon" not in str(node.get("class_type") or node.get("type") or "").lower():
            continue
        values = node.get("inputs") if "class_type" in node else node.get("widgets_values")
        if isinstance(values, dict):
            values = list(values.values())
        if not isinstance(values, list):
            continue
        for val in values:
            if isinstance(val, str) and "{" in val:
                try:
                    val = json.loads(val)
                except ValueError:
                    continue
            folder = ayon_folder_path(val)
            if isinstance(folder, str) and folder.strip():
                return folder
    return None


def _legacy_context(prompt):
    """{source, sequence, shot, folder} for the context the prompt names, or None."""
    if not isinstance(prompt, dict):
        return None
    for node in prompt.values():
        if not isinstance(node, dict) or node.get("class_type") != AGENTY_CONTEXT_TYPE:
            continue
        inputs = node.get("inputs") if isinstance(node.get("inputs"), dict) else {}
        seq = inputs.get("sequence") if isinstance(inputs.get("sequence"), str) else ""
        shot = inputs.get("shot") if isinstance(inputs.get("shot"), str) else ""
        seq, shot = seq.strip(), shot.strip()
        if shot:
            return {"source": "agenty", "sequence": seq, "shot": shot, "folder": f"{seq}/{shot}"}
    return None


def _workflow_context(info):
    workflow = info.get("workflow") if isinstance(info, dict) else None
    workflow = workflow if isinstance(workflow, dict) else {}
    extra = workflow.get("extra")
    return workflow, extra.get("imageViewerContext") if isinstance(extra, dict) else None


def find(prompt, extra_pnginfo=None):
    """Use the queued snapshot, never another browser's current selection."""
    workflow, settings = _workflow_context(extra_pnginfo)
    folder = _ayon(prompt.values()) if isinstance(prompt, dict) else None
    # Unconnected AYON nodes may only appear in the serialized canvas.
    if not folder and isinstance(workflow.get("nodes"), list):
        folder = _ayon(workflow["nodes"])
    # A launcher session can open a workfile copied from another task.
    # Its active task takes precedence over AYON nodes serialized in that file.
    if isinstance(settings, dict) and settings.get("launcher") is True:
        key = settings.get("ayonKey")
        if isinstance(key, str) and key.startswith("ayon:") and key.count("|") == 2:
            folder = key.split("|")[1]
    source = "ayon" if folder else "viewer"
    if not isinstance(settings, dict):
        settings = {} if folder else (_legacy_context(prompt) or {})
        if settings:
            source = "agenty"
    base = settings.get("base", "")
    if folder:
        seq, shot = split_folder_path(folder)
    else:
        seq, shot = settings.get("sequence", ""), settings.get("shot", "")
    if not all(isinstance(v, str) for v in (base, seq, shot)):
        return None
    base, seq, shot = base.strip().replace("\\", "/"), seq.strip(), shot.strip()
    if not shot:
        return None
    parts = (base.split("/") if base else []) + ([seq] if seq else []) + [shot]
    if any(not part.strip() or part.endswith((".", " ")) or
           any(c in part for c in '/\\:<>"|?*\0') for part in parts):
        raise ValueError("Invalid viewer context. Choose folders relative to output.")
    return {"source": source, "sequence": seq, "shot": shot,
            "folder": folder or f"{seq}/{shot}", "base": base}


def _versioned_path(root, shot, folder, version):
    v = f"v{int(version):03d}"
    return f"{root}{folder}/{v}/{shot.lower()}_{v}"


def build_paths(sequence, shot, version):
    """The paths the studio's Set Path / Get Path nodes build, letter for letter."""
    root = f"./{sequence}/{shot}/"
    return {
        "pathRoot": root,
        "pathImages": _versioned_path(root, shot, "images", version) + "_",
        "pathVideo": _versioned_path(root, shot, "videos", version) + "_",
        "pathMatte": _versioned_path(root, shot, "mattes", version) + "_",
    }


def prefix_for(ctx, path_key="auto", version=1, suffix="", film=False, sequence=False):
    """The filename_prefix a context gives, or None without a context.

    The leading "./" is dropped (ComfyUI would hand it on as part of the subfolder). For an
    image sequence the trailing "_" of an empty suffix is dropped too, so frames are
    ``<shot>_v001.1001.exr`` rather than ``<shot>_v001_.1001.exr``."""
    if not ctx:
        return None
    key = path_key if path_key in PATH_KEYS else ("pathVideo" if film else "pathImages")
    try:
        version = max(1, min(999, int(version)))
    except (TypeError, ValueError):
        version = 1
    out = build_paths(ctx.get("sequence", ""), ctx.get("shot", ""), version)[key] + str(suffix or "")
    if out.endswith("/"):                  # the shot's root folder alone names no file
        out += f"{ctx.get('shot', '').lower()}_v{version:03d}"
    while out.startswith("./"):
        out = out[2:]
    out = out.lstrip("/")
    if sequence:
        out = out.rstrip("_") or out
    if any(c in str(suffix or "") for c in "/\\:\0"):
        raise ValueError("Context suffix must be a filename fragment")
    return f"{ctx['base']}/{out}" if ctx.get("base") else out


_SPACES_SAVERS = {"ImageViewerSend", "bEpicSendToViewer"}
_MOVIE = re.compile(r"video|webm|mp4|mov$|mkv|avi$|animated|gif", re.I)


def _other_saver(kind, inputs):
    # A connection is a [node, slot] pair. It expresses an explicit naming
    # strategy and must stay connected. Never enable a preview-only writer.
    if not isinstance(inputs.get("filename_prefix"), str):
        return False
    if inputs.get("save_output") is False or inputs.get("save_to_output") is False:
        return False
    if "preview" in kind.lower():
        return False
    # Some custom savers pass the media on without declaring OUTPUT_NODE.
    registry = getattr(sys.modules.get("nodes"), "NODE_CLASS_MAPPINGS", {})
    return ("save" in kind.lower() or kind == "VHS_VideoCombine"
            or getattr(registry.get(kind), "OUTPUT_NODE", False))


def _output_folder(kind, inputs):
    # VHS uses e.g. "video/h264-mp4" or "image/gif". Some multi-format
    # writers accept both pictures and films, so check the format first.
    fmt = inputs.get("file_format") or inputs.get("format")
    if isinstance(fmt, str) and _MOVIE.search(fmt):
        return "videos"
    name = kind.lower()
    if "mask" in name or "matte" in name:
        return "mattes"
    if isinstance(fmt, str) and fmt.lower().lstrip(".") in (
            "png", "jpg", "jpeg", "tiff", "tif", "exr", "webp", "dpx", "tga"):
        return "images"
    if _MOVIE.search(kind) or "video" in inputs:
        return "videos"
    if "audio" in name or ("audio" in inputs and "images" not in inputs):
        return "audio"
    if "latent" in name:
        return "latents"
    if "text" in name:
        return "text"
    if any(word in name for word in ("mesh", "3d", "glb", "gltf", "obj", "ply", "stl")):
        return "3d"
    if any(word in name for word in ("checkpoint", "lora", "model", "vae", "clip")):
        return "models"
    return "images"


def prepare_save_nodes(data):
    """Route only the execution prompt. Leave the workflow and its widgets untouched."""
    prompt = data.get("prompt")
    if not isinstance(prompt, dict):
        return data
    extra = data.get("extra_data")
    info = extra.get("extra_pnginfo") if isinstance(extra, dict) else None
    _, settings = _workflow_context(info)
    route = not isinstance(settings, dict) or settings.get("routeOutputs") is not False
    others = []
    for node in prompt.values():
        if not isinstance(node, dict):
            continue
        kind, inputs = node.get("class_type"), node.get("inputs")
        if not isinstance(kind, str) or not isinstance(inputs, dict):
            continue
        if kind in _SPACES_SAVERS:
            inputs["save_to_output"] = True
            # Requeued Spaces Save prompts can carry an old cache key.
            node.pop("is_changed", None)
        elif route and _other_saver(kind, inputs):
            others.append(node)
    if others:
        ctx = find(prompt, info)
        if ctx:
            root = "/".join(filter(None, (ctx["base"], ctx["sequence"], ctx["shot"]))) + "/"
            for node in others:
                inputs = node["inputs"]
                folder = _output_folder(node["class_type"], inputs)
                # ComfyUI's savers append their own underscore and counter.
                inputs["filename_prefix"] = _versioned_path(root, ctx["shot"], folder, 1)
    return data
