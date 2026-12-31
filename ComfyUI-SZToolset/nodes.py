import torch
import psutil
import os
import re
import ast
import io
import json
import math
import asyncio
import operator
import random
import numpy as np
from PIL import Image
import folder_paths
import torch.nn.functional as F
try:
    import PyOpenColorIO as ocio
except ImportError as e:
    raise ImportError(
        "Spaces Color Transform requires PyOpenColorIO. "
        "Install it with: pip install opencolorio"
    ) from e
from server import PromptServer
from aiohttp import web
from . import sz_media
from .sz_anim import Animation, anim_input
try:
    from comfy.comfy_types.node_typing import IO
except Exception:
    IO = None
try:
    import pynvml
    pynvml.nvmlInit()
    HAS_NVML = True
except:
    HAS_NVML = False

# Global dictionary to store paths
SZ_PATHS_STORE = {}


def _sz_build_paths(SequenceName, ShotName, Version):
    """Build the Spaces path dictionary from a sequence / shot / version.

    Shared by SZSetPath and get_path_ayon so both produce identical paths:
    a root ``./<Seq>/<Shot>/`` plus images / videos / mattes subfolders that
    carry the ``v###`` version and a ``<shot>_v###_`` filename prefix.
    """
    version_str = f"v{int(Version):03d}"
    shot_name_lower = ShotName.lower()
    pathRoot = f"./{SequenceName}/{ShotName}/"
    filename_prefix = f"{shot_name_lower}_{version_str}_"
    return {
        "pathRoot": pathRoot,
        "pathImages": f"{pathRoot}images/{version_str}/{filename_prefix}",
        "pathVideo": f"{pathRoot}videos/{version_str}/{filename_prefix}",
        "pathMatte": f"{pathRoot}mattes/{version_str}/{filename_prefix}",
    }


class SZSetPath:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "paths_id": ("STRING", {"default": "default_paths"}),
                "SequenceName": ("STRING", {"default": "SEQ"}),
                "ShotName": ("STRING", {"default": "SHOT"}),
                "Version": ("INT", {"default": 1, "min": 1, "max": 999}),
            }
        }

    RETURN_TYPES = ()
    OUTPUT_NODE = True
    FUNCTION = "set_paths"
    CATEGORY = "Spaces/Tools/Image"

    def set_paths(self, paths_id, SequenceName, ShotName, Version):
        SZ_PATHS_STORE[paths_id] = _sz_build_paths(SequenceName, ShotName, Version)
        return ()

class SZGetPath:
    PATH_KEYS = ["pathRoot", "pathImages", "pathVideo", "pathMatte"]
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "paths_id": ("STRING", {"default": "default_paths"}),
                "path_key": (cls.PATH_KEYS, ),
                "suffix": ("STRING", {"default": ""}),
            }
        }

    RETURN_TYPES = ("STRING",)
    FUNCTION = "get_path"
    CATEGORY = "Spaces/Tools/Image"

    def get_path(self, paths_id, path_key, suffix):
        paths_to_use = SZ_PATHS_STORE.get(paths_id, {})
        if not paths_to_use:
            print(f"\033[93mWarning: [Spaces Get Path] Path ID '{paths_id}' not found. Has the corresponding Spaces Set Path node executed?\033[0m")
        return (f"{paths_to_use.get(path_key, '')}{suffix}",)

    # ------------------------------------------------------------------
    # helper exposed to JS via HTTP endpoint / PromptServer event
    # ------------------------------------------------------------------
    def open_explorer(self, paths_id, path_key, suffix):
        """Compute the path for the given keys and open it in Windows Explorer.

        This method mimics the behaviour of :py:meth:`get_path`, but it also
        resolves the result relative to whatever output directory ComfyUI
        is using (usually provided by :mod:`folder_paths`). The method is
        intentionally safe to call even if the workflow has not been
        executed; missing path IDs simply fall back to an empty string.
        """
        paths_to_use = SZ_PATHS_STORE.get(paths_id, {})
        rel = f"{paths_to_use.get(path_key, '')}{suffix}"

        try:
            # honor ComfyUI's configured output directory
            base = folder_paths.get_output_directory()
        except Exception:
            # fallback to temp or cwd if the helper module isn't available
            try:
                base = folder_paths.get_temp_directory()
            except Exception:
                base = os.getcwd()

        full = os.path.abspath(os.path.join(base, rel))
        if os.path.isdir(full):
            target_dir = full
        else:
            target_dir = os.path.dirname(full) or base

        # make sure the directory exists so Explorer can open it
        try:
            os.makedirs(target_dir, exist_ok=True)
        except Exception:
            pass

        try:
            os.startfile(target_dir)
        except Exception as e:
            print(f"[Spaces Get Path] unable to open explorer for {target_dir}: {e}")
        return ()

# ---------------------------------------------------------------------------
# HTTP endpoint: open a path in Windows Explorer
# ---------------------------------------------------------------------------
try:
    @PromptServer.instance.routes.post("/sztoolset/open_path")
    async def _sz_open_path(request):
        try:
            data = await request.json()
        except Exception:
            data = {}
        paths_id = data.get("paths_id", "default_paths")
        path_key = data.get("path_key", "pathRoot")
        suffix   = data.get("suffix", "")

        paths_to_use = SZ_PATHS_STORE.get(paths_id, {})
        if not paths_to_use:
            msg = f"Path ID '{paths_id}' not found. Run the workflow first."
            print(f"[Spaces Get Path] {msg}")
            return web.json_response({"status": "error", "message": msg}, status=404)

        # The stored path is either a directory root (ends with "/") or a filename prefix.
        # Resolve against ComfyUI's output directory:
        #   - directory root  e.g. "./spec/spec_0030/"             → use the resolved dir directly
        #   - filename prefix e.g. "./spec/spec_0030/images/v012/spec_0030_v012_" → take dirname
        rel = paths_to_use.get(path_key, "") + suffix
        try:
            base = folder_paths.get_output_directory()
        except Exception:
            base = os.getcwd()

        full = os.path.abspath(os.path.join(base, rel))
        target_dir = full if rel.endswith(("/", "\\")) else os.path.dirname(full)
        print(f"[Spaces Get Path] base={base!r}  rel={rel!r}  →  {target_dir}")

        try:
            os.makedirs(target_dir, exist_ok=True)
        except Exception:
            pass

        try:
            os.startfile(target_dir)
            status = "ok"
        except Exception as e:
            print(f"[Spaces Get Path] unable to open explorer for {target_dir}: {e}")
            status = str(e)

        return web.json_response({"status": status, "path": target_dir})
except Exception as _e:
    print(f"[Spaces Get Path] could not register /sztoolset/open_path route: {_e}")


# ---------------------------------------------------------------------------
# get_path_ayon  --  like SZGetPath, but reads Sequence / Shot from an AYON
# context node in the workflow instead of a manual SZSetPath node
# ---------------------------------------------------------------------------
def _sz_pick_folderpath(d):
    """A folder path out of a dict, accepting both AYON spellings.

    Publish instances use camelCase ``folderPath``; the "AYON Context" node
    uses snake_case ``folder_path``. Returns the value or None.
    """
    if isinstance(d, dict):
        return d.get("folderPath") or d.get("folder_path")
    return None


def _sz_ayon_folderpath_from_context(ctx):
    """Pull a folder path out of a parsed AYON context/publish dict.

    Handles both shapes seen in the wild:
      * the publish-context shape -- a list of ``instances`` each carrying a
        camelCase ``folderPath``; and
      * the "AYON Context" node shape -- a snake_case ``folder_path`` nested
        under a ``context`` key, with an empty ``instances`` list.

    Prefers the active instance, then any instance with a folder path, then a
    folder path at the top level or under ``context``. Returns None when
    nothing usable is present.
    """
    if not isinstance(ctx, dict):
        return None
    instances = ctx.get("instances")
    if isinstance(instances, list):
        with_folder = [i for i in instances if _sz_pick_folderpath(i)]
        for inst in with_folder:
            if inst.get("active"):
                return _sz_pick_folderpath(inst)
        if with_folder:
            return _sz_pick_folderpath(with_folder[0])
    return _sz_pick_folderpath(ctx) or _sz_pick_folderpath(ctx.get("context"))


def _sz_split_folderpath(folder_path):
    """'/03_sequences/spec/spec_0210' -> ('spec', 'spec_0210').

    The last two path segments are the sequence and shot; a single segment is
    treated as the shot with an empty sequence.
    """
    segs = [s for s in str(folder_path).replace("\\", "/").split("/") if s]
    if len(segs) >= 2:
        return segs[-2], segs[-1]
    if len(segs) == 1:
        return "", segs[0]
    return "", ""


def _sz_find_ayon_context(prompt):
    """Search the workflow prompt for a node holding an AYON context JSON
    string and return the parsed dict, or None.

    Every node's widget values live under ``node["inputs"]`` in the prompt, so
    we parse each string value and keep the first that has an AYON shape (an
    instance with a folderPath). A node whose class name mentions "ayon" or
    "context" wins over an incidental match elsewhere in the graph.
    """
    if not isinstance(prompt, dict):
        return None
    fallback = None
    for node in prompt.values():
        if not isinstance(node, dict):
            continue
        class_type = str(node.get("class_type", "")).lower()
        inputs = node.get("inputs", {})
        if not isinstance(inputs, dict):
            continue
        for val in inputs.values():
            if not isinstance(val, str) or "{" not in val:
                continue
            try:
                parsed = json.loads(val)
            except (ValueError, TypeError):
                continue
            if _sz_ayon_folderpath_from_context(parsed) is None:
                continue
            if "ayon" in class_type or "context" in class_type:
                return parsed
            if fallback is None:
                fallback = parsed
    return fallback


# Last "path" output per get_path_ayon node id, so the node's "Open in Explorer"
# button can open exactly what was exported on the most recent run.
SZ_AYON_LAST_PATH = {}


def _sz_open_dir_for_rel(rel):
    """Resolve a relative Spaces path against ComfyUI's output directory and open
    the containing folder in Windows Explorer. Path prefixes ending in a
    separator are opened as-is; filename prefixes open their parent directory.
    Returns the folder that was opened."""
    try:
        base = folder_paths.get_output_directory()
    except Exception:
        base = os.getcwd()
    full = os.path.abspath(os.path.join(base, rel))
    target_dir = full if rel.endswith(("/", "\\")) else os.path.dirname(full)
    try:
        os.makedirs(target_dir, exist_ok=True)
    except Exception:
        pass
    os.startfile(target_dir)
    return target_dir


class get_path_ayon:
    """Spaces Get Path (AYON): like SZGetPath, but the SequenceName / ShotName
    come from an AYON context node in the workflow rather than a manual
    SZSetPath node.

    The AYON context node holds a one-line JSON string (the publish context).
    This node finds it in the prompt automatically, takes the folder path
    (e.g. ``/03_sequences/spec/spec_0210``) and splits its last two segments
    into ``<SequenceName>/<ShotName>``. The Version and suffix are set on this
    node. There is no input to wire -- the AYON context node exposes no output,
    so the context is always discovered by searching the workflow.
    """

    PATH_KEYS = ["pathRoot", "pathImages", "pathVideo", "pathMatte"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "path_key": (cls.PATH_KEYS, ),
                "Version": ("INT", {"default": 1, "min": 1, "max": 999}),
                "suffix": ("STRING", {"default": ""}),
            },
            "hidden": {
                "prompt": "PROMPT",
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("STRING", "STRING", "STRING")
    RETURN_NAMES = ("path", "SequenceName", "ShotName")
    FUNCTION = "get_path"
    CATEGORY = "Spaces/Tools/Image"

    @classmethod
    def IS_CHANGED(cls, path_key, Version, suffix, prompt=None, unique_id=None):
        # The context comes from another node in the prompt, not our own
        # widgets, so return a token that changes exactly when the output would,
        # keeping caching correct without pinning to stale paths.
        ctx = _sz_find_ayon_context(prompt)
        folder_path = _sz_ayon_folderpath_from_context(ctx) if ctx else ""
        return f"{folder_path}|{path_key}|{Version}|{suffix}"

    def get_path(self, path_key, Version, suffix, prompt=None, unique_id=None):
        ctx = _sz_find_ayon_context(prompt)
        if ctx is None:
            print("\033[93m[get_path_ayon] No AYON context found in the "
                  "workflow. Add an AYON context node to the graph.\033[0m")
            return self._store("", unique_id)

        folder_path = _sz_ayon_folderpath_from_context(ctx)
        if not folder_path:
            print("\033[93m[get_path_ayon] AYON context has no folderPath on any "
                  "instance.\033[0m")
            return self._store("", unique_id)

        SequenceName, ShotName = _sz_split_folderpath(folder_path)
        paths = _sz_build_paths(SequenceName, ShotName, Version)
        result = f"{paths.get(path_key, '')}{suffix}"
        print(f"[get_path_ayon] {folder_path} -> {SequenceName}/{ShotName}  "
              f"[{path_key}] = {result}")
        return self._store(result, unique_id, SequenceName, ShotName)

    @staticmethod
    def _store(path, unique_id, SequenceName="", ShotName=""):
        """Remember the last resolved path per node so the 'Open in Explorer'
        button (see the /sztoolset/open_ayon_path route) can open it."""
        if unique_id is not None:
            SZ_AYON_LAST_PATH[str(unique_id)] = path
        return (path, SequenceName, ShotName)


# ---------------------------------------------------------------------------
# HTTP endpoint: open a get_path_ayon node's "path" output in Windows Explorer
# ---------------------------------------------------------------------------
try:
    @PromptServer.instance.routes.post("/sztoolset/open_ayon_path")
    async def _sz_open_ayon_path(request):
        try:
            data = await request.json()
        except Exception:
            data = {}
        node_id = str(data.get("node_id", ""))

        rel = SZ_AYON_LAST_PATH.get(node_id)
        if not rel:
            msg = ("No path yet for this node. Run the workflow once so the AYON "
                   "path is resolved, then try again.")
            print(f"[get_path_ayon] {msg}")
            return web.json_response({"status": "error", "message": msg}, status=404)

        try:
            target_dir = _sz_open_dir_for_rel(rel)
            print(f"[get_path_ayon] open explorer: {rel!r}  ->  {target_dir}")
            return web.json_response({"status": "ok", "path": target_dir})
        except Exception as e:
            print(f"[get_path_ayon] unable to open explorer: {e}")
            return web.json_response({"status": "error", "message": str(e)}, status=500)
except Exception as _e:
    print(f"[get_path_ayon] could not register /sztoolset/open_ayon_path route: {_e}")


class SZVaceKeyframeReplacer:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "keyframes": ("IMAGE",),
                "keyframe_indices": ("STRING", {"default": "0,10,20"}),
                "video": ("IMAGE",),
                "reverse_output": ("BOOLEAN", {"default": False}),
            }
        }
    RETURN_TYPES = ("IMAGE", "MASK")
    RETURN_NAMES = ("control_video", "control_mask")
    FUNCTION = "generate_keyframes"
    CATEGORY = "Spaces/Tools/Image"
    
    def generate_keyframes(self, keyframes, keyframe_indices, video, reverse_output):
        num_frames = video.shape[0]
        last_frame_idx = num_frames - 1
        try:
            raw_indices = [int(idx.strip()) for idx in keyframe_indices.split(',')]
            indices = [last_frame_idx if idx == -1 else idx for idx in raw_indices]
        except ValueError:
            raise ValueError("keyframe_indices must be comma-separated integers")
        
        output_video = video.clone()
        mask_sequence = torch.ones((num_frames, video.shape[1], video.shape[2]), dtype=torch.float32, device=video.device)
        
        for keyframe, idx in zip(keyframes, indices):
            output_video[idx] = keyframe
            mask_sequence[idx] = torch.zeros((video.shape[1], video.shape[2]), dtype=torch.float32, device=video.device)
        
        if reverse_output:
            output_video = torch.flip(output_video, [0])
            mask_sequence = torch.flip(mask_sequence, [0])
        return (output_video, mask_sequence)

class SZMerge:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                # Slot order is source (A) first, then destination (B): matches Nuke's
                # A-over-B convention. The keys stay "source"/"destination" so existing
                # workflows keep their connections; the js extension relabels the slots
                # to "A"/"B" by name. Existing saved nodes reload in their original
                # order (cosmetic only) — do not reorder live slots.
                "source": ("IMAGE",),
                "destination": ("IMAGE",),
                "operation": (["over", "under", "plus", "minus", "from", "multiply", "screen", "overlay", "hard-light", "soft-light", "divide", "exclusion", "difference", "average", "geometric", "hypot", "max", "min", "atop", "in", "out", "mask", "stencil", "copy", "color-dodge", "color-burn"], {"default": "over"}),
                "mix": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01}),
            },
            "optional": {"mask": ("MASK",), **anim_input(s.ANIMATABLE)}
        }
    ANIMATABLE = ("mix",)
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "merge"
    CATEGORY = "Spaces/Tools/Image"

    def merge(self, source, destination, operation, mix, mask=None, animation=""):
        B, A = destination.clone(), source.clone()

        # Harmonize channels to prevent tensor size mismatch.
        # The node's logic assumes RGB, so we'll strip alpha if present.
        if A.shape[3] > 3:
            A = A[:, :, :, :3]
        if B.shape[3] > 3:
            B = B[:, :, :, :3]

        if A.shape[1:2] != B.shape[1:2]:
            A = F.interpolate(A.permute(0, 3, 1, 2), size=(B.shape[1], B.shape[2]), mode='bilinear').permute(0, 2, 3, 1)
        
        # For Porter-Duff ops, we assume opaque inputs (alpha = 1.0) as we are dealing with RGB.
        alpha_A = 1.0
        alpha_B = 1.0

        if operation == "over": res = A + B * (1 - alpha_A)
        elif operation == "under": res = B + A * (1 - alpha_B)
        elif operation == "plus": res = A + B
        elif operation == "minus": res = B - A
        elif operation == "from": res = A - B
        elif operation == "multiply": res = A * B
        elif operation == "screen": res = 1 - (1 - A) * (1 - B)
        elif operation == "overlay": res = torch.where(B < 0.5, 2 * A * B, 1 - 2 * (1 - A) * (1 - B))
        elif operation == "hard-light": res = torch.where(A < 0.5, 2 * A * B, 1 - 2 * (1 - A) * (1 - B))
        elif operation == "soft-light":
            D_B = torch.where(B < 0.25, ((16*B - 12)*B + 4)*B, torch.sqrt(B))
            res = torch.where(A < 0.5, B - (1 - 2*A)*B*(1-B), B + (2*A - 1)*(D_B - B))
        elif operation == "divide": res = B / torch.clamp(A, min=1e-6)
        elif operation == "exclusion": res = A + B - 2 * A * B
        elif operation == "difference": res = torch.abs(A - B)
        elif operation == "average": res = (A + B) / 2.0
        elif operation == "geometric": res = 2 * A * B / torch.clamp(A + B, min=1e-6)
        elif operation == "hypot": res = torch.sqrt(A**2 + B**2)
        elif operation == "max": res = torch.max(A, B)
        elif operation == "min": res = torch.min(A, B)
        elif operation == "atop": res = A * alpha_B + B * (1 - alpha_A)
        elif operation == "in": res = A * alpha_B
        elif operation == "out": res = A * (1 - alpha_B)
        elif operation == "mask": res = B * alpha_A
        elif operation == "stencil": res = B * (1 - alpha_A)
        elif operation == "copy": res = A
        elif operation == "color-dodge": res = B / torch.clamp(1 - A, min=1e-6)
        elif operation == "color-burn": res = 1 - (1 - B) / torch.clamp(A, min=1e-6)
        else: res = A # Default to 'copy' which is 'over' with alpha=1

        # [N,1,1,1] when keyed, one mix per frame of the result.
        mix = Animation(animation).frames("mix", mix, res.shape[0], res.device, res.dtype)
        out = (res * mix) + (B * (1 - mix))
        if mask is not None:
            m = F.interpolate(mask.reshape((-1, 1, mask.shape[-2], mask.shape[-1])), size=(B.shape[1], B.shape[2]), mode='bilinear').permute(0, 2, 3, 1).repeat(1, 1, 1, B.shape[3])
            out = m * out + (1 - m) * B
        return (torch.clamp(out, 0.0, 1.0),)


class SZConstant:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "width": ("INT", {"default": 512, "min": 1, "max": 8192}),
                "height": ("INT", {"default": 512, "min": 1, "max": 8192}),
                "red": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1.0, "step": 0.001}),
                "green": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1.0, "step": 0.001}),
                "blue": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1.0, "step": 0.001}),
                "batch_size": ("INT", {"default": 1, "min": 1, "max": 64}),
            },
            "optional": anim_input(s.ANIMATABLE),
        }
    ANIMATABLE = ("red", "green", "blue")
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "generate"
    CATEGORY = "Spaces/Tools/Image"

    def generate(self, width, height, red, green, blue, batch_size, animation=""):
        anim = Animation(animation)
        image = torch.full((batch_size, height, width, 3), 0.0)
        for c, (name, value) in enumerate((("red", red), ("green", green), ("blue", blue))):
            image[:, :, :, c] = anim.frames(name, value, batch_size)[:, :, :, 0]
        return (image,)

class SZShuffle:
    @classmethod
    def INPUT_TYPES(s):
        sources = ["red", "green", "blue", "alpha", "black", "white"]
        mask_sources = ["red", "green", "blue", "alpha", "black", "white", "off"]
        
        return {
            "required": {
                "image": ("IMAGE",),
                "out_red": (sources, {"default": "red"}),
                "out_green": (sources, {"default": "green"}),
                "out_blue": (sources, {"default": "blue"}),
                "out_mask": (mask_sources, {"default": "alpha"}), # Controls the output Mask
            },
            "optional": {
                "mask": ("MASK",), # Acts as the Input Alpha channel
            }
        }
    
    RETURN_TYPES = ("IMAGE", "MASK")
    RETURN_NAMES = ("image", "mask")
    FUNCTION = "shuffle"
    CATEGORY = "Spaces/Tools/Image"

    def shuffle(self, image, out_red, out_green, out_blue, out_mask, mask=None):
        B, H, W, C = image.shape
        r = image[..., 0]
        g = image[..., 1]
        b = image[..., 2]
        if mask is None:
            a = torch.ones((B, H, W), device=image.device)
        else:
            # Ensure mask matches image batch/dimensions
            a = mask.reshape((-1, 1, mask.shape[-2], mask.shape[-1]))
            if a.shape[0] != B or a.shape[2:] != (H, W):
                 a = F.interpolate(a, size=(H, W), mode='nearest')
                 if a.shape[0] != B:
                     a = a.repeat(B, 1, 1, 1)
            a = a.squeeze(1) # [B, H, W]
        zeros = torch.zeros((B, H, W), device=image.device)
        ones = torch.ones((B, H, W), device=image.device)
        source_map = {
            "red": r,
            "green": g,
            "blue": b,
            "alpha": a,
            "black": zeros,
            "white": ones
        }
        # Build Output Image (RGB)
        out_img = torch.stack([
            source_map[out_red],
            source_map[out_green],
            source_map[out_blue]
        ], dim=-1)

        # Build Output Mask (Alpha)
        if out_mask == "off":
            out_alpha = ones
        else:
            out_alpha = source_map[out_mask]

        return (out_img, out_alpha)
    
class SZChannelMerge:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "B": ("MASK",),  # Background Mask
                "A": ("MASK",),  # Foreground Mask
                "operation": (["union", "intersection", "stencil", "minus", "plus", "xor"], {"default": "union"}),
                "mix": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01}),
            }
        }
    RETURN_TYPES = ("MASK",)
    FUNCTION = "combine"
    CATEGORY = "Spaces/Tools/Image"

    def combine(self, B, A, operation, mix):
        if A.shape != B.shape:
            A_res = A.unsqueeze(0) if len(A.shape) == 2 else A
            A_res = F.interpolate(A_res.unsqueeze(1), size=(B.shape[-2], B.shape[-1]), mode='bilinear').squeeze(1)
            A = A_res.squeeze(0) if len(B.shape) == 2 else A_res

        if operation == "union": res = A + B - (A * B)
        elif operation == "intersection": res = A * B
        elif operation == "stencil": res = B * (1 - A)
        elif operation == "minus": res = B - A
        elif operation == "plus": res = A + B
        elif operation == "xor": res = A + B - 2 * (A * B)
        else: res = A

        out = (res * mix) + (B * (1 - mix))
        return (torch.clamp(out, 0.0, 1.0),)

class SZReformat:
    FORMAT_RESOLUTIONS = {
        "SD": (640, 480),
        "HD": (1920, 1080),
        "720p": (1280, 720),
        "480p": (720, 480),
        "4K": (3840, 2160),
        "8K": (7680, 4320),
    }

    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "image": ("IMAGE",),
                "format": (["Custom"] + list(s.FORMAT_RESOLUTIONS.keys()), {"default": "Custom"}),
                "width": ("INT", {"default": 1024, "min": 8, "max": 8192}),
                "height": ("INT", {"default": 1024, "min": 8, "max": 8192}),
                "resize_type": (["width", "height", "fit", "fill", "crop", "to_format"], {"default": "to_format"}),
                "filter": (["nearest", "bilinear", "bicubic"], {"default": "bilinear"}),
                "divisible_by": ("INT", {"default": 0, "min": 0, "max": 256, "step": 1}),
            },
            "optional": {
                "mask": ("MASK",),
            }
        }
    RETURN_TYPES = ("IMAGE", "MASK")
    FUNCTION = "reformat"
    CATEGORY = "Spaces/Tools/Image"

    @staticmethod
    def crop_to_format(samples, target_w, target_h):
        # samples is [B, C, H, W]. Center crop to the format, padding with black
        # where the source is smaller than the format.
        _, _, src_h, src_w = samples.shape
        crop_w = min(src_w, target_w)
        crop_h = min(src_h, target_h)
        off_x = (src_w - crop_w) // 2
        off_y = (src_h - crop_h) // 2
        out = samples[:, :, off_y:off_y + crop_h, off_x:off_x + crop_w]

        if crop_w < target_w or crop_h < target_h:
            pad_left = (target_w - crop_w) // 2
            pad_top = (target_h - crop_h) // 2
            out = F.pad(
                out,
                (pad_left, target_w - crop_w - pad_left, pad_top, target_h - crop_h - pad_top),
                mode='constant', value=0.0
            )
        return out

    def reformat(self, image, format, width, height, resize_type, filter, divisible_by, mask=None):
        # Image input is [B, H, W, C] -> Permute to [B, C, H, W] for interpolate
        samples = image.permute(0, 3, 1, 2)
        batch_size, _, old_h, old_w = samples.shape

        # Determine the base target dimensions from the format dropdown or custom inputs
        if format == "Custom":
            base_w, base_h = width, height
        else:
            base_w, base_h = self.FORMAT_RESOLUTIONS[format]

        target_w, target_h = base_w, base_h

        # Calculate final dimensions based on resize_type
        if resize_type == "width":
            final_w = base_w
            final_h = int(old_h * (final_w / old_w)) if old_w > 0 else base_h
        elif resize_type == "height":
            final_h = base_h
            final_w = int(old_w * (final_h / old_h)) if old_h > 0 else base_w
        elif resize_type == "fit":
            if old_w > 0 and old_h > 0:
                scale = min(base_w / old_w, base_h / old_h)
                final_w, final_h = int(old_w * scale), int(old_h * scale)
            else:
                final_w, final_h = base_w, base_h
        elif resize_type == "fill":
            if old_w > 0 and old_h > 0:
                scale = max(base_w / old_w, base_h / old_h)
                final_w, final_h = int(old_w * scale), int(old_h * scale)
            else:
                final_w, final_h = base_w, base_h
        elif resize_type == "crop":
            # No scaling: the source pixels stay 1:1 and get cut to the format
            final_w, final_h = old_w, old_h
        else: # "to_format"
            final_w, final_h = base_w, base_h
        
        if divisible_by > 0:
            target_w = int(target_w / divisible_by) * divisible_by
            target_h = int(target_h / divisible_by) * divisible_by
            if resize_type != "crop":
                # "crop" never resamples, so its source size must stay untouched
                final_w = int(final_w / divisible_by) * divisible_by
                final_h = int(final_h / divisible_by) * divisible_by

        # Ensure dimensions are at least 1
        target_w = max(1, target_w)
        target_h = max(1, target_h)
        final_w = max(1, final_w)
        final_h = max(1, final_h)

        # 1. Reformat Image
        if resize_type == "crop":
            out_image = self.crop_to_format(samples, target_w, target_h)
        else:
            out_image = F.interpolate(samples, size=(final_h, final_w), mode=filter)

        if resize_type in ["width", "height"] and (final_w < target_w or final_h < target_h):
            pad_left = max(0, (target_w - final_w) // 2)
            pad_right = max(0, target_w - final_w - pad_left)
            pad_top = max(0, (target_h - final_h) // 2)
            pad_bottom = max(0, target_h - final_h - pad_top)
            out_image = F.pad(out_image, (pad_left, pad_right, pad_top, pad_bottom), mode='constant', value=0.0)

        out_image = out_image.permute(0, 2, 3, 1) # Back to [B, H, W, C]
        # 2. Reformat Mask
        if mask is not None:
            # Mask input is usually [B, H, W] or [H, W]
            # We need [B, C, H, W] (where C=1) for F.interpolate
            # Handle single mask vs batch mask
            if mask.dim() == 2: 
                mask = mask.unsqueeze(0) # [H, W] -> [1, H, W]
            # Expand to Batch if needed (rare but safe)
            if mask.shape[0] != batch_size:
                 mask = mask.repeat(batch_size, 1, 1)
            # Add Channel dim: [B, H, W] -> [B, 1, H, W]
            mask = mask.unsqueeze(1)
            # Interpolate
            if resize_type == "crop":
                # A crop works in absolute pixels, so a mask at another resolution
                # has to be matched to the image before it gets cut
                if mask.shape[2:] != (old_h, old_w):
                    mask = F.interpolate(mask, size=(old_h, old_w), mode=filter)
                out_mask = self.crop_to_format(mask, target_w, target_h)
            else:
                out_mask = F.interpolate(mask, size=(final_h, final_w), mode=filter)

            if resize_type in ["width", "height"] and (final_w < target_w or final_h < target_h):
                out_mask = F.pad(out_mask, (pad_left, pad_right, pad_top, pad_bottom), mode='constant', value=0.0)

            # Remove Channel dim: [B, 1, H, W] -> [B, H, W]
            out_mask = out_mask.squeeze(1)
        else:
            # If no mask input, return a solid white mask matching the new resolution
            mask_h = out_image.shape[1]
            mask_w = out_image.shape[2]
            out_mask = torch.ones((batch_size, mask_h, mask_w), dtype=torch.float32, device=image.device)

        return (out_image, out_mask)
    
class SZTransform:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "image": ("IMAGE",),
                "translate_x": ("FLOAT", {"default": 0.0, "step": 1.0, "min": -5000, "max": 5000}),
                "translate_y": ("FLOAT", {"default": 0.0, "step": 1.0, "min": -5000, "max": 5000}),
                "rotate": ("FLOAT", {"default": 0.0, "min": -360.0, "max": 360.0, "step": 0.1}),
                "scale_x": ("FLOAT", {"default": 1.0, "min": 0.01, "max": 10.0, "step": 0.01}),
                "scale_y": ("FLOAT", {"default": 1.0, "min": 0.01, "max": 10.0, "step": 0.01}),
                "center_x": ("FLOAT", {"default": 0.5, "min": 0.0, "max": 1.0, "step": 0.01}),
                "center_y": ("FLOAT", {"default": 0.5, "min": 0.0, "max": 1.0, "step": 0.01}),
                "filter": (["bilinear", "nearest"], {"default": "bilinear"}),
            },
            "optional": {
                "mask": ("MASK",),
                **anim_input(s.ANIMATABLE),
            }
        }
    ANIMATABLE = ("translate_x", "translate_y", "rotate", "scale_x", "scale_y", "center_x", "center_y")
    RETURN_TYPES = ("IMAGE", "MASK")
    FUNCTION = "transform"
    CATEGORY = "Spaces/Tools/Image"

    def transform(self, image, translate_x, translate_y, rotate, scale_x, scale_y, center_x, center_y, filter, mask=None, animation=""):
        B, H, W, C = image.shape
        aspect_ratio = W / H
        anim = Animation(animation)
        # Every knob per frame; an un-keyed one is its widget value on each.
        knobs = {n: anim.values(n, v, B, cast=float) for n, v in (
            ("translate_x", translate_x), ("translate_y", translate_y), ("rotate", rotate),
            ("scale_x", scale_x), ("scale_y", scale_y), ("center_x", center_x), ("center_y", center_y))}
        # Initialize affine matrix
        matrix = torch.zeros((B, 2, 3), dtype=image.dtype, device=image.device)
        for i in range(B):
            translate_x, translate_y = knobs["translate_x"][i], knobs["translate_y"][i]
            scale_x, scale_y = knobs["scale_x"][i], knobs["scale_y"][i]
            center_x, center_y = knobs["center_x"][i], knobs["center_y"][i]
            # Convert degrees to radians
            # Invert angle because affine_grid uses inverse mapping (Output -> Input)
            angle = np.radians(-knobs["rotate"][i])
            cos_t = np.cos(angle)
            sin_t = np.sin(angle)
            # ROTATION & SCALE CORRECTION:
            # Row 0 (X calculation): Depends on Y. Y units are physically 'height' pixels.
            # To map Y back to square X units, we must DIVIDE by Aspect Ratio (or Multiply by H/W).
            # Row 1 (Y calculation): Depends on X. X units are physically 'width' pixels.
            # To map X back to square Y units, we must MULTIPLY by Aspect Ratio (or Multiply by W/H).
            matrix[i, 0, 0] = cos_t / scale_x
            matrix[i, 0, 1] = (sin_t / aspect_ratio) / scale_x # CHANGED: Divide by AR
            matrix[i, 1, 0] = (-sin_t * aspect_ratio) / scale_y # CHANGED: Multiply by AR
            matrix[i, 1, 1] = cos_t / scale_y
            # TRANSLATION & PIVOT:
            # Convert pixel translation to normalized coordinates (-1 to 1)
            tx = (translate_x / (W / 2.0))
            ty = (translate_y / (H / 2.0))
            # Convert Pivot (0-1) to normalized coordinates (-1 to 1)
            px = (center_x * 2.0 - 1.0)
            py = (center_y * 2.0 - 1.0)
            # Calculate final offset: T_final = T_user + Pivot - (Matrix * Pivot)
            matrix[i, 0, 2] = -tx + px - (matrix[i, 0, 0] * px + matrix[i, 0, 1] * py)
            matrix[i, 1, 2] = -ty + py - (matrix[i, 1, 0] * px + matrix[i, 1, 1] * py)

        # The mask rides along as an extra channel, so it is sampled on exactly the
        # same grid as the image and can never drift out of alignment with it.
        # With nothing connected we transform a white frame instead: the mask then
        # comes out as the coverage matte, i.e. where the image landed in format.
        if mask is None:
            m = torch.ones((B, 1, H, W), dtype=image.dtype, device=image.device)
        else:
            m = mask
            if m.dim() == 2:
                m = m.unsqueeze(0)
            m = m.reshape(-1, 1, m.shape[-2], m.shape[-1]).to(dtype=image.dtype, device=image.device)
            # A mask at a different resolution is resized to the image, otherwise
            # the shared grid would place it somewhere else than the image.
            if m.shape[-2] != H or m.shape[-1] != W:
                m = F.interpolate(m, size=(H, W), mode="bilinear", align_corners=False)
            if m.shape[0] < B:
                m = m[:1].repeat(B, 1, 1, 1)
            elif m.shape[0] > B:
                m = m[:B]

        # Generate grid and sample
        source = torch.cat([image.permute(0, 3, 1, 2), m], dim=1)
        grid = F.affine_grid(matrix, source.size(), align_corners=False)
        out = F.grid_sample(source, grid, mode=filter, padding_mode='zeros', align_corners=False)

        return (out[:, :C].permute(0, 2, 3, 1), out[:, C])

def _sz_blur_kernel(filter_type, size, quality, device):
    """Build a 1-D separable blur kernel and the dilation its taps are spread by.

    ``size`` is the blur radius in pixels, mirroring Nuke's Blur "size" knob: the
    kernel reaches out ``size`` pixels either side of centre. The gaussian is
    calibrated to sigma = size / 2 so switching filter type changes the shape of
    the falloff without noticeably changing how much blur is applied.

    ``quality`` caps the tap count at 2 * quality + 1. Blurs wider than that are
    sampled with a dilated kernel: fewer taps, faster, and progressively less
    smooth, which is the trade-off Nuke's quality knob makes.

    Returns (None, 1) when the size is too small to move any energy off centre.
    """
    if size <= 0.0:
        return None, 1

    sigma = size / 2.0
    if filter_type == "gaussian":
        radius = int(math.ceil(3.0 * sigma))
    else:
        radius = int(math.ceil(size))
    radius = max(radius, 1)

    dilation = max(1, int(math.ceil(radius / float(max(quality, 1)))))
    n = max(1, radius // dilation)
    x = torch.arange(-n, n + 1, device=device, dtype=torch.float32) * dilation

    if filter_type == "box":
        w = (x.abs() <= size).to(torch.float32)
    elif filter_type == "triangle":
        w = torch.clamp(1.0 - x.abs() / size, min=0.0)
    elif filter_type == "quadratic":
        w = torch.clamp(1.0 - (x / size) ** 2, min=0.0)
    else:
        w = torch.exp(-(x ** 2) / (2.0 * sigma * sigma))

    total = float(w.sum())
    if total <= 0.0:
        return None, 1
    return w / total, dilation


def _sz_pad_axis(x, pad, horizontal, pad_mode):
    """Pad one axis of a [B,C,H,W] tensor. 'replicate' can only extend an axis by
    its own length at a time, so wide blurs on small images pad in several passes."""
    if pad <= 0:
        return x
    if pad_mode == "replicate":
        while pad > 0:
            dim = x.shape[3] if horizontal else x.shape[2]
            step = min(pad, max(dim - 1, 1))
            p = (step, step, 0, 0) if horizontal else (0, 0, step, step)
            x = F.pad(x, p, mode="replicate")
            pad -= step
        return x
    p = (pad, pad, 0, 0) if horizontal else (0, 0, pad, pad)
    return F.pad(x, p, mode="constant", value=0.0)


def _sz_blur_axis(x, kernel, dilation, horizontal, pad_mode):
    """Convolve one axis of a [B,C,H,W] tensor with a 1-D kernel."""
    channels = x.shape[1]
    taps = kernel.numel()
    n = (taps - 1) // 2
    x = _sz_pad_axis(x, n * dilation, horizontal, pad_mode)
    if horizontal:
        w = kernel.view(1, 1, 1, taps).repeat(channels, 1, 1, 1)
        return F.conv2d(x, w, groups=channels, dilation=(1, dilation))
    w = kernel.view(1, 1, taps, 1).repeat(channels, 1, 1, 1)
    return F.conv2d(x, w, groups=channels, dilation=(dilation, 1))


class SZBlur:
    """Nuke-style Blur: separable box / triangle / quadratic / gaussian filter.

    All four filters share non-negative weights, so the result stays inside the
    input's range and the values are never clamped - HDR / ACEScg data passes
    through unharmed.
    """

    FILTERS = ["box", "triangle", "quadratic", "gaussian"]
    CHANNELS = ["rgba", "rgb", "alpha", "red", "green", "blue"]

    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "image": ("IMAGE",),
                "channels": (s.CHANNELS, {"default": "rgba"}),
                "size": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1000.0, "step": 0.1}),
                # -1 keeps the vertical size linked to "size", like Nuke's unlinked w/h
                "size_y": ("FLOAT", {"default": -1.0, "min": -1.0, "max": 1000.0, "step": 0.1}),
                "filter": (s.FILTERS, {"default": "gaussian"}),
                "quality": ("INT", {"default": 15, "min": 1, "max": 100}),
                # on: outside the frame reads as black, so edges darken as in Nuke.
                # off: edge pixels are replicated instead, keeping borders solid.
                "crop_to_format": ("BOOLEAN", {"default": True}),
                "invert_mask": ("BOOLEAN", {"default": False}),
                "fringe": ("BOOLEAN", {"default": False}),
                "mix": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01}),
            },
            "optional": {
                "mask": ("MASK",),
                **anim_input(s.ANIMATABLE),
            }
        }

    ANIMATABLE = ("size", "size_y", "mix")
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "blur"
    CATEGORY = "Spaces/Tools/Image"

    @staticmethod
    def _channel_indices(channels, count):
        if channels == "rgba":
            return list(range(count))
        if channels == "rgb":
            return list(range(min(count, 3)))
        if channels == "alpha":
            return [3] if count > 3 else []
        i = {"red": 0, "green": 1, "blue": 2}[channels]
        return [i] if count > i else []

    @staticmethod
    def _mask_factor(mask, batch, height, width, invert_mask, fringe, device, dtype):
        """Resolve the mask input to a [B,H,W,1] per-pixel effect strength."""
        m = mask
        if m.dim() == 2:
            m = m.unsqueeze(0)
        m = m.reshape(-1, 1, m.shape[-2], m.shape[-1]).to(device=device, dtype=dtype)
        if m.shape[-2] != height or m.shape[-1] != width:
            m = F.interpolate(m, size=(height, width), mode="bilinear", align_corners=False)
        if m.shape[0] == 1 and batch > 1:
            m = m.repeat(batch, 1, 1, 1)
        elif m.shape[0] < batch:
            m = torch.cat([m, m[-1:].repeat(batch - m.shape[0], 1, 1, 1)], dim=0)
        elif m.shape[0] > batch:
            m = m[:batch]
        m = torch.clamp(m.permute(0, 2, 3, 1), 0.0, 1.0)
        if invert_mask:
            m = 1.0 - m
        if fringe:
            # edges only: a parabola peaking on the mask's 0.5 iso-line
            m = torch.clamp(4.0 * m * (1.0 - m), 0.0, 1.0)
        return m

    def blur(self, image, channels, size, size_y, filter, quality,
             crop_to_format, invert_mask, fringe, mix, mask=None, animation=""):
        B, H, W, C = image.shape
        anim = Animation(animation)
        if anim.any_animated(self.ANIMATABLE):
            return self._blur_animated(image, anim, channels, size, size_y, filter, quality,
                                       crop_to_format, invert_mask, fringe, mix, mask)
        sy = size if size_y < 0.0 else size_y

        idx = self._channel_indices(channels, C)
        if mix <= 0.0 or not idx or (size <= 0.0 and sy <= 0.0):
            return (image,)

        blurred = self._blurred(image, idx, size, sy, filter, quality, crop_to_format)
        if blurred is None:
            return (image,)

        out = image.clone()
        original = out[:, :, :, idx]
        amount = float(mix)
        if mask is not None:
            amount = self._mask_factor(mask, B, H, W, invert_mask, fringe,
                                       image.device, image.dtype) * amount
        out[:, :, :, idx] = original + (blurred - original) * amount
        return (out,)

    @staticmethod
    def _blurred(image, idx, size, sy, filter, quality, crop_to_format):
        """The selected channels of ``image`` blurred, or None if the sizes are too
        small to move anything."""
        x = image[:, :, :, idx].permute(0, 3, 1, 2).contiguous().float()
        pad_mode = "constant" if crop_to_format else "replicate"
        kx, dx = _sz_blur_kernel(filter, float(size), quality, x.device)
        ky, dy = _sz_blur_kernel(filter, float(sy), quality, x.device)
        if kx is None and ky is None:
            return None
        if kx is not None:
            x = _sz_blur_axis(x, kx, dx, True, pad_mode)
        if ky is not None:
            x = _sz_blur_axis(x, ky, dy, False, pad_mode)
        return x.permute(0, 2, 3, 1).to(image.dtype)

    def _blur_animated(self, image, anim, channels, size, size_y, filter, quality,
                       crop_to_format, invert_mask, fringe, mix, mask):
        """Blur with keyed knobs: the frames that share a size are blurred
        together, so a held stretch costs what the static blur does."""
        B, H, W, C = image.shape
        idx = self._channel_indices(channels, C)
        if not idx:
            return (image,)
        sizes = anim.values("size", size, B, cast=float)
        sizes_y = anim.values("size_y", size_y, B, cast=float)
        mixes = anim.values("mix", mix, B, cast=float)

        groups = {}
        for i in range(B):
            sx = sizes[i]
            sy = sx if sizes_y[i] < 0.0 else sizes_y[i]
            if mixes[i] > 0.0 and (sx > 0.0 or sy > 0.0):
                groups.setdefault((sx, sy), []).append(i)

        out = image.clone()
        blurred = image[:, :, :, idx].clone()
        for (sx, sy), frames in groups.items():
            sel = torch.tensor(frames, device=image.device)
            b = self._blurred(image[sel], idx, sx, sy, filter, quality, crop_to_format)
            if b is not None:
                blurred[sel] = b

        original = out[:, :, :, idx]
        amount = torch.tensor(mixes, dtype=image.dtype, device=image.device).view(-1, 1, 1, 1)
        if mask is not None:
            amount = self._mask_factor(mask, B, H, W, invert_mask, fringe,
                                       image.device, image.dtype) * amount
        out[:, :, :, idx] = original + (blurred - original) * amount
        return (out,)


class SZUnpremult:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "image": ("IMAGE",),
                "mask": ("MASK",),
                "threshold": ("FLOAT", {"default": 0.001, "min": 0.0, "max": 0.1, "step": 0.001}),
            }
        }
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "apply"
    CATEGORY = "Spaces/Tools/Image"

    def apply(self, image, mask, threshold):
        # Match mask to image size
        m = mask.reshape((-1, 1, mask.shape[-2], mask.shape[-1]))
        if m.shape[2:] != image.shape[1:3]:
            m = F.interpolate(m, size=(image.shape[1], image.shape[2]), mode='bilinear')
        
        m = m.permute(0, 2, 3, 1).repeat(1, 1, 1, 3)
        # Prevent division by zero
        out = image / torch.clamp(m, min=threshold)
        return (torch.clamp(out, 0.0, 1.0),)
    
class SZCrop:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "image": ("IMAGE",),
                "top": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1}),
                "bottom": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1}),
                "left": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1}),
                "right": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1}),
                "inverse": ("BOOLEAN", {"default": False}),
            },
            "optional": {
                "crop_data": ("CROP_DATA",),
                **anim_input(s.ANIMATABLE),
            }
        }
    ANIMATABLE = ("top", "bottom", "left", "right")
    RETURN_TYPES = ("IMAGE", "CROP_DATA")
    RETURN_NAMES = ("image", "crop_data")
    FUNCTION = "crop"
    CATEGORY = "Spaces/Tools/Image"

    @staticmethod
    def _box(img_w, img_h, top, bottom, left, right):
        """The crop box (x1, y1, x2, y2) the margins leave, at least 1x1."""
        x1 = min(left, img_w)
        y1 = min(top, img_h)
        x2 = max(x1, img_w - right)
        y2 = max(y1, img_h - bottom)
        if x1 >= x2 or y1 >= y2:
            return x1, y1, x1 + 1, y1 + 1
        return x1, y1, x2, y2

    @staticmethod
    def _resize(frames, h, w):
        if frames.shape[1] == h and frames.shape[2] == w:
            return frames
        t = F.interpolate(frames.permute(0, 3, 1, 2).float(), size=(h, w),
                          mode='bilinear', align_corners=False)
        return t.permute(0, 2, 3, 1).to(frames.dtype)

    def crop(self, image, top, bottom, left, right, inverse=False, crop_data=None, animation=""):
        if inverse:
            if crop_data is None:
                print("\033[93mWarning: [Spaces Nuke Crop] inverse=True but no crop_data connected. Passing image through.\033[0m")
                return (image, None)
            if crop_data.get("boxes"):
                return self._uncrop_animated(image, crop_data)

            orig_h = crop_data["orig_h"]
            orig_w = crop_data["orig_w"]
            x1 = crop_data["x1"]
            y1 = crop_data["y1"]
            x2 = crop_data["x2"]
            y2 = crop_data["y2"]

            # Resize incoming image to match the crop region dimensions if needed
            crop_h = y2 - y1
            crop_w = x2 - x1
            if image.shape[1] != crop_h or image.shape[2] != crop_w:
                img_t = image.permute(0, 3, 1, 2).float()
                img_t = F.interpolate(img_t, size=(crop_h, crop_w), mode='bilinear', align_corners=False)
                image = img_t.permute(0, 2, 3, 1).to(image.dtype)

            batch = image.shape[0]
            canvas = torch.zeros((batch, orig_h, orig_w, image.shape[3]), dtype=image.dtype, device=image.device)
            canvas[:, y1:y2, x1:x2, :] = image
            return (canvas, crop_data)

        else:
            _, img_h, img_w, _ = image.shape
            anim = Animation(animation)
            if anim.any_animated(self.ANIMATABLE):
                return self._crop_animated(image, anim, top, bottom, left, right)

            # Calculate crop coordinates from margins
            x1 = min(left, img_w)
            y1 = min(top, img_h)
            x2 = max(x1, img_w - right)
            y2 = max(y1, img_h - bottom)

            # Ensure the crop area is valid
            if x1 >= x2 or y1 >= y2:
                # If crop is invalid return a 1x1 pixel slice and still emit crop_data
                cd = {"orig_w": img_w, "orig_h": img_h, "x1": x1, "y1": y1, "x2": x1 + 1, "y2": y1 + 1}
                return (image[:, y1:y1+1, x1:x1+1, :], cd)

            cd = {"orig_w": img_w, "orig_h": img_h, "x1": x1, "y1": y1, "x2": x2, "y2": y2}
            return (image[:, y1:y2, x1:x2, :], cd)

    def _crop_animated(self, image, anim, top, bottom, left, right):
        """A crop whose box moves. A batch has one size, so every frame comes out
        at the size of the first frame's box; a box that grows or shrinks against
        it is a zoom. crop_data carries each frame's box ("boxes") so the inverse
        puts every frame back where it came from; x1..y2 stay the first frame's
        for anything that reads only those."""
        B, img_h, img_w, _ = image.shape
        m = {n: anim.values(n, v, B, cast=int) for n, v in
             (("top", top), ("bottom", bottom), ("left", left), ("right", right))}
        boxes = [self._box(img_w, img_h, m["top"][i], m["bottom"][i], m["left"][i], m["right"][i])
                 for i in range(B)]
        x1, y1, x2, y2 = boxes[0]
        h, w = y2 - y1, x2 - x1
        out = torch.cat([self._resize(image[i:i + 1, by1:by2, bx1:bx2, :], h, w)
                         for i, (bx1, by1, bx2, by2) in enumerate(boxes)], dim=0)
        cd = {"orig_w": img_w, "orig_h": img_h, "x1": x1, "y1": y1, "x2": x2, "y2": y2,
              "boxes": [list(b) for b in boxes]}
        return (out, cd)

    def _uncrop_animated(self, image, crop_data):
        """The inverse of an animated crop: each frame back into its own box."""
        boxes = crop_data["boxes"]
        B = image.shape[0]
        canvas = torch.zeros((B, crop_data["orig_h"], crop_data["orig_w"], image.shape[3]),
                             dtype=image.dtype, device=image.device)
        for i in range(B):
            x1, y1, x2, y2 = boxes[min(i, len(boxes) - 1)]
            canvas[i, y1:y2, x1:x2, :] = self._resize(image[i:i + 1], y2 - y1, x2 - x1)[0]
        return (canvas, crop_data)

class SZPremult:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "image": ("IMAGE",),
                "mask": ("MASK",),
                "invert": ("BOOLEAN", {"default": False}),
            }
        }
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "apply"
    CATEGORY = "Spaces/Tools/Image"

    def apply(self, image, mask, invert):
        if invert:
            mask = 1.0 - mask
        
        # Match mask to image size
        m = mask.reshape((-1, 1, mask.shape[-2], mask.shape[-1]))
        if m.shape[2:] != image.shape[1:3]:
            m = F.interpolate(m, size=(image.shape[1], image.shape[2]), mode='bilinear')
        
        m = m.permute(0, 2, 3, 1).repeat(1, 1, 1, 3)
        return (image * m,)

class SZRetime:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "image": ("IMAGE",),
                "speed": ("FLOAT", {"default": 1.0, "min": 0.01, "max": 100.0, "step": 0.01}),
                "use_speed": ("BOOLEAN", {"default": True}), # Toggle between Speed vs Range logic
                "input_start": ("INT", {"default": 0, "min": 0, "max": 10000}),
                "input_end": ("INT", {"default": 0, "min": 0, "max": 10000}), # 0 = Last Frame
                "output_start": ("INT", {"default": 0, "min": -10000, "max": 10000}),
                "output_end": ("INT", {"default": 0, "min": 0, "max": 10000}), # 0 = Auto Calculate
                "reverse": ("BOOLEAN", {"default": False}),
                "extend": ("BOOLEAN", {"default": False}), # Repeat first/last frame to fill output range
                "filter": (["nearest", "blend", "box"], {"default": "nearest"}), # Added 'box' for better downsampling
            },
            "optional": anim_input(s.ANIMATABLE),
        }
    ANIMATABLE = ("speed",)
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "retime"
    CATEGORY = "Spaces/Tools/Image"

    @staticmethod
    def _speed_ramp(anim, speed, source_len):
        """Source positions for a keyed speed: output frame k shows the source
        at the running sum of the speeds before it, until the source runs out.
        Speed is keyed against OUTPUT frames -- the frames the result plays on."""
        positions, pos, k = [], 0.0, 0
        limit = source_len - 1
        while pos <= limit + 1e-6 and k < 100000:
            positions.append(min(pos, float(limit)))
            pos += max(0.01, float(anim.at("speed", k, speed)))
            k += 1
        return positions

    def retime(self, image, speed, use_speed, input_start, input_end, output_start, output_end, reverse, extend, filter, animation=""):
        B, H, W, C = image.shape
        
        # 1. Resolve Input Range
        # If input_end is 0 or larger than length, clamp to last frame
        in_end = B - 1 if (input_end == 0 or input_end >= B) else input_end
        in_start = min(input_start, in_end)
        
        # Slice the input image to the active range
        # We perform the operation relative to this slice
        source_frames = image[in_start : in_end + 1]
        source_len = source_frames.shape[0]
        
        if source_len < 1:
             return (image,) # Fail safe for bad ranges

        anim = Animation(animation)
        ramp = None
        if use_speed and anim.animated("speed"):
            ramp = self._speed_ramp(anim, speed, source_len)

        # 2. Calculate Speed / Output Duration
        if ramp is not None:
            duration = len(ramp)
        elif use_speed:
            # Mode A: Speed takes priority. Output range is calculated from speed.
            # Duration = Source Duration / Speed
            duration = int(source_len / speed)
        else:
            # Mode B: Range takes priority. Speed is calculated to fit.
            # If output_end is 0, we assume it matches input length (1.0 speed default)
            out_end_val = source_len if output_end == 0 else (output_end - output_start) + 1
            duration = max(1, out_end_val)
            # Recalculate speed for internal math
            speed = source_len / duration

        # 3. Generate Output Indices
        # We need 'duration' number of frames.
        # The indices map from 0 to (source_len - 1)
        
        # Linspace generates evenly spaced numbers over a specified interval.
        # If reverse, we swap start/end logic here or flip later. 
        # Nuke typically does reverse by flipping the input, but we can just flip indices.
        
        if ramp is not None:
            target_indices = torch.tensor(ramp, dtype=torch.float32, device=image.device)
        else:
            target_indices = torch.linspace(0, source_len - 1, duration, device=image.device)
        
        if reverse:
            target_indices = torch.flip(target_indices, [0])

        # 4. Interpolation
        if filter == "nearest":
            indices = torch.round(target_indices).long().clamp(0, source_len - 1)
            out = source_frames[indices]
            
        elif filter == "box":
            # Box filtering (averaging all frames that fall within the time step)
            # Useful when speeding up significantly (e.g. 10x speed) to avoid aliasing
            out_list = []
            step = source_len / duration
            for i in range(duration):
                if ramp is not None:  # the local speed is the window a frame covers
                    step = max(0.01, float(anim.at("speed", i, speed)))
                center = target_indices[i]
                start = int(max(0, center - step / 2))
                end = int(min(source_len, center + step / 2 + 1))
                if start == end: end += 1 # Ensure at least one frame
                
                chunk = source_frames[start:end]
                out_list.append(torch.mean(chunk, dim=0))
            out = torch.stack(out_list)

        else: # blend
            idx_floor = torch.floor(target_indices).long().clamp(0, source_len - 1)
            idx_ceil = torch.ceil(target_indices).long().clamp(0, source_len - 1)
            
            # alpha must be reshaped for broadcasting: [T, 1, 1, 1]
            alpha = (target_indices - idx_floor).view(-1, 1, 1, 1)
            
            f0 = source_frames[idx_floor]
            f1 = source_frames[idx_ceil]
            
            out = f0 * (1.0 - alpha) + f1 * alpha

        # 5. Extend: pad with first/last frame to fill the requested output range
        if extend:
            # Prepend copies of the first frame if output_start is negative
            if output_start < 0:
                n_prepend = abs(output_start)
                first_frame = out[0:1].expand(n_prepend, -1, -1, -1)
                out = torch.cat([first_frame, out], dim=0)

            # Append copies of the last frame if output_end requests more frames than we have
            if output_end > 0:
                # Total frames expected from output_start to output_end inclusive
                expected_len = output_end - min(output_start, 0) + 1
                current_len = out.shape[0]
                n_append = expected_len - current_len
                if n_append > 0:
                    last_frame = out[-1:].expand(n_append, -1, -1, -1)
                    out = torch.cat([out, last_frame], dim=0)

        return (out,)




class SZConvertFPS:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "image": ("IMAGE",),
                "input_fps": ("FLOAT", {"default": 24.0, "min": 0.01, "max": 1000.0, "step": 0.001}),
                "output_fps": ("FLOAT", {"default": 30.0, "min": 0.01, "max": 1000.0, "step": 0.001}),
            },
            "optional": {
                "filter": (["nearest", "blend", "box"], {"default": "nearest"}),
            }
        }
    RETURN_TYPES = ("IMAGE", "FLOAT")
    RETURN_NAMES = ("image", "fps")
    FUNCTION = "convert_fps"
    CATEGORY = "Spaces/Tools/Image"

    def convert_fps(self, image, input_fps, output_fps, filter="nearest"):
        B, H, W, C = image.shape
        fps_out = int(round(output_fps))

        if B < 1:
            return (image, fps_out)

        # Duration in seconds is preserved: B / input_fps.
        # Number of output frames = duration * output_fps = B * output_fps / input_fps.
        duration_out = max(1, int(round(B * output_fps / input_fps)))

        # Map each output frame back to a position in the input sequence.
        # Output frame i sits at time i / output_fps; the matching input position
        # is that time * input_fps = i * input_fps / output_fps.
        target_indices = torch.arange(duration_out, device=image.device, dtype=torch.float32)
        target_indices = target_indices * (input_fps / output_fps)
        target_indices = target_indices.clamp(0, B - 1)

        if filter == "nearest":
            indices = torch.round(target_indices).long().clamp(0, B - 1)
            out = image[indices]

        elif filter == "box":
            # Average all input frames falling within each output time step.
            # Helps avoid aliasing when downsampling (e.g. 60 -> 24 fps).
            out_list = []
            step = B / duration_out
            for i in range(duration_out):
                center = target_indices[i]
                start = int(max(0, center - step / 2))
                end = int(min(B, center + step / 2 + 1))
                if start == end:
                    end += 1
                chunk = image[start:end]
                out_list.append(torch.mean(chunk, dim=0))
            out = torch.stack(out_list)

        else:  # blend
            idx_floor = torch.floor(target_indices).long().clamp(0, B - 1)
            idx_ceil = torch.ceil(target_indices).long().clamp(0, B - 1)
            alpha = (target_indices - idx_floor).view(-1, 1, 1, 1)
            f0 = image[idx_floor]
            f1 = image[idx_ceil]
            out = f0 * (1.0 - alpha) + f1 * alpha

        return (out, fps_out)


class SZFloatToInt:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "value": ("FLOAT", {"default": 0.0}),
            }
        }
    RETURN_TYPES = ("INT",)
    FUNCTION = "convert"
    CATEGORY = "Spaces/Tools/Math"

    def convert(self, value):
        # truncate towards zero using Python int() behaviour
        try:
            return (int(value),)
        except Exception:
            # if value is a tensor or other object try casting
            try:
                import torch
                if hasattr(value, "item"):
                    return (int(value.item()),)
            except Exception:
                pass
            # fallback to zero
            return (0,)


class SZIntToFloat:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "value": ("INT", {"default": 0}),
            }
        }
    RETURN_TYPES = ("FLOAT",)
    FUNCTION = "convert"
    CATEGORY = "Spaces/Tools/Math"

    def convert(self, value):
        try:
            return (float(value),)
        except Exception:
            # if value is a tensor or other object try casting
            try:
                import torch
                if hasattr(value, "item"):
                    return (float(value.item()),)
            except Exception:
                pass
            # fallback to zero
            return (0.0,)


# ---------------------------------------------------------------------------
# SZImageLoad  --  stills, numbered sequences and video
# ---------------------------------------------------------------------------
def _sz_resolve_path(image_path):
    """Resolve a user supplied path. Absolute paths are used as-is; relative
    paths are tried against ComfyUI's input directory before falling back to
    the literal (relative to cwd) path."""
    p = (image_path or "").strip().strip('"')
    if not p:
        return p
    if not os.path.isabs(p):
        try:
            cand = os.path.join(folder_paths.get_input_directory(), p)
            if os.path.exists(cand):
                return cand
        except Exception:
            pass
    return p


def _sz_sequence_files(path):
    """Return a sorted list of (frame_number, full_path) tuples for an image
    sequence, detected from the trailing number in the filename (e.g.
    'shot_0010.exr' -> all 'shot_####.exr' in the same folder).

    If no frame number can be detected the single file is returned with a
    frame number of None."""
    d = os.path.dirname(path) or "."
    base = os.path.basename(path)
    m = re.search(r'(\d+)(\.[^.]+)$', base)
    if not m:
        return [(None, path)]
    ext = m.group(2)
    prefix = base[:m.start(1)]
    pat = re.compile('^' + re.escape(prefix) + r'(\d+)' + re.escape(ext) + '$', re.IGNORECASE)
    out = []
    try:
        for f in os.listdir(d):
            mm = pat.match(f)
            if mm:
                out.append((int(mm.group(1)), os.path.join(d, f)))
    except Exception:
        return [(None, path)]
    out.sort(key=lambda t: t[0])
    return out if out else [(None, path)]


# Preview generation. The on-node preview is served live over HTTP (see the
# /sztoolset/imageload/preview route below) and rendered by js/szImageLoad.js, so
# it refreshes whenever the image_path widget changes -- not only on execution.
_SZ_PREVIEW_MAX_DIM = 512            # downscale previews so they stay fast
_SZ_PREVIEW_VIDEO_MAX_FRAMES = 120   # cap frames encoded into a sequence video


def _sz_linear_to_srgb(x):
    """sRGB OETF (linear -> display), applied to HDR/linear content so EXRs
    preview with sensible tonality instead of looking crushed."""
    a = 0.055
    x = np.maximum(x, 0.0)
    return np.where(x <= 0.0031308, x * 12.92, (1.0 + a) * np.power(x, 1.0 / 2.4) - a)


def _sz_frame_to_pil(rgb, is_hdr, max_dim):
    """Tonemap one raw/linear RGB frame [H,W,3] to a display-encoded PIL image.

    HDR/linear content (values >1) gets the sRGB OETF; already display-encoded
    content is only clipped, avoiding a double gamma. The image is downscaled so
    its longest side is at most ``max_dim``."""
    disp = _sz_linear_to_srgb(rgb) if is_hdr else np.clip(rgb, 0.0, 1.0)
    u8 = np.clip(disp * 255.0 + 0.5, 0, 255).astype(np.uint8)
    img = Image.fromarray(u8, mode="RGB")
    if max(img.size) > max_dim:
        img.thumbnail((max_dim, max_dim))
    return img


class SZImageLoad:
    @classmethod
    def INPUT_TYPES(cls):
        import nodes
        vhs = nodes.NODE_CLASS_MAPPINGS.get("VHS_LoadVideoPath")
        formats = ["Native"]
        if vhs:
            presets = vhs.INPUT_TYPES().get("optional", {}).get("format")
            if presets and isinstance(presets[0], (list, tuple)):
                formats.extend(presets[0])
        return {
            "required": {
                "image_path": ("STRING", {"default": ""}),
                "load_sequence": ("BOOLEAN", {"default": False}),
            },
            "optional": {
                # frame_start / frame_end only apply to sequences, so they are
                # shown only when load_sequence is on (js/szImageLoad.js hides
                # them otherwise).
                "frame_start": ("INT", {"default": -1, "min": -1, "max": 1000000}),
                "frame_end": ("INT", {"default": -1, "min": -1, "max": 1000000}),
                # Playback rate for the on-node sequence preview. Shown only when
                # load_sequence is on (js/szImageLoad.js hides it otherwise);
                # it drives the preview video and is passed through on the "fps"
                # output, but does not change the loaded image/mask.
                "fps": ("FLOAT", {"default": 24.0, "min": 0.01, "max": 1000.0, "step": 0.01}),
                "custom_width": ("INT", {"default": 0, "min": 0, "max": 16384}),
                "custom_height": ("INT", {"default": 0, "min": 0, "max": 16384}),
                "force_rate": ("FLOAT", {"default": 0, "min": 0, "max": 240, "step": 0.01}),
                "frame_load_cap": ("INT", {"default": 0, "min": 0, "max": 1000000}),
                "skip_first_frames": ("INT", {"default": 0, "min": 0, "max": 1000000}),
                "select_every_nth": ("INT", {"default": 1, "min": 1, "max": 1000000}),
                "mask_mode": (["Alpha", "Inverted alpha (VHS)"],),
                "format": (formats,),
                "vae": ("VAE",),
                **({"meta_batch": ("VHS_BatchManager",)} if vhs else {}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ("IMAGE,VIDEO", "MASK", "INT", "FLOAT", "AUDIO", "VHS_VIDEOINFO", "LATENT", "STRING", "IMAGE")
    RETURN_NAMES = ("media", "mask", "frame_count", "fps", "audio", "video_info", "latent", "metadata", "frames")
    FUNCTION = "load"
    CATEGORY = "Spaces/Tools/Image"

    @classmethod
    def _gather_files(cls, image_path, load_sequence, frame_start, frame_end):
        path = _sz_resolve_path(image_path)
        if not path:
            return []
        if not load_sequence:
            return [path]
        seq = _sz_sequence_files(path)
        if frame_start is not None and frame_start >= 0:
            seq = [(n, p) for (n, p) in seq if n is None or n >= frame_start]
        if frame_end is not None and frame_end >= 0:
            seq = [(n, p) for (n, p) in seq if n is None or n <= frame_end]
        return [p for (_, p) in seq]

    @staticmethod
    def _load_one(oiio, path, metadata=None):
        """Load a single image as (rgb [H,W,3] float32, alpha [H,W] float32)."""
        buf = oiio.ImageBuf(path)
        if buf.has_error:
            # OIIO wheels ship different optional image plugins across platforms.
            from PIL import ImageOps
            try:
                with Image.open(path) as still:
                    if metadata is not None:
                        metadata.update(format=still.format, channels=still.getbands(),
                                        tags={k: v for k, v in still.info.items() if not isinstance(v, bytes)})
                    rgba = np.asarray(ImageOps.exif_transpose(still).convert("RGBA"), dtype=np.float32) / 255
                return rgba[..., :3], rgba[..., 3]
            except OSError as exc:
                raise RuntimeError(f"OpenImageIO could not read '{path}': {buf.geterror()}") from exc
        spec = buf.spec()
        if metadata is not None:
            metadata.update(format=buf.file_format_name, channels=spec.channelnames,
                            pixel_type=str(spec.format),
                            tags={attr.name: attr.value for attr in spec.extra_attribs
                                  if attr.name not in ("oiio:SourcePath", "ICCProfile", "Exif:MakerNote")})
        pixels = buf.get_pixels(oiio.FLOAT)  # [H, W, nchannels]
        if pixels is None:
            raise RuntimeError(f"OpenImageIO returned no pixels for '{path}'")
        pixels = np.nan_to_num(np.asarray(pixels, dtype=np.float32),
                               nan=0.0, posinf=1e6, neginf=-1e6)

        names = [str(n).lower() for n in (spec.channelnames or [])]
        nch = pixels.shape[2]

        def _chan(letter, fallback_idx):
            if letter in names:
                return pixels[:, :, names.index(letter)]
            if fallback_idx < nch:
                return pixels[:, :, fallback_idx]
            return None

        if nch == 1:
            g = pixels[:, :, 0]
            rgb = np.stack([g, g, g], axis=-1)
        else:
            r = _chan('r', 0)
            g = _chan('g', 1)
            b = _chan('b', 2)
            chans = [c if c is not None else np.zeros(pixels.shape[:2], dtype=np.float32)
                     for c in (r, g, b)]
            rgb = np.stack(chans, axis=-1)

        a = pixels[:, :, names.index('a')] if 'a' in names else (
            pixels[:, :, 3] if nch >= 4 else np.ones(pixels.shape[:2], dtype=np.float32))

        return np.ascontiguousarray(rgb, dtype=np.float32), np.ascontiguousarray(a, dtype=np.float32)

    def load(self, image_path, load_sequence=False, frame_start=-1, frame_end=-1, fps=24.0,
             custom_width=0, custom_height=0, force_rate=0, frame_load_cap=0,
             skip_first_frames=0, select_every_nth=1, mask_mode="Alpha", format="Native",
             vae=None, meta_batch=None, unique_id=None):
        path = _sz_resolve_path(image_path)
        audio = None
        metadata = {}
        if sz_media.is_video(path):
            if not os.path.isfile(path):
                raise FileNotFoundError(path)
            options = dict(custom_width=custom_width, custom_height=custom_height,
                           force_rate=force_rate, frame_load_cap=frame_load_cap,
                           skip_first_frames=skip_first_frames, select_every_nth=select_every_nth)
            if format != "Native" or meta_batch is not None:
                import nodes
                loader = nodes.NODE_CLASS_MAPPINGS.get("VHS_LoadVideoPath")
                if not loader:
                    raise RuntimeError("Install VideoHelperSuite or choose Native format.")
                instance = loader()
                image, _, audio, info = getattr(instance, instance.FUNCTION)(
                    video=path, format=format, meta_batch=meta_batch, unique_id=unique_id, **options)
                mask = image.new_ones(image.shape[:3])
                # VHS owns the decoder, so only probe the header for embedded tags.
                try:
                    import av
                    with av.open(path, options={"protocol_whitelist": "file"}) as media:
                        metadata.update(sz_media.video_metadata(media))
                except (ImportError, OSError, ValueError, IndexError):
                    # Keep the VHS result and its timing if PyAV cannot probe this file.
                    pass
            else:
                image, mask, audio, info = sz_media.read_video(path, metadata=metadata, **options)
        else:
            image, mask = self._images(image_path, load_sequence, frame_start, frame_end, metadata)
            count, h, w = image.shape[:3]
            size = sz_media.dimensions(w, h, custom_width, custom_height)
            if size != (w, h):
                image = F.interpolate(image.movedim(-1, 1), size=size[::-1], mode="bilinear",
                                      align_corners=False).movedim(1, -1)
                mask = F.interpolate(mask[:, None], size=size[::-1], mode="bilinear", align_corners=False)[:, 0]
            info = sz_media.video_info(w, h, count, float(fps), size, count, float(fps))
        if mask_mode == "Inverted alpha (VHS)":
            mask = 1 - mask
        latent = {"samples": vae.encode(image)} if vae is not None else None
        text = sz_media.metadata_text(path, info, metadata, load_sequence)
        rate = float(info["loaded_fps"])
        media = image
        if sz_media.is_video(path):
            from fractions import Fraction
            from comfy_api.latest import InputImpl, Types

            media = InputImpl.VideoFromComponents(Types.VideoComponents(
                images=image, audio=audio, frame_rate=Fraction(rate).limit_denominator(1000000)))
        return media, mask, image.shape[0], rate, audio, info, latent, text, image

    def _images(self, image_path, load_sequence, frame_start, frame_end, metadata):
        try:
            import OpenImageIO as oiio
        except Exception as e:
            raise RuntimeError(
                "Spaces Image Load requires the OpenImageIO python module. "
                "Install it with: pip install OpenImageIO") from e

        files = self._gather_files(image_path, load_sequence, frame_start, frame_end)
        if not files:
            raise RuntimeError(f"Spaces Image Load: no file found for path '{image_path}'")

        rgb_list, alpha_list = [], []
        base_h = base_w = None
        if load_sequence:
            metadata.update(first_frame=os.path.basename(files[0]), last_frame=os.path.basename(files[-1]))
        for i, f in enumerate(files):
            rgb, a = self._load_one(oiio, f, metadata if i == 0 else None)
            h, w = rgb.shape[:2]
            if base_h is None:
                base_h, base_w = h, w
            elif (h, w) != (base_h, base_w):
                # resize mismatched sequence frames to match the first frame
                print(f"\033[93mWarning: [Spaces Image Load] '{os.path.basename(f)}' is "
                      f"{w}x{h}, expected {base_w}x{base_h}; resizing to match.\033[0m")
                rt = torch.from_numpy(rgb).permute(2, 0, 1).unsqueeze(0)
                rt = F.interpolate(rt, size=(base_h, base_w), mode='bilinear', align_corners=False)
                rgb = rt.squeeze(0).permute(1, 2, 0).contiguous().numpy()
                at = torch.from_numpy(a).unsqueeze(0).unsqueeze(0)
                at = F.interpolate(at, size=(base_h, base_w), mode='bilinear', align_corners=False)
                a = at.squeeze(0).squeeze(0).contiguous().numpy()
            rgb_list.append(rgb)
            alpha_list.append(a)

        image = torch.from_numpy(np.stack(rgb_list, axis=0))   # [B, H, W, 3]
        mask = torch.from_numpy(np.stack(alpha_list, axis=0))  # [B, H, W]
        return image, mask

    @classmethod
    def IS_CHANGED(cls, image_path, load_sequence, frame_start=-1, frame_end=-1, fps=24.0, **kwargs):
        if sz_media.is_video(_sz_resolve_path(image_path)):
            load_sequence = False
        import hashlib
        try:
            files = cls._gather_files(image_path, load_sequence, frame_start, frame_end)
            h = hashlib.sha256()
            for f in files:
                h.update(f.encode("utf-8"))
                try:
                    h.update(str(os.path.getmtime(f)).encode("utf-8"))
                except OSError:
                    pass
            return h.hexdigest()
        except Exception:
            return float("nan")


# ---------------------------------------------------------------------------
# Live on-node preview for SZImageLoad.
#
# The browser cannot decode EXR / DPX / TIFF, so the preview is rendered here
# and served as PNG (single image) or an animated PNG (sequence, played at the
# requested fps). js/szImageLoad.js points an <img> on the node at this route
# and refreshes it whenever the path / sequence / fps / frame range changes.
# ---------------------------------------------------------------------------
def _sz_render_preview_bytes(image_path, load_sequence, fps, frame_start, frame_end, options=None):
    """Return (content_type, bytes) for the preview of the given path.

    A single frame renders to PNG; a multi-frame sequence renders to an animated
    PNG whose per-frame duration is 1000/fps ms. Long sequences are subsampled
    to _SZ_PREVIEW_VIDEO_MAX_FRAMES to keep the preview responsive."""
    path = _sz_resolve_path(image_path)
    options = dict(options or {})
    if sz_media.is_video(path):
        cap = options.get("frame_load_cap") or _SZ_PREVIEW_VIDEO_MAX_FRAMES
        options["frame_load_cap"] = min(cap, _SZ_PREVIEW_VIDEO_MAX_FRAMES)
        frames, info = sz_media.read_video(path, preview=384, **options)
        return _sz_encode_preview(frames, info["loaded_fps"])
    files = SZImageLoad._gather_files(image_path, load_sequence, frame_start, frame_end)
    if not files:
        raise FileNotFoundError(f"no file found for path '{image_path}'")

    import OpenImageIO as oiio  # raises if the module is missing

    if load_sequence and len(files) > _SZ_PREVIEW_VIDEO_MAX_FRAMES:
        raw = np.linspace(0, len(files) - 1, _SZ_PREVIEW_VIDEO_MAX_FRAMES).round().astype(int)
        seen, picked = set(), []
        for i in raw.tolist():
            if i not in seen:
                seen.add(i)
                picked.append(files[i])
        files = picked

    # Keep only thumbnails in memory, even for long sequences of full-size EXRs.
    frames = []
    for file in files:
        rgb, _ = SZImageLoad._load_one(oiio, file)
        frame = _sz_frame_to_pil(rgb, float(rgb.max()) > 1, _SZ_PREVIEW_MAX_DIM)
        width, height = options.get("custom_width"), options.get("custom_height")
        if width and height:
            scale = min(1, _SZ_PREVIEW_MAX_DIM / max(width, height))
            frame = frame.resize((max(1, round(width * scale)), max(1, round(height * scale))))
        frames.append(frame)
    return _sz_encode_preview(frames, fps)


def _sz_encode_preview(frames, fps):
    buf = io.BytesIO()
    if len(frames) <= 1:
        frames[0].save(buf, "PNG", compress_level=1)
        return "image/png", buf.getvalue()

    # Animated PNG needs uniform frame sizes; match everything to the first.
    base = frames[0].size
    frames = [im if im.size == base else im.resize(base) for im in frames]
    duration = min(65535, max(1, round(1000.0 / max(float(fps), 0.01))))
    frames[0].save(buf, "PNG", save_all=True, append_images=frames[1:],
                   duration=duration, loop=0, compress_level=1)
    return "image/png", buf.getvalue()


try:
    @PromptServer.instance.routes.get("/sztoolset/imageload/preview")
    async def _sz_imageload_preview(request):
        q = request.rel_url.query
        image_path = q.get("path", "")
        if not image_path:
            return web.Response(status=400, text="missing 'path'")
        load_sequence = q.get("sequence", "0") in ("1", "true", "True", "yes")
        try:
            fps = float(q.get("fps", "24"))
        except Exception:
            fps = 24.0

        def _int(name):
            try:
                return int(q.get(name))
            except Exception:
                return -1

        frame_start, frame_end = _int("frame_start"), _int("frame_end")

        options = dict(frame_load_cap=max(0, _int("frame_load_cap")),
                       custom_width=max(0, _int("custom_width")),
                       custom_height=max(0, _int("custom_height")),
                       skip_first_frames=max(0, _int("skip_first_frames")),
                       select_every_nth=max(1, _int("select_every_nth")))
        try:
            options["force_rate"] = min(240, max(0, float(q.get("force_rate", 0))))
        except ValueError:
            pass
        loop = asyncio.get_event_loop()
        try:
            content_type, data = await loop.run_in_executor(
                None, _sz_render_preview_bytes,
                image_path, load_sequence, fps, frame_start, frame_end, options)
        except FileNotFoundError as e:
            return web.Response(status=404, text=str(e))
        except Exception as e:
            return web.Response(status=500, text=f"{type(e).__name__}: {e}")

        return web.Response(body=data, content_type=content_type,
                            headers={"Cache-Control": "no-store"})
except Exception as e:  # pragma: no cover - registration guard (e.g. reload)
    print(f"[Spaces Image Load] failed to register preview route: {e}")


# ---------------------------------------------------------------------------
# SZImageSave  --  save IMAGE (+ optional MASK/AUDIO) via OpenImageIO;
# the write-side counterpart of SZImageLoad
# ---------------------------------------------------------------------------
_SZ_FALLBACK_IMG_EXTS = [
    "exr", "png", "tif", "tiff", "jpg", "jpeg", "dpx", "tga", "hdr", "bmp", "webp",
]


def _sz_oiio_write_extensions():
    """Return the list of file extensions OpenImageIO can WRITE, or a static
    fallback list when OIIO is unavailable. Each candidate extension is verified
    by asking OIIO to create a writer for a dummy filename of that extension, so
    read-only formats are excluded."""
    try:
        import OpenImageIO as oiio
    except Exception:
        return list(_SZ_FALLBACK_IMG_EXTS)

    exts = set()
    try:
        ext_list = oiio.get_string_attribute("extension_list") or ""
    except Exception:
        ext_list = ""
    for fmt in ext_list.split(";"):
        if ":" not in fmt:
            continue
        _, raw = fmt.split(":", 1)
        for x in raw.split(","):
            x = x.strip().lower()
            if x:
                exts.add(x)

    writable = []
    for x in sorted(exts):
        try:
            out = oiio.ImageOutput.create("sz_probe." + x)
            if out is None:
                oiio.geterror()  # Consume the expected unsupported-format probe error.
        except Exception:
            out = None
        if out is not None:
            writable.append(x)
            try:
                out.close()
            except Exception:
                pass

    if not writable:
        return list(_SZ_FALLBACK_IMG_EXTS)

    # surface the common VFX formats first; keep the remainder alphabetical
    preferred = ["exr", "png", "tif", "tiff", "jpg", "jpeg", "dpx", "tga",
                 "hdr", "webp", "bmp"]
    ordered = [e for e in preferred if e in writable]
    ordered += [e for e in writable if e not in ordered]
    return ordered


_SZ_IMG_WRITE_EXTS = _sz_oiio_write_extensions()


def _sz_save_audio(audio, path, fmt):
    """Write a ComfyUI AUDIO dict to a WAV or AIFF file. Returns the path that
    was actually written (the extension may change if AIFF cannot be encoded)."""
    waveform = audio.get("waveform") if isinstance(audio, dict) else None
    if waveform is None:
        return None
    sample_rate = int(audio.get("sample_rate", 44100)) if isinstance(audio, dict) else 44100

    # normalise to a [channels, samples] float32 numpy array
    wf = waveform
    try:
        if isinstance(wf, torch.Tensor):
            data = wf.detach().cpu().float().numpy()
        else:
            data = np.asarray(wf, dtype=np.float32)
    except Exception:
        data = np.asarray(wf, dtype=np.float32)
    if data.ndim == 3:      # [B, C, N] -> first item in batch
        data = data[0]
    elif data.ndim == 1:    # [N] -> mono
        data = data[None, :]
    data = np.clip(np.asarray(data, dtype=np.float32), -1.0, 1.0)  # [C, N]

    # preferred path: soundfile encodes wav + aiff with correct endianness
    try:
        import soundfile as sf
        sf.write(path, data.T, sample_rate)
        return path
    except Exception:
        pass

    # stdlib fallback (aifc was removed in Python 3.13, so guard it)
    if fmt == "aiff":
        try:
            import aifc
            ints = (data * 32767.0).astype(">i2")    # AIFF samples are big-endian
            interleaved = ints.T.reshape(-1)
            w = aifc.open(path, "wb")
            try:
                w.setnchannels(data.shape[0])
                w.setsampwidth(2)
                w.setframerate(sample_rate)
                w.writeframes(interleaved.tobytes())
            finally:
                w.close()
            return path
        except Exception as e:
            print(f"\033[93m[Spaces Image Save] AIFF write unavailable ({e}); writing WAV instead.\033[0m")
            path = os.path.splitext(path)[0] + ".wav"

    import wave
    ints = (data * 32767.0).astype("<i2")            # WAV samples are little-endian
    interleaved = ints.T.reshape(-1)
    w = wave.open(path, "wb")
    try:
        w.setnchannels(data.shape[0])
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(interleaved.tobytes())
    finally:
        w.close()
    return path


def _sz_next_version(folder, basename):
    """Scan ``folder`` for existing entries named ``{basename}_#####`` (files or
    directories) and return the next counter (max found + 1, starting at 1).

    This mirrors ComfyUI's "<name>_00001" auto-increment: it matches the digits
    that immediately follow ``{basename}_`` and ignores anything after them, so
    ``name_00003.0010.exr``, ``name_00003.wav`` and a ``name_00003`` folder all
    count as version 3."""
    pat = re.compile('^' + re.escape(basename) + r'_(\d+)(?:[._].*)?$', re.IGNORECASE)
    mx = 0
    try:
        for name in os.listdir(folder):
            m = pat.match(name)
            if m:
                try:
                    mx = max(mx, int(m.group(1)))
                except ValueError:
                    pass
    except (FileNotFoundError, NotADirectoryError):
        pass
    except Exception:
        pass
    return mx + 1


class SZImageSave:
    # Preserve the OIIO writer and its path output for saved workflows.
    DEPRECATED = True
    DESCRIPTION = "Deprecated. For new workflows, use Spaces Save and enable save_to_output to write files."
    BIT_DEPTHS = ["auto", "uint8", "uint16", "half", "float"]
    AUDIO_FORMATS = ["wav", "aiff"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE",),
                "filename_prefix": ("STRING", {"default": "sztoolset/sztoolset"}),
                "file_format": (_SZ_IMG_WRITE_EXTS,),
                "bit_depth": (cls.BIT_DEPTHS, {"default": "auto"}),
                "first_frame": ("INT", {"default": 1001, "min": 0, "max": 1000000}),
                "frame_padding": ("INT", {"default": 4, "min": 1, "max": 9}),
                "include_frame_number": ("BOOLEAN", {"default": True}),
                "auto_version": ("BOOLEAN", {"default": True}),
                "create_directory": ("BOOLEAN", {"default": False}),
                "audio_format": (cls.AUDIO_FORMATS, {"default": "wav"}),
            },
            "optional": {
                "mask": ("MASK",),
                "audio": ("AUDIO",),
            },
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("path",)
    FUNCTION = "save"
    OUTPUT_NODE = True
    CATEGORY = "Spaces/Tools/Image"

    @staticmethod
    def _oiio_type(oiio, bit_depth, ext):
        ext = ext.lower()
        if bit_depth == "auto":
            if ext in ("exr", "sxr", "mxr", "hdr", "rgbe", "pfm"):
                bit_depth = "half"
            elif ext in ("dpx", "tif", "tiff"):
                bit_depth = "uint16"
            else:
                bit_depth = "uint8"
        return {
            "uint8": oiio.UINT8,
            "uint16": oiio.UINT16,
            "half": oiio.HALF,
            "float": oiio.FLOAT,
        }.get(bit_depth, oiio.UINT8)

    @staticmethod
    def _split_prefix(filename_prefix):
        """Split the filename prefix into an absolute (directory, basename) pair.
        Relative prefixes resolve under ComfyUI's output directory; absolute
        prefixes are used as-is. The directory is not created here."""
        prefix = (filename_prefix or "").strip().strip('"')
        if not prefix:
            prefix = "sz"
        if os.path.isabs(prefix):
            full = prefix
        else:
            try:
                base = folder_paths.get_output_directory()
            except Exception:
                base = os.getcwd()
            full = os.path.join(base, prefix)
        full = os.path.normpath(full)
        return os.path.dirname(full), os.path.basename(full)

    def save(self, images, filename_prefix, file_format, bit_depth,
             first_frame, frame_padding, include_frame_number,
             auto_version=True, create_directory=False, audio_format="wav",
             mask=None, audio=None):
        try:
            import OpenImageIO as oiio
        except Exception as e:
            raise RuntimeError(
                "Spaces Image Save requires the OpenImageIO python module. "
                "Install it with: pip install OpenImageIO") from e

        ext = (file_format or "exr").lower().lstrip(".")
        oiio_type = self._oiio_type(oiio, bit_depth, ext)

        base_dir, basename = self._split_prefix(filename_prefix)
        if not basename:
            basename = "sz"
        if base_dir:
            os.makedirs(base_dir, exist_ok=True)

        # auto-detect the last version in the output dir and bump the counter,
        # mirroring ComfyUI's "<name>_00001" numbering on the prefix (and on the
        # subdirectory name when create_directory is enabled)
        if auto_version:
            counter = _sz_next_version(base_dir, basename)
            basename = f"{basename}_{counter:05d}"

        # optionally drop the outputs into a subfolder named after the prefix
        if create_directory:
            out_dir = os.path.join(base_dir, basename)
            os.makedirs(out_dir, exist_ok=True)
        else:
            out_dir = base_dir
        full_prefix = os.path.join(out_dir, basename)

        img = images
        if img.dim() == 3:
            img = img.unsqueeze(0)             # [H,W,C] -> [1,H,W,C]
        batch = img.shape[0]

        # align mask batch to the image batch when a mask is supplied
        msk = mask
        if msk is not None:
            if msk.dim() == 2:
                msk = msk.unsqueeze(0)
            if msk.shape[0] == 1 and batch > 1:
                msk = msk.repeat(batch, 1, 1)

        # jpeg-family formats cannot store alpha
        want_alpha = msk is not None and ext not in ("jpg", "jpeg", "jpe")
        if msk is not None and not want_alpha:
            print(f"\033[93m[Spaces Image Save] '{ext}' has no alpha channel; ignoring mask.\033[0m")

        numbered = include_frame_number or batch > 1
        saved = []
        for i in range(batch):
            rgb = img[i].detach().cpu().float().numpy()        # [H,W,C]
            if rgb.ndim == 2:
                rgb = np.stack([rgb] * 3, axis=-1)
            if rgb.shape[2] > 3:
                rgb = rgb[:, :, :3]
            elif rgb.shape[2] < 3:
                rgb = np.repeat(rgb[:, :, :1], 3, axis=2)

            if want_alpha:
                a = msk[i].detach().cpu().float().numpy()
                if a.shape[:2] != rgb.shape[:2]:
                    at = torch.from_numpy(np.ascontiguousarray(a))[None, None]
                    at = F.interpolate(at, size=rgb.shape[:2], mode="bilinear", align_corners=False)
                    a = at[0, 0].numpy()
                pix = np.concatenate([rgb, a[:, :, None]], axis=2)
            else:
                pix = rgb
            pix = np.ascontiguousarray(pix, dtype=np.float32)

            h, w, nch = pix.shape
            if numbered:
                frame_no = first_frame + i
                path = f"{full_prefix}.{frame_no:0{frame_padding}d}.{ext}"
            else:
                path = f"{full_prefix}.{ext}"

            spec = oiio.ImageSpec(w, h, nch, oiio_type)  # 4ch auto-names R,G,B,A
            out = oiio.ImageOutput.create(path)
            if out is None:
                raise RuntimeError(f"Spaces Image Save: no OpenImageIO writer for '{path}'")
            if not out.open(path, spec):
                raise RuntimeError(f"Spaces Image Save: could not open '{path}': {out.geterror()}")
            if not out.write_image(pix):
                err = out.geterror()
                out.close()
                raise RuntimeError(f"Spaces Image Save: failed writing '{path}': {err}")
            out.close()
            saved.append(path)
            print(f"[Spaces Image Save] wrote {path}")

        # optional audio: one sidecar file for the whole sequence
        if audio is not None:
            audio_ext = "aiff" if audio_format == "aiff" else "wav"
            audio_path = f"{full_prefix}.{audio_ext}"
            try:
                written = _sz_save_audio(audio, audio_path, audio_format)
                if written:
                    print(f"[Spaces Image Save] wrote {written}")
            except Exception as e:
                print(f"\033[91m[Spaces Image Save] audio save failed: {e}\033[0m")

        if numbered:
            pattern = f"{full_prefix}.{'#' * frame_padding}.{ext}"
        else:
            pattern = saved[0] if saved else f"{full_prefix}.{ext}"
        return (pattern,)


# ---------------------------------------------------------------------------
# SZColorTransform  --  OCIO color transforms
# ---------------------------------------------------------------------------
# The config is picked per node rather than at import time: the one bundled with
# this repo, the one $OCIO points at, or any config compiled into
# PyOpenColorIO -- which is where ACES 1.3 and ACES 2.0 come from. Configs,
# their name lists and the CPU processors are all built on demand and cached;
# none of it is cheap enough to repeat per execution.
_SZ_OCIO_BUNDLED = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                   "ocio", "config.ocio")

# These are widget values, so they end up in the workflow. The two config
# sources stay deliberately version-free: they name where a config comes from,
# not which ACES release it happens to be.
_SZ_CFG_BUNDLED = "bundled"
_SZ_CFG_ENV = "$OCIO"

# output_view value meaning "no display/view, convert to output_colorspace".
_SZ_NO_VIEW = "(none)"

# "<display> / <view>" is one widget value, so display and view survive as a
# single entry in the workflow.
_SZ_VIEW_SEP = " / "


def _sz_ocio_config_names():
    """The configs the node offers, in widget order.

    The built-in "-latest" aliases are left out on purpose: they follow the
    PyOpenColorIO version, and since a workflow stores colorspaces by name, a
    config changing underneath a saved workflow would silently invalidate it.
    Every built-in is listed explicitly instead -- their names carry the ACES
    and OCIO versions.
    """
    names = []
    if os.path.isfile(_SZ_OCIO_BUNDLED):
        names.append(_SZ_CFG_BUNDLED)
    if os.environ.get("OCIO"):
        names.append(_SZ_CFG_ENV)
    try:
        names.extend(entry[0]
                     for entry in ocio.BuiltinConfigRegistry().getBuiltinConfigs())
    except Exception as e:
        print(f"[Spaces Color Transform] built-in OCIO configs unavailable: {e}")
    return names


_SZ_OCIO_CONFIG_NAMES = _sz_ocio_config_names()

if not _SZ_OCIO_CONFIG_NAMES:
    raise RuntimeError(
        "Spaces Color Transform: no OCIO config found. Expected "
        f"'{_SZ_OCIO_BUNDLED}', a config in $OCIO, or configs built into "
        "PyOpenColorIO.")


def _sz_view_name(display, view):
    return f"{display}{_SZ_VIEW_SEP}{view}"


def _sz_load_ocio_config(name):
    if name == _SZ_CFG_BUNDLED:
        return ocio.Config.CreateFromFile(_SZ_OCIO_BUNDLED)
    if name == _SZ_CFG_ENV:
        return ocio.Config.CreateFromEnv()
    return ocio.Config.CreateFromBuiltinConfig(name)


_SZ_OCIO_CACHE = {}


def _sz_ocio(config_name):
    """(config, colorspace names, display/view names) for a config, cached."""
    entry = _SZ_OCIO_CACHE.get(config_name)
    if entry is None:
        cfg = _sz_load_ocio_config(config_name)
        colorspaces = list(cfg.getColorSpaceNames())
        if not colorspaces:
            raise RuntimeError(
                f"OCIO config '{config_name}' exposes no colorspaces.")
        views = [_SZ_NO_VIEW]
        for display in cfg.getDisplays():
            views.extend(_sz_view_name(display, v)
                         for v in cfg.getViews(display))
        entry = (cfg, colorspaces, views)
        _SZ_OCIO_CACHE[config_name] = entry
    return entry


def _sz_resolve_view(cfg, name):
    """(display, view) behind a "<display> / <view>" widget value, or None.

    Matched against the config rather than split on the separator, so a display
    or view name that contains one can't be mis-parsed.
    """
    for display in cfg.getDisplays():
        for view in cfg.getViews(display):
            if _sz_view_name(display, view) == name:
                return display, view
    return None


def _sz_find_name(names, *required_substrings):
    """First name containing all the given substrings (case insensitive)."""
    for name in names:
        low = name.lower()
        if all(s.lower() in low for s in required_substrings):
            return name
    return None


def _sz_ocio_defaults(config_name):
    """(input_colorspace, output_colorspace, output_view) a config starts on."""
    cfg, colorspaces, views = _sz_ocio(config_name)

    # The working space, from the config's own role where it has one.
    role = cfg.getColorSpace(ocio.ROLE_SCENE_LINEAR)
    src = role.getName() if role is not None else None
    if src not in colorspaces:
        src = _sz_find_name(colorspaces, "acescg") or colorspaces[0]

    dst = (_sz_find_name(colorspaces, "output", "srgb")
           or _sz_find_name(colorspaces, "srgb", "display")
           or _sz_find_name(colorspaces, "srgb")
           or src)

    # OCIO v1 ACES configs bake the RRT + ODT into their "Output - *"
    # colorspaces, so a plain conversion already is the display path. OCIO v2
    # splits the view transform back out: converting to a display colorspace
    # there applies the display encoding only -- no tone mapping -- so those
    # configs start on their own default display/view instead.
    view = _SZ_NO_VIEW
    if cfg.getMajorVersion() >= 2:
        try:
            display = cfg.getDefaultDisplay()
            candidate = _sz_view_name(display, cfg.getDefaultView(display))
        except Exception:
            candidate = None
        if candidate in views:
            view = candidate
    return src, dst, view


# Only the config a fresh node starts on is loaded at import time; the rest wait
# until something asks for them.
_SZ_DEFAULT_CONFIG = _SZ_OCIO_CONFIG_NAMES[0]
_, _SZ_COLORSPACES, _SZ_VIEWS = _sz_ocio(_SZ_DEFAULT_CONFIG)
(_SZ_DEFAULT_INPUT, _SZ_DEFAULT_OUTPUT,
 _SZ_DEFAULT_VIEW) = _sz_ocio_defaults(_SZ_DEFAULT_CONFIG)

print(f"[Spaces Color Transform] {len(_SZ_OCIO_CONFIG_NAMES)} OCIO configs "
      f"available, starting on '{_SZ_DEFAULT_CONFIG}' "
      f"({len(_SZ_COLORSPACES)} colorspaces)")
print(f"[Spaces Color Transform] default: '{_SZ_DEFAULT_INPUT}' -> "
      f"'{_SZ_DEFAULT_OUTPUT}' (view: {_SZ_DEFAULT_VIEW})")

# Processors are built on demand (one per config/input/output/view combination)
# and cached, so we only pay the build cost once per combination.
_SZ_PROC_CACHE = {}


def _sz_get_processor(config_name, input_cs, output_cs, output_view):
    """Cached CPUProcessor for one transform.

    With a display/view selected the conversion runs through it and output_cs is
    unused; otherwise it is a plain colorspace -> colorspace conversion.
    """
    key = (config_name, input_cs, output_cs, output_view)
    proc = _SZ_PROC_CACHE.get(key)
    if proc is None:
        cfg = _sz_ocio(config_name)[0]
        if output_view and output_view != _SZ_NO_VIEW:
            pair = _sz_resolve_view(cfg, output_view)
            if pair is None:
                raise ValueError(
                    f"'{output_view}' is not a display/view in OCIO config "
                    f"'{config_name}'.")
            transform = ocio.DisplayViewTransform(src=input_cs, display=pair[0],
                                                  view=pair[1])
            proc = cfg.getProcessor(transform, ocio.TRANSFORM_DIR_FORWARD)
        else:
            proc = cfg.getProcessor(input_cs, output_cs)
        proc = proc.getDefaultCPUProcessor()
        _SZ_PROC_CACHE[key] = proc
    return proc


# Resolve transforms on first use. Missing LFS assets must not prevent
# unrelated Spaces nodes from registering.
try:
    @PromptServer.instance.routes.get("/sztoolset/ocio/config")
    async def _sz_ocio_config_route(request):
        """The colorspaces, display/views and defaults of one OCIO config.

        The node UI calls this when the config widget changes: the combo lists
        baked into INPUT_TYPES only describe whichever config a fresh node
        starts on.
        """
        name = request.rel_url.query.get("name", _SZ_DEFAULT_CONFIG)
        if name not in _SZ_OCIO_CONFIG_NAMES:
            return web.Response(status=404, text=f"unknown OCIO config '{name}'")
        loop = asyncio.get_event_loop()
        try:
            (_, colorspaces, views), defaults = await loop.run_in_executor(
                None, lambda: (_sz_ocio(name), _sz_ocio_defaults(name)))
        except Exception as e:
            return web.Response(status=500, text=f"{type(e).__name__}: {e}")

        return web.json_response({
            "colorspaces": colorspaces,
            "views": views,
            "defaults": {
                "input_colorspace": defaults[0],
                "output_colorspace": defaults[1],
                "output_view": defaults[2],
            },
        }, headers={"Cache-Control": "no-store"})
except Exception as e:  # pragma: no cover - registration guard (e.g. reload)
    print(f"[Spaces Color Transform] failed to register config route: {e}")


class SZColorTransform:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "ocio_config": (_SZ_OCIO_CONFIG_NAMES, {
                    "default": _SZ_DEFAULT_CONFIG,
                    "tooltip": "Which OCIO config to use. 'bundled' is the "
                               "config.ocio shipped in this repo, '$OCIO' the "
                               "one the environment variable points at; the "
                               "rest are built into PyOpenColorIO and carry "
                               "their ACES and OCIO versions in the name. "
                               "Colorspace names differ between configs, so "
                               "changing this resets the two below.",
                }),
                "input_colorspace": (_SZ_COLORSPACES, {
                    "default": _SZ_DEFAULT_INPUT,
                    "tooltip": "Colorspace the incoming image is already in.",
                }),
                "output_colorspace": (_SZ_COLORSPACES, {
                    "default": _SZ_DEFAULT_OUTPUT,
                    "tooltip": "Colorspace to convert to. Ignored while a "
                               "display/view is selected.",
                }),
                "output_view": (_SZ_VIEWS, {
                    "default": _SZ_DEFAULT_VIEW,
                    "tooltip": "Convert through a display/view instead of "
                               "straight to a colorspace. Needed for the "
                               "tonemapped display path on OCIO v2 configs "
                               "(ACES 1.3 / 2.0), where converting to a "
                               "'... - Display' colorspace applies the display "
                               "encoding only and leaves the view transform -- "
                               "the ACES tone scale -- out.",
                }),
                "clamp": ("BOOLEAN", {
                    "default": True,
                    "tooltip": "Clamp the result to 0-1. Turn off to keep "
                               "values outside the display range, e.g. when "
                               "converting between scene-linear spaces.",
                }),
            }
        }

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "transform"
    CATEGORY = "Spaces/Tools/Image"

    @classmethod
    def VALIDATE_INPUTS(cls, ocio_config, input_colorspace, output_colorspace,
                        output_view):
        """Check the names against the selected config.

        Naming an input here also switches off ComfyUI's own combo check for it,
        which is the point: those lists only cover the config a fresh node
        starts on, while the widget may hold a name from any of them.
        """
        if ocio_config not in _SZ_OCIO_CONFIG_NAMES:
            return (f"Unknown OCIO config '{ocio_config}'. Available: "
                    f"{', '.join(_SZ_OCIO_CONFIG_NAMES)}")
        try:
            _, colorspaces, views = _sz_ocio(ocio_config)
        except Exception as e:
            return f"Could not load OCIO config '{ocio_config}': {e}"

        if input_colorspace not in colorspaces:
            return (f"'{input_colorspace}' is not a colorspace in OCIO config "
                    f"'{ocio_config}'.")
        if output_view not in views:
            return (f"'{output_view}' is not a display/view in OCIO config "
                    f"'{ocio_config}'.")
        # output_colorspace is unused while a display/view is selected, and may
        # well still hold a name from another config.
        if output_view == _SZ_NO_VIEW and output_colorspace not in colorspaces:
            return (f"'{output_colorspace}' is not a colorspace in OCIO config "
                    f"'{ocio_config}'.")
        return True

    def transform(self, image, ocio_config, input_colorspace, output_colorspace,
                  output_view, clamp):
        cpu = _sz_get_processor(ocio_config, input_colorspace,
                                   output_colorspace, output_view)

        frames = []
        for i in range(image.shape[0]):
            frame = np.ascontiguousarray(
                image[i, ..., :3].detach().cpu().numpy().astype(np.float32))
            cpu.applyRGB(frame)
            if clamp:
                np.clip(frame, 0.0, 1.0, out=frame)
            frames.append(torch.from_numpy(frame))

        out = torch.stack(frames, dim=0).to(image.device)
        return (out,)


# ---------------------------------------------------------------------------
# SZMath  --  standard math operations with a live in-node result preview
# ---------------------------------------------------------------------------
class SZMath:
    """Apply a math operation across two or more numeric operands.

    Two operands (``a`` and ``b``) are always available as widgets. Additional
    operands (``c``, ``d`` ...) are added on demand from the node UI and arrive
    here as keyword arguments. The computed result is returned as both FLOAT and
    INT and is sent back to the frontend for the read-only in-node preview.
    """

    # n-ary operations fold across every operand; the remaining operations use
    # the first operand ``a`` (and, for clamp_min/clamp_max, the ``param`` value).
    OPERATIONS = [
        "add", "subtract", "multiply", "divide", "power", "modulo",
        "min", "max", "average",
        "abs", "negate", "floor", "ceil", "round",
        "sqrt", "square", "sign", "reciprocal", "log", "exp",
        "clamp_min", "clamp_max",
    ]
    UNARY = {
        "abs", "negate", "floor", "ceil", "round",
        "sqrt", "square", "sign", "reciprocal", "log", "exp",
        "clamp_min", "clamp_max",
    }

    # Maximum number of operands (a, b + extras). Extra operand input names are
    # c, d, e, ... and must match the names the JS adds as input sockets.
    MAX_INPUTS = 16

    @staticmethod
    def _extra_names():
        return [chr(ord('a') + i) for i in range(2, SZMath.MAX_INPUTS)]

    @classmethod
    def INPUT_TYPES(cls):
        optional = {
            name: ("FLOAT", {"default": 0.0, "forceInput": True})
            for name in cls._extra_names()
        }
        return {
            "required": {
                "operation": (cls.OPERATIONS, {"default": "add"}),
                "a": ("FLOAT", {"default": 0.0, "step": 0.01}),
                "b": ("FLOAT", {"default": 0.0, "step": 0.01}),
                # constant used by parameterized ops (clamp_min / clamp_max)
                "param": ("FLOAT", {"default": 4.0, "step": 0.01}),
            },
            "optional": optional,
        }

    RETURN_TYPES = ("FLOAT", "INT")
    RETURN_NAMES = ("float", "int")
    FUNCTION = "compute"
    CATEGORY = "Spaces/Tools/Math"
    OUTPUT_NODE = True  # always run so the in-node preview stays live

    # ------------------------------------------------------------------
    @staticmethod
    def _apply(op, v, param=0.0):
        first = v[0]
        if op == "add":
            return sum(v)
        if op == "subtract":
            r = v[0]
            for x in v[1:]:
                r -= x
            return r
        if op == "multiply":
            r = 1.0
            for x in v:
                r *= x
            return r
        if op == "divide":
            r = v[0]
            for x in v[1:]:
                if x == 0:
                    print("\033[93m[Spaces Math] divide by zero; skipping zero divisor\033[0m")
                    continue
                r /= x
            return r
        if op == "power":
            r = v[0]
            for x in v[1:]:
                r = r ** x
            return r
        if op == "modulo":
            r = v[0]
            for x in v[1:]:
                if x == 0:
                    continue
                r %= x
            return r
        if op == "min":
            return min(v)
        if op == "max":
            return max(v)
        if op == "average":
            return sum(v) / len(v)
        # unary operations use the first operand only
        if op == "abs":
            return abs(first)
        if op == "negate":
            return -first
        if op == "floor":
            return float(math.floor(first))
        if op == "ceil":
            return float(math.ceil(first))
        if op == "round":
            return float(round(first))
        if op == "sqrt":
            return math.sqrt(first) if first >= 0 else float('nan')
        if op == "square":
            return first * first
        if op == "sign":
            return float((first > 0) - (first < 0))
        if op == "reciprocal":
            return 1.0 / first if first != 0 else float('inf')
        if op == "log":
            return math.log(first) if first > 0 else float('nan')
        if op == "exp":
            return math.exp(first)
        # parameterized clamps: f(x) = max(x, param) / min(x, param)
        if op == "clamp_min":
            return max(first, param)
        if op == "clamp_max":
            return min(first, param)
        return first

    @staticmethod
    def _format(result):
        try:
            if isinstance(result, float):
                if math.isnan(result):
                    return "NaN"
                if math.isinf(result):
                    return "Inf" if result > 0 else "-Inf"
                if result == int(result) and abs(result) < 1e15:
                    return str(int(result))
                return f"{result:.6f}".rstrip("0").rstrip(".")
            return str(result)
        except Exception:
            return str(result)

    # ------------------------------------------------------------------
    def compute(self, operation, a, b, param=0.0, **kwargs):
        operands = [float(a), float(b)]
        for name in self._extra_names():
            val = kwargs.get(name)
            if val is None:
                continue
            try:
                operands.append(float(val))
            except (TypeError, ValueError):
                pass

        try:
            result = self._apply(operation, operands, float(param))
        except Exception as e:
            print(f"\033[91m[Spaces Math] error computing '{operation}': {e}\033[0m")
            result = 0.0

        # power on a negative base with a fractional exponent yields a complex
        if isinstance(result, complex):
            result = float('nan')

        result = float(result)

        try:
            int_result = int(result)  # truncate toward zero, like SZFloatToInt
        except (ValueError, OverflowError):
            int_result = 0

        text = self._format(result)
        return {"ui": {"text": [text]}, "result": (result, int_result)}


# ---------------------------------------------------------------------------
# SZMathExpression  --  evaluate a formula string over named operands,
# with the same function set as SZMath and a live in-node result preview
# ---------------------------------------------------------------------------
# A small, safe expression evaluator built on the ast module: only numeric
# literals, the named operands, a fixed whitelist of math functions / constants
# and the arithmetic operators are permitted. Attribute access, subscripts,
# comprehensions, and calls to anything outside the whitelist all raise, so a
# formula can never reach arbitrary Python (no "__import__", "().__class__" ...).
# Every value is coerced to float, which also defends against integer-power
# blow-ups such as "2 ** 1000000000".
_SZ_EXPR_BINOPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}

_SZ_EXPR_UNARYOPS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def _sz_expr_namespace():
    """Function + constant names available inside a formula. Mirrors the
    SZMath operations (floor, ceil, sqrt, clamp_min ...) and adds the
    common trig / log helpers you would expect from a calculator."""
    def sign(x):
        return float((x > 0) - (x < 0))

    def reciprocal(x):
        return 1.0 / x if x != 0 else float("inf")

    def log(x):
        return math.log(x) if x > 0 else float("nan")

    def sqrt(x):
        return math.sqrt(x) if x >= 0 else float("nan")

    def average(*a):
        return sum(a) / len(a) if a else 0.0

    def clamp(x, lo, hi):
        return max(lo, min(x, hi))

    return {
        # same set as SZMath
        "abs": abs,
        "floor": lambda x: float(math.floor(x)),
        "ceil": lambda x: float(math.ceil(x)),
        "round": lambda x, n=0: float(round(x, int(n))),
        "sqrt": sqrt,
        "square": lambda x: x * x,
        "sign": sign,
        "reciprocal": reciprocal,
        "log": log,          # natural log, matching SZMath
        "exp": math.exp,
        "min": min,
        "max": max,
        "average": average,
        "clamp_min": lambda x, p: max(x, p),
        "clamp_max": lambda x, p: min(x, p),
        # extra calculator conveniences
        "avg": average,
        "clamp": clamp,
        "pow": lambda x, y: x ** y,
        "mod": math.fmod,
        "fmod": math.fmod,
        "trunc": lambda x: float(math.trunc(x)),
        "ln": log,
        "log10": lambda x: math.log10(x) if x > 0 else float("nan"),
        "log2": lambda x: math.log2(x) if x > 0 else float("nan"),
        "hypot": math.hypot,
        "atan2": math.atan2,
        "sin": math.sin, "cos": math.cos, "tan": math.tan,
        "asin": math.asin, "acos": math.acos, "atan": math.atan,
        "sinh": math.sinh, "cosh": math.cosh, "tanh": math.tanh,
        "radians": math.radians, "degrees": math.degrees,
        # constants (an operand of the same name shadows these)
        "pi": math.pi,
        "e": math.e,
        "tau": math.tau,
    }


_SZ_EXPR_BASE_NS = _sz_expr_namespace()


def _sz_eval_expr(node, names):
    """Recursively evaluate a whitelisted ast node to a float."""
    if isinstance(node, ast.Expression):
        return _sz_eval_expr(node.body, names)
    if isinstance(node, ast.Constant):
        if isinstance(node.value, bool) or not isinstance(node.value, (int, float)):
            raise ValueError(f"only numbers are allowed, not {node.value!r}")
        return float(node.value)
    if isinstance(node, ast.Name):
        if node.id in names:
            return names[node.id]
        raise NameError(f"unknown name '{node.id}'")
    if isinstance(node, ast.BinOp):
        op = _SZ_EXPR_BINOPS.get(type(node.op))
        if op is None:
            raise ValueError(f"operator '{type(node.op).__name__}' is not allowed")
        return op(_sz_eval_expr(node.left, names),
                  _sz_eval_expr(node.right, names))
    if isinstance(node, ast.UnaryOp):
        op = _SZ_EXPR_UNARYOPS.get(type(node.op))
        if op is None:
            raise ValueError(f"unary '{type(node.op).__name__}' is not allowed")
        return op(_sz_eval_expr(node.operand, names))
    if isinstance(node, ast.Call):
        if not isinstance(node.func, ast.Name):
            raise ValueError("only direct function calls are allowed")
        fn = names.get(node.func.id)
        if not callable(fn):
            raise NameError(f"unknown function '{node.func.id}'")
        if node.keywords:
            raise ValueError("keyword arguments are not allowed")
        return fn(*[_sz_eval_expr(a, names) for a in node.args])
    raise ValueError(f"'{type(node).__name__}' is not allowed in an expression")


class SZMathExpression:
    """Evaluate a formula string over named operands.

    The operands ``a`` and ``b`` are always available as widgets; further
    operands (``c``, ``d`` ...) are added on demand from the node UI, exactly
    like Spaces Math, and are referenced by name inside the expression. The same
    function set as Spaces Math is available (floor, ceil, sqrt, clamp_min ...)
    plus the usual trig / log helpers and the constants pi, e and tau.

    Example: ``ceil(sqrt(a * a + b * b)) + clamp_min(c, 0)``
    """

    # Extra operand names (c, d ...) must match the sockets the JS adds.
    MAX_INPUTS = 16

    @staticmethod
    def _extra_names():
        return [chr(ord('a') + i) for i in range(2, SZMathExpression.MAX_INPUTS)]

    @classmethod
    def INPUT_TYPES(cls):
        optional = {
            name: ("FLOAT", {"default": 0.0, "forceInput": True})
            for name in cls._extra_names()
        }
        return {
            "required": {
                "expression": ("STRING", {"default": "a + b", "multiline": True}),
                "a": ("FLOAT", {"default": 0.0, "step": 0.01}),
                "b": ("FLOAT", {"default": 0.0, "step": 0.01}),
            },
            "optional": optional,
        }

    RETURN_TYPES = ("FLOAT", "INT")
    RETURN_NAMES = ("float", "int")
    FUNCTION = "compute"
    CATEGORY = "Spaces/Tools/Math"
    OUTPUT_NODE = True  # always run so the in-node preview stays live

    def compute(self, expression, a, b, **kwargs):
        # constants + functions first; operands added last so a connected
        # operand named e.g. "e" shadows the built-in constant of that name.
        names = dict(_SZ_EXPR_BASE_NS)
        names["a"] = float(a)
        names["b"] = float(b)
        for name in self._extra_names():
            val = kwargs.get(name)
            if val is None:
                continue
            try:
                names[name] = float(val)
            except (TypeError, ValueError):
                pass

        expr = (expression or "").strip()
        if not expr:
            return {"ui": {"text": ["0"]}, "result": (0.0, 0)}

        try:
            tree = ast.parse(expr, mode="eval")
            result = _sz_eval_expr(tree, names)
        except Exception as e:
            print(f"\033[91m[Spaces Math Expression] error in '{expr}': {e}\033[0m")
            return {"ui": {"text": [f"error: {e}"]}, "result": (0.0, 0)}

        # a negative base to a fractional power yields a complex number
        if isinstance(result, complex):
            result = float("nan")
        try:
            result = float(result)
        except (TypeError, ValueError):
            print(f"\033[91m[Spaces Math Expression] '{expr}' did not evaluate "
                  f"to a number\033[0m")
            return {"ui": {"text": ["error: not a number"]}, "result": (0.0, 0)}

        try:
            int_result = int(result)  # truncate toward zero, like Spaces Math
        except (ValueError, OverflowError):
            int_result = 0

        text = SZMath._format(result)
        return {"ui": {"text": [text]}, "result": (result, int_result)}


# ---------------------------------------------------------------------------
# SZGrade / SZColorCorrect  --  Nuke's Grade and ColorCorrect
#
# Grade (learn.foundry.com .../color_nodes/grade.html):
#     A = multiply * (gain - lift) / (whitepoint - blackpoint)
#     B = offset + lift - A * blackpoint
#     out = pow(A * in + B, 1/gamma)
# applied per channel, then the optional black/white clamps.
#
# ColorCorrect (learn.foundry.com .../color_nodes/colorcorrect.html):
# every group (shadows, midtones, highlights and master) runs
#     saturation -> contrast -> gamma -> gain -> offset
# The three tonal ranges are corrected from the same source pixel and mixed by
# the lookup curves of the "ranges" tab, which are driven by pixel luminance;
# the midtone weight is always 1 minus the other two. The master group is then
# applied on top of the mixed result.
#
# Nuke's colour knobs are exposed the same way here: one ganged value per knob
# plus per-channel r/g/b values that the js extension unfolds when per_channel
# is turned on (and keeps ganged while the main value is dragged). ColorCorrect
# carries a lot of those, so its knobs are split into folding sections, one per
# tonal range plus ranges and output; the show_* toggles driving them are UI
# only and every widget between two of them belongs to the section above.
# ---------------------------------------------------------------------------

_SZ_LUMA_MATH = ["Rec 709", "Rec 601", "Average", "Maximum"]
_SZ_LUMA_COEFFS = {
    "Rec 709": (0.2126, 0.7152, 0.0722),
    "Rec 601": (0.299, 0.587, 0.114),
    "Average": (1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0),
}

# Which channels a correction is written back to. Alpha entries only do
# something when the incoming IMAGE actually carries a 4th channel.
_SZ_CHANNEL_SETS = {
    "rgb": (True, True, True, False),
    "rgba": (True, True, True, True),
    "red": (True, False, False, False),
    "green": (False, True, False, False),
    "blue": (False, False, True, False),
    "alpha": (False, False, False, True),
    "none": (False, False, False, False),
}

_SZ_CC_CHANNEL_SETS = ["rgb", "red", "green", "blue", "none"]


def _sz_luminance(rgb, luminance_math):
    """Luminance of an [..., 3] tensor, keeping the trailing dimension."""
    if luminance_math == "Maximum":
        return rgb.max(dim=-1, keepdim=True).values
    coeffs = _SZ_LUMA_COEFFS.get(luminance_math, _SZ_LUMA_COEFFS["Rec 709"])
    w = torch.tensor(coeffs, dtype=rgb.dtype, device=rgb.device)
    return (rgb * w).sum(dim=-1, keepdim=True)


def _sz_color_knob(name, default, opts, tooltip):
    """One Nuke colour knob: a ganged value plus its per-channel components."""
    knob = {name: ("FLOAT", {**opts, "default": default, "tooltip": tooltip})}
    for chan in ("r", "g", "b"):
        knob[f"{name}_{chan}"] = ("FLOAT", {
            **opts,
            "default": default,
            "tooltip": f"{name} for the {chan} channel (only used when per_channel is on).",
        })
    return knob


def _sz_section_toggle(label, default):
    """A section header: folds the widgets that follow it in or out.

    Purely a UI control -- the node never reads it. It is a real input rather
    than a widget the js side adds, because a frontend-only widget sitting in
    the middle of the list shifts every widget value saved after it.
    """
    return ("BOOLEAN", {
        "default": default,
        "label_on": "open",
        "label_off": "closed",
        "tooltip": f"Fold the {label} controls in or out. Display only, it "
                   f"never changes the output.",
    })


def _sz_knob_values(kw, name, per_channel, num_channels, device):
    """Expand a colour knob into a [num_channels] tensor.

    With per_channel off every channel follows the ganged value. With it on the
    r/g/b components drive the colour channels; any further channel (alpha)
    stays on the ganged value, matching the 4th field of a Nuke colour knob
    being left at its default.
    """
    master = float(kw.get(name, 0.0))
    if per_channel:
        comps = [float(kw.get(f"{name}_{c}", master)) for c in ("r", "g", "b")]
    else:
        comps = [master, master, master]
    comps = comps[:num_channels]
    comps += [master] * (num_channels - len(comps))
    return torch.tensor(comps, dtype=torch.float32, device=device)


def _sz_knob_frames(kw, name, per_channel, num_channels, device, anim, count):
    """_sz_knob_values frame by frame, as a [count, 1, 1, num_channels] tensor
    for a keyed knob (any of its components keyed) and [1, 1, 1, num_channels]
    otherwise -- either way it broadcasts against a [B, H, W, C] image."""
    names = [name] + ([f"{name}_{c}" for c in ("r", "g", "b")] if per_channel else [])
    if not anim.any_animated(names):
        return _sz_knob_values(kw, name, per_channel, num_channels, device).view(1, 1, 1, -1)
    static = float(kw.get(name, 0.0))
    master = anim.values(name, static, count, cast=float)
    if per_channel:
        comps = [anim.values(f"{name}_{c}", float(kw.get(f"{name}_{c}", static)), count, cast=float)
                 for c in ("r", "g", "b")]
    else:
        comps = [master, master, master]
    comps = comps[:num_channels]
    comps += [master] * (num_channels - len(comps))
    t = torch.tensor(comps, dtype=torch.float32, device=device)       # [C, count]
    return t.t().contiguous().view(count, 1, 1, num_channels)


def _sz_anim_knobs(knobs):
    """The keyable names of a set of colour knobs: each ganged value and its
    r/g/b components."""
    return tuple(k + sfx for k in knobs for sfx in ("", "_r", "_g", "_b"))


def _sz_gamma(x, gamma, reverse=False):
    """Nuke's gamma: pow(x, 1/gamma), values <= 0 pass through untouched.

    gamma is a per-channel tensor. A gamma of 0 or less collapses the forward
    transfer into a step at 1 (0 below, 1 at, inf above) and is not invertible,
    so the reverse direction leaves those channels alone.
    """
    safe = torch.clamp(gamma, min=1e-12)
    exponent = safe if reverse else 1.0 / safe
    lit = torch.pow(torch.clamp(x, min=0.0), exponent)
    out = torch.where(x > 0, lit, x)
    if bool((gamma <= 0).any()):
        if reverse:
            out = torch.where(gamma <= 0, x, out)
        else:
            step = torch.where(
                x < 1.0,
                torch.zeros_like(x),
                torch.where(x > 1.0, torch.full_like(x, float("inf")), torch.ones_like(x)),
            )
            out = torch.where(gamma <= 0, step, out)
    return out


def _sz_mask_like(mask, image):
    """Reshape a MASK to [B, H, W, 1] matching image's resolution."""
    m = mask.reshape((-1, 1, mask.shape[-2], mask.shape[-1]))
    if m.shape[2:] != image.shape[1:3]:
        m = F.interpolate(m, size=(image.shape[1], image.shape[2]),
                          mode="bilinear", align_corners=False)
    m = m.permute(0, 2, 3, 1).to(image.dtype)
    if m.shape[0] != image.shape[0] and m.shape[0] != 1:
        m = m[:1]  # a mismatched batch broadcasts from its first frame
    return m


def _sz_finish(original, result, channels, mask, mix):
    """Write the correction back to the selected channels, then mix and mask."""
    flags = _SZ_CHANNEL_SETS.get(channels, _SZ_CHANNEL_SETS["rgb"])
    flags = torch.tensor(flags[:original.shape[-1]], dtype=torch.bool,
                         device=original.device)
    out = torch.where(flags, result, original)

    if torch.is_tensor(mix):  # keyed: one mix per frame, [B, 1, 1, 1]
        weight = mix.to(device=original.device, dtype=original.dtype)
        if mask is not None:
            weight = _sz_mask_like(mask, original) * weight
        return original + (out - original) * weight

    weight = float(mix)
    if mask is not None:
        out = original + (out - original) * (_sz_mask_like(mask, original) * weight)
    elif weight != 1.0:
        out = original + (out - original) * weight
    return out


class SZGrade:
    """Nuke's Grade: linear ramp between black/white points, then gamma."""

    KNOBS = ("blackpoint", "whitepoint", "lift", "gain", "multiply", "offset", "gamma")

    @classmethod
    def INPUT_TYPES(cls):
        wide = {"min": -100.0, "max": 100.0, "step": 0.001}
        gamma_opts = {"min": 0.0, "max": 20.0, "step": 0.001}

        req = {
            "image": ("IMAGE",),
            "channels": (list(_SZ_CHANNEL_SETS), {
                "default": "rgb",
                "tooltip": "Channels the correction is written to.",
            }),
            "per_channel": ("BOOLEAN", {
                "default": False,
                "tooltip": "Unfold every knob into r/g/b values, like expanding "
                           "a Nuke colour knob.",
            }),
        }
        req.update(_sz_color_knob("blackpoint", 0.0, wide,
                                     "Pixels of this value are lifted/lowered to 0."))
        req.update(_sz_color_knob("whitepoint", 1.0, wide,
                                     "Pixels of this value are raised/lowered to 1."))
        req.update(_sz_color_knob("lift", 0.0, wide,
                                     "Colour the blackpoint is remapped to."))
        req.update(_sz_color_knob("gain", 1.0, wide,
                                     "Colour the whitepoint is remapped to."))
        req.update(_sz_color_knob("multiply", 1.0, wide,
                                     "Multiplies the result, preserving the black point."))
        req.update(_sz_color_knob("offset", 0.0, wide,
                                     "Adds a fixed value to the result."))
        req.update(_sz_color_knob("gamma", 1.0, gamma_opts,
                                     "Applies a constant gamma, lightening or "
                                     "darkening the midtones."))
        req.update({
            "black_clamp": ("BOOLEAN", {
                "default": True, "tooltip": "Clamp values below 0 to 0.",
            }),
            "white_clamp": ("BOOLEAN", {
                "default": False, "tooltip": "Clamp values above 1 to 1.",
            }),
            "reverse": ("BOOLEAN", {
                "default": False, "tooltip": "Invert the effect of the node.",
            }),
            "mix": ("FLOAT", {
                "default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01,
                "tooltip": "Dissolve between the original image at 0 and the "
                           "full correction at 1.",
            }),
        })
        return {"required": req, "optional": {"mask": ("MASK",), **anim_input(cls.ANIMATABLE)}}

    ANIMATABLE = _sz_anim_knobs(KNOBS) + ("mix",)
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "grade"
    CATEGORY = "Spaces/Tools/Image"

    def grade(self, image, channels="rgb", per_channel=False, black_clamp=True,
              white_clamp=False, reverse=False, mix=1.0, mask=None, animation="", **kw):
        device = image.device
        num_ch = image.shape[-1]
        src = image.to(torch.float32)
        anim = Animation(animation)
        count = image.shape[0]

        # [1 or B, 1, 1, C] each, so every knob can differ from frame to frame.
        vals = {k: _sz_knob_frames(kw, k, per_channel, num_ch, device, anim, count)
                for k in self.KNOBS}
        if anim.animated("mix"):
            mix = anim.frames("mix", mix, count, device)
        blackpoint, whitepoint = vals["blackpoint"], vals["whitepoint"]
        lift, gain = vals["lift"], vals["gain"]
        multiply, offset, gamma = vals["multiply"], vals["offset"], vals["gamma"]

        # A * in + B is the whole linear part of the grade; a collapsed
        # black-to-white range (d == 0) makes the slope undefined, so Nuke
        # falls back to a slope of 0.
        d = whitepoint - blackpoint
        nonzero_d = d != 0
        A = torch.where(nonzero_d, multiply * (gain - lift) / torch.where(nonzero_d, d, torch.ones_like(d)),
                        torch.zeros_like(d))
        B = offset + lift - A * blackpoint

        if reverse:
            t = _sz_gamma(src, gamma, reverse=True)
            nonzero_a = A != 0
            res = (t - B) / torch.where(nonzero_a, A, torch.ones_like(A))
            res = torch.where(nonzero_a, res, torch.zeros_like(res))
        else:
            res = _sz_gamma(src * A + B, gamma)

        if black_clamp:
            res = res.clamp(min=0.0)
        if white_clamp:
            res = res.clamp(max=1.0)

        out = _sz_finish(src, res, channels, mask, mix)
        return (out.to(image.dtype),)


class SZColorCorrect:
    """Nuke's ColorCorrect: per-tonal-range saturation/contrast/gamma/gain/offset."""

    GROUPS = ("master", "shadows", "midtones", "highlights")
    KNOBS = ("saturation", "contrast", "gamma", "gain", "offset")
    CONTRAST_PIVOT = 0.18

    @classmethod
    def INPUT_TYPES(cls):
        knob_opts = {
            "saturation": ({"min": -10.0, "max": 10.0, "step": 0.001}, 1.0,
                           "Colour intensity; 0 is monochrome, above 1 boosts."),
            "contrast": ({"min": 0.0, "max": 10.0, "step": 0.001}, 1.0,
                         "Tonal separation, pivoting around 0.18."),
            "gamma": ({"min": 0.0, "max": 20.0, "step": 0.001}, 1.0,
                      "Midtone brightness."),
            "gain": ({"min": -20.0, "max": 20.0, "step": 0.001}, 1.0,
                     "Multiplies the result."),
            "offset": ({"min": -10.0, "max": 10.0, "step": 0.001}, 0.0,
                       "Adds a fixed value to the result."),
        }
        group_desc = {
            "master": "the whole tonal range",
            "shadows": "the shadow range only",
            "midtones": "the midtone range only",
            "highlights": "the highlight range only",
        }

        req = {
            "image": ("IMAGE",),
            "channels": (_SZ_CC_CHANNEL_SETS, {
                "default": "rgb",
                "tooltip": "Channels the correction is written to; alpha always "
                           "passes through.",
            }),
            "per_channel": ("BOOLEAN", {
                "default": False,
                "tooltip": "Unfold every knob into r/g/b values, like expanding "
                           "a Nuke colour knob.",
            }),
        }
        # Nuke spreads these over tabs; here every group opens with a section
        # toggle that folds its knobs away, so the node stays readable. The
        # js extension owns the folding -- the toggles never reach the maths.
        for group in cls.GROUPS:
            req[f"show_{group}"] = _sz_section_toggle(group, True)
            for knob in cls.KNOBS:
                opts, default, tip = knob_opts[knob]
                req.update(_sz_color_knob(f"{group}_{knob}", default, opts,
                                             f"{tip} Applied to {group_desc[group]}."))

        range_opts = {"min": 0.0, "max": 10.0, "step": 0.001}
        req.update({
            "show_ranges": _sz_section_toggle("ranges", False),
            "shadow_range_start": ("FLOAT", {
                **range_opts, "default": 0.0,
                "tooltip": "Luminance below which a pixel is fully shadow.",
            }),
            "shadow_range_end": ("FLOAT", {
                **range_opts, "default": 0.09,
                "tooltip": "Luminance above which a pixel holds no shadow.",
            }),
            "highlight_range_start": ("FLOAT", {
                **range_opts, "default": 0.5,
                "tooltip": "Luminance below which a pixel holds no highlight.",
            }),
            "highlight_range_end": ("FLOAT", {
                **range_opts, "default": 1.0,
                "tooltip": "Luminance above which a pixel is fully highlight.",
            }),
            "luminance_math": (_SZ_LUMA_MATH, {
                "default": "Rec 709",
                "tooltip": "Weights used for the range lookup and for saturation.",
            }),
            "test_ranges": ("BOOLEAN", {
                "default": False,
                "tooltip": "Output the range overlay instead of the image: black "
                           "shadows, grey midtones, white highlights, green and "
                           "magenta where ranges blend.",
            }),
            "show_output": _sz_section_toggle("output", True),
            "mix_luminance": ("FLOAT", {
                "default": 0.0, "min": 0.0, "max": 1.0, "step": 0.01,
                "tooltip": "Restore the luminance of the original image; 1 keeps "
                           "the original brightness entirely.",
            }),
            "mix": ("FLOAT", {
                "default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01,
                "tooltip": "Dissolve between the original image at 0 and the "
                           "full correction at 1.",
            }),
        })
        return {"required": req, "optional": {"mask": ("MASK",), **anim_input(cls.ANIMATABLE)}}

    RANGES = ("shadow_range_start", "shadow_range_end", "highlight_range_start", "highlight_range_end")
    ANIMATABLE = ()  # filled in below the class: a class body's comprehension can't see KNOBS
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "correct"
    CATEGORY = "Spaces/Tools/Image"

    @staticmethod
    def _range_curve(lum, start, end, rising):
        """Nuke's range lookup curve: a cubic ramp between start and end."""
        span = end - start
        if torch.is_tensor(span):  # keyed: one range per frame
            span = torch.where(span.abs() < 1e-6, torch.full_like(span, 1e-6), span)
        elif abs(span) < 1e-6:
            span = 1e-6
        u = ((lum - start) / span).clamp(0.0, 1.0)
        u = u * u * (3.0 - 2.0 * u)  # -2x^3 + 3x^2
        return u if rising else 1.0 - u

    def _group(self, rgb, kw, group, per_channel, luminance_math, anim, count):
        device = rgb.device
        knob = lambda name: _sz_knob_frames(kw, f"{group}_{name}", per_channel, 3, device,
                                               anim, count)
        saturation, contrast = knob("saturation"), knob("contrast")
        gamma, gain, offset = knob("gamma"), knob("gain"), knob("offset")

        lum = _sz_luminance(rgb, luminance_math)
        x = lum + (rgb - lum) * saturation
        # Negative values have no meaningful power function, so they ride
        # through contrast and gamma untouched.
        pivot = self.CONTRAST_PIVOT
        x = torch.where(x > 0, torch.pow(x.clamp(min=0.0) / pivot, contrast) * pivot, x)
        x = _sz_gamma(x, gamma)
        return x * gain + offset

    def correct(self, image, channels="rgb", per_channel=False,
                shadow_range_start=0.0, shadow_range_end=0.09,
                highlight_range_start=0.5, highlight_range_end=1.0,
                luminance_math="Rec 709", test_ranges=False,
                mix_luminance=0.0, mix=1.0, mask=None, animation="", **kw):
        src = image.to(torch.float32)
        rgb = src[..., :3]
        anim = Animation(animation)
        count = image.shape[0]
        frames = lambda name, value: (anim.frames(name, value, count, image.device)
                                      if anim.animated(name) else value)
        shadow_range_start = frames("shadow_range_start", shadow_range_start)
        shadow_range_end = frames("shadow_range_end", shadow_range_end)
        highlight_range_start = frames("highlight_range_start", highlight_range_start)
        highlight_range_end = frames("highlight_range_end", highlight_range_end)
        mix_luminance = frames("mix_luminance", mix_luminance)
        mix = frames("mix", mix)

        lum = _sz_luminance(rgb, luminance_math)
        s_scale = self._range_curve(lum, shadow_range_start, shadow_range_end, rising=False)
        h_scale = self._range_curve(lum, highlight_range_start, highlight_range_end, rising=True)
        # "midtones are always equal to 1 minus the other two curves"; overlapping
        # user ranges could push that below 0, which no tonal range should be.
        m_scale = (1.0 - s_scale - h_scale).clamp(min=0.0)

        if test_ranges:
            res = self._range_overlay(s_scale, m_scale, h_scale)
        else:
            g = lambda x, group: self._group(x, kw, group, per_channel, luminance_math, anim, count)
            res = (g(rgb, "shadows") * s_scale
                   + g(rgb, "midtones") * m_scale
                   + g(rgb, "highlights") * h_scale)
            res = g(res, "master")

            keyed_lum = torch.is_tensor(mix_luminance)
            if (float(mix_luminance.max()) if keyed_lum else mix_luminance) > 0.0:
                out_lum = _sz_luminance(res, luminance_math)
                ratio = torch.where(out_lum.abs() > 1e-6, lum / out_lum,
                                    torch.ones_like(out_lum))
                amount = mix_luminance if keyed_lum else float(mix_luminance)
                res = res * (1.0 + (ratio - 1.0) * amount)

        if res.shape[-1] != src.shape[-1]:  # keep any alpha the input carried
            res = torch.cat([res, src[..., 3:]], dim=-1)

        if test_ranges:
            return (res.to(image.dtype),)

        out = _sz_finish(src, res, channels, mask, mix)
        return (out.to(image.dtype),)

    @staticmethod
    def _range_overlay(s_scale, m_scale, h_scale):
        """Nuke's test overlay: black/grey/white ranges, tinted where they blend."""
        grey = (m_scale * 0.5 + h_scale).expand(-1, -1, -1, 3)
        blend_s = (2.0 * torch.minimum(s_scale, m_scale)).clamp(0.0, 1.0)
        blend_h = (2.0 * torch.minimum(m_scale, h_scale)).clamp(0.0, 1.0)
        green = torch.cat([torch.zeros_like(s_scale), torch.ones_like(s_scale),
                           torch.zeros_like(s_scale)], dim=-1)
        magenta = torch.cat([torch.ones_like(s_scale), torch.zeros_like(s_scale),
                             torch.ones_like(s_scale)], dim=-1)
        return (grey * (1.0 - blend_s - blend_h).clamp(min=0.0)
                + green * blend_s + magenta * blend_h).clamp(0.0, 1.0)


SZColorCorrect.ANIMATABLE = (
    _sz_anim_knobs([f"{g}_{k}" for g in SZColorCorrect.GROUPS for k in SZColorCorrect.KNOBS])
    + SZColorCorrect.RANGES + ("mix_luminance", "mix"))


# SZEdgeDetect  --  Nuke's EdgeDetect: pre-blur, gradient, threshold, erode

# The smoothing kernel each detector runs across its gradient direction. The
# derivative is the same central difference in all three, which is what makes
# "simple" the cheap one - its smoothing pass is a no-op.
_SZ_EDGE_DETECTORS = {
    "simple": (1.0,),
    "sobel": (1.0, 2.0, 1.0),
    "prewitt": (1.0, 1.0, 1.0),
}

# Where the edges are written. This stands in for Nuke's "output" channel knob;
# its "none" is the default here, meaning the edges replace the channels they
# were detected on.
_SZ_EDGE_SAME = "same as channels"
_SZ_EDGE_OUTPUTS = [_SZ_EDGE_SAME, "rgb", "rgba",
                       "red", "green", "blue", "alpha"]


def _sz_edge_magnitude(x, detector, pad_mode):
    """Per-channel gradient magnitude of a [B,C,H,W] tensor.

    Sobel and Prewitt are the separable pair of a central difference along one
    axis and a smoothing kernel along the other; "simple" is the same difference
    with no smoothing. The smoothing is normalised, so all three answer a hard
    black-to-white edge with 1.0 instead of with their raw kernel sums (4, 3 and
    1) - switching detector then changes the shape of the edge rather than its
    level, and the threshold keeps meaning the same thing.
    """
    taps = _SZ_EDGE_DETECTORS.get(detector, _SZ_EDGE_DETECTORS["sobel"])
    smooth = torch.tensor(taps, dtype=x.dtype, device=x.device)
    smooth = smooth / smooth.sum()
    deriv = torch.tensor([-1.0, 0.0, 1.0], dtype=x.dtype, device=x.device)

    gx = _sz_blur_axis(x, deriv, 1, True, pad_mode)
    gy = _sz_blur_axis(x, deriv, 1, False, pad_mode)
    if smooth.numel() > 1:
        gx = _sz_blur_axis(gx, smooth, 1, False, pad_mode)
        gy = _sz_blur_axis(gy, smooth, 1, True, pad_mode)
    return torch.sqrt(gx * gx + gy * gy)


def _sz_erode_pass(x, radius, shrink):
    """Min (shrink) or max filter over a square window of the given radius."""
    if radius <= 0:
        return x
    size, pad = 2 * radius + 1, radius
    # Min-pooling is max-pooling of the negated image. Either way max_pool2d
    # pads with -inf, so a pixel at the border is filtered from the pixels that
    # exist rather than from black.
    if shrink:
        return -F.max_pool2d(-x, kernel_size=size, stride=1, padding=pad)
    return F.max_pool2d(x, kernel_size=size, stride=1, padding=pad)


def _sz_erode(x, size):
    """Nuke's Erode (filter) on its default box shape.

    Keeps Nuke's sign convention: positive sizes let dark areas expand into
    light ones, negative sizes let bright areas expand into dark ones. A
    fractional size blends the two whole-pixel radii either side of it.
    """
    radius = abs(size)
    if radius < 1e-6:
        return x
    low = int(math.floor(radius))
    out = _sz_erode_pass(x, low, size > 0.0)
    frac = radius - low
    if frac > 0.0:
        wide = _sz_erode_pass(x, low + 1, size > 0.0)
        out = out + (wide - out) * frac
    return out


class SZEdgeDetect:
    """Nuke's EdgeDetect: a pre-blur, a gradient magnitude and a post-erode.

    Nuke builds this out of three nodes - Blur, EdgeDetect, Erode - and only
    exposes the sizes, so the pre-blur is a gaussian and the erode uses a box
    shape, those being the two defaults. Nuke's "edgelayer" knob has nothing to
    select here: an IMAGE is the one RGBA layer.

    The magnitude is never negative, so nothing is clamped and HDR input passes
    through with its highlights intact.
    """

    DETECTORS = ["simple", "sobel", "prewitt"]
    CHANNELS = ["rgba", "rgb", "alpha", "red", "green", "blue"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "edge_detector": (cls.DETECTORS, {
                    "default": "sobel",
                    "tooltip": "Gradient operator: simple is a bare central "
                               "difference, prewitt and sobel smooth across it, "
                               "sobel weighting the centre row most.",
                }),
                "channels": (cls.CHANNELS, {
                    "default": "rgba",
                    "tooltip": "Channels the edges are detected on. Each one is "
                               "detected separately, as in Nuke.",
                }),
                "threshold": ("FLOAT", {
                    "default": 0.0, "min": 0.0, "max": 10.0, "step": 0.001,
                    "tooltip": "Edges below this are clamped to black. A hard "
                               "black-to-white edge reads as 1.0.",
                }),
                "output": (_SZ_EDGE_OUTPUTS, {
                    "default": _SZ_EDGE_SAME,
                    "tooltip": "Where the edges are written; everything else "
                               "passes through. Any channel other than the ones "
                               "they were detected on gets the brightest of them, "
                               "since one channel cannot hold several.",
                }),
                "blur_size": ("FLOAT", {
                    "default": 0.0, "min": 0.0, "max": 1000.0, "step": 0.1,
                    "tooltip": "Radius of the gaussian blur applied before "
                               "detection, to keep grain from reading as edges.",
                }),
                "blur_quality": ("INT", {
                    "default": 15, "min": 1, "max": 100,
                    "tooltip": "Tap count of the pre-blur. Lower is faster and "
                               "less smooth.",
                }),
                "erode_size": ("FLOAT", {
                    "default": 0.0, "min": -100.0, "max": 100.0, "step": 0.1,
                    "tooltip": "Filters the edges afterwards. Positive thins "
                               "them, negative thickens them, as in Nuke's Erode.",
                }),
                # on: outside the frame reads as black, so the format edge
                # detects as an edge, the way it does in Nuke.
                # off: edge pixels are replicated, leaving the border clean.
                "crop_to_format": ("BOOLEAN", {
                    "default": True,
                    "tooltip": "Treat the outside of the frame as black, which "
                               "draws an edge around the format. Off replicates "
                               "the border pixels instead.",
                }),
                "mix": ("FLOAT", {
                    "default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01,
                    "tooltip": "Dissolve between the original image at 0 and the "
                               "detected edges at 1.",
                }),
            },
            "optional": {
                "mask": ("MASK",),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "detect"
    CATEGORY = "Spaces/Tools/Image"

    def detect(self, image, edge_detector, channels, threshold, output,
               blur_size, blur_quality, erode_size, crop_to_format, mix,
               mask=None):
        src = image.to(torch.float32)
        num_channels = src.shape[-1]

        flags = _SZ_CHANNEL_SETS.get(channels, _SZ_CHANNEL_SETS["rgba"])
        idx = [i for i in range(num_channels) if flags[i]]
        if not idx or mix <= 0.0:
            return (image,)

        x = src[..., idx].permute(0, 3, 1, 2).contiguous()
        pad_mode = "constant" if crop_to_format else "replicate"

        kernel, dilation = _sz_blur_kernel("gaussian", float(blur_size),
                                              blur_quality, x.device)
        if kernel is not None:
            x = _sz_blur_axis(x, kernel, dilation, True, pad_mode)
            x = _sz_blur_axis(x, kernel, dilation, False, pad_mode)

        edges = _sz_edge_magnitude(x, edge_detector, pad_mode)
        if threshold > 0.0:
            edges = torch.where(edges < float(threshold),
                                torch.zeros_like(edges), edges)
        edges = _sz_erode(edges, float(erode_size))
        edges = edges.permute(0, 2, 3, 1)

        if output == _SZ_EDGE_SAME:
            destination = channels
            result = src.clone()
            result[..., idx] = edges
        else:
            # A named channel holds one value, so several channels' worth of
            # edges collapse to the strongest of them.
            destination = output
            result = edges.max(dim=-1, keepdim=True).values.expand(src.shape)

        out = _sz_finish(src, result, destination, mask, mix)
        return (out.to(image.dtype),)


# Define Mappings Here (non-viewer nodes only)
NODE_CLASS_MAPPINGS = {
    "SZVaceKeyframeReplacer": SZVaceKeyframeReplacer,
    "SZSetPath": SZSetPath,
    "SZGetPath": SZGetPath,
    "get_path_ayon": get_path_ayon,
    "SZMerge": SZMerge,
    "SZConstant": SZConstant,
    "SZShuffle": SZShuffle,
    "SZChannelMerge": SZChannelMerge,
    "SZReformat": SZReformat,
    "SZTransform": SZTransform,
    "SZBlur": SZBlur,
    "SZEdgeDetect": SZEdgeDetect,
    "SZCrop": SZCrop,
    "SZPremult": SZPremult,
    "SZUnpremult": SZUnpremult,
    "SZRetime": SZRetime,
    "SZConvertFPS": SZConvertFPS,
    "SZFloatToInt": SZFloatToInt,
    "SZIntToFloat": SZIntToFloat,
    "SZMath": SZMath,
    "SZMathExpression": SZMathExpression,
    "SZImageLoad": SZImageLoad,
    "SZImageSave": SZImageSave,
    "SZColorTransform": SZColorTransform,
    "SZGrade": SZGrade,
    "SZColorCorrect": SZColorCorrect,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "SZVaceKeyframeReplacer": "Spaces WAN VACE keyframe generator",
    "SZSetPath": "Spaces Set Path",
    "SZGetPath": "Spaces Get Path",
    "get_path_ayon": "Spaces Get Path (AYON)",
    "SZMerge": "Spaces Nuke Merge",
    "SZConstant": "Spaces Nuke Constant",
    "SZShuffle": "Spaces Nuke Shuffle",
    "SZChannelMerge": "Spaces Nuke ChannelMerge",
    "SZReformat": "Spaces Nuke Reformat",
    "SZTransform": "Spaces Nuke Transform",
    "SZBlur": "Spaces Nuke Blur",
    "SZEdgeDetect": "Spaces Nuke EdgeDetect",
    "SZCrop": "Spaces Nuke Crop",
    "SZPremult": "Spaces Nuke Premult",
    "SZUnpremult": "Spaces Nuke Unpremult",
    "SZRetime": "Spaces Nuke Retime",
    "SZConvertFPS": "Spaces Convert FPS",
    "SZFloatToInt": "Spaces Float to Int",
    "SZIntToFloat": "Spaces Int to Float",
    "SZMath": "Spaces Math",
    "SZMathExpression": "Spaces Math Expression",
    "SZImageLoad": "Spaces Image Load (OIIO)",
    "SZImageSave": "Spaces Image Save (OIIO)",
    "SZColorTransform": "Spaces Color Transform (OCIO)",
    "SZGrade": "Spaces Nuke Grade",
    "SZColorCorrect": "Spaces Nuke ColorCorrect",
}

# include viewer mappings imported above
try:
    NODE_CLASS_MAPPINGS.update(VIEWER_NODE_CLASS_MAPPINGS)
    NODE_DISPLAY_NAME_MAPPINGS.update(VIEWER_NODE_DISPLAY_NAME_MAPPINGS)
except NameError:
    pass


