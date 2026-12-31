"""Keyframed parameters for the SZToolset image nodes.

A node that can be animated takes one extra, hidden input: ``animation``, a JSON
string holding the keys set in the ComfyUI Image Viewer's Parameters panel. The
widgets keep their own value as the un-animated one; a parameter with keys
ignores its widget and follows its curve instead. Being a real input is what
makes this correct rather than merely possible: ComfyUI decides whether a node
must run again by comparing its inputs, so a changed curve re-runs the node,
and the keys ride along in the saved workflow, in the PNG and in API prompts.

The format (see SZViewer_paramAnimData.js in ComfyUI-ImageViewer, which
must interpolate exactly as this does or the viewer would show one value and
the node render another)::

    {"v": 1, "tracks": {"mix": [{"f": 0, "v": 0.5, "ease": "smooth"},
                                {"f": 24, "v": 1.0, "ease": "linear",
                                 "ti": 0.0, "to": 0.02}]}}

``f`` is the frame -- the image's index in the batch, which is the frame the
viewer's timeline shows for a clip -- ``v`` the value, ``ease`` how the curve
leaves the key: "smooth" (flat at both ends), "linear", or "hold" (stepped).
``ti`` / ``to`` are optional hand-set slopes, in value per frame, coming in
and going out. Before the first key and after the last the value holds.
Anything that isn't a number (a dropdown, a toggle) always holds.
"""

import json

import torch

ANIM_INPUT = "animation"


def anim_input(names):
    """The optional input a node declares to be animatable, listing which of
    its parameters may carry keys (the viewer offers keys on those only)."""
    return {ANIM_INPUT: ("STRING", {
        "default": "",
        "sz_animatable": list(names),
        "tooltip": "Keyframes for this node's parameters, set in the ComfyUI "
                   "Image Viewer's Parameters panel. Hidden; edit them there.",
    })}


def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _auto_slope(ease, p0, p1, span):
    if ease == "linear" and span > 0:
        return (p1 - p0) / span
    return 0.0


def _hermite(p0, p1, m0, m1, t, span):
    t2 = t * t
    t3 = t2 * t
    return ((2 * t3 - 3 * t2 + 1) * p0
            + (t3 - 2 * t2 + t) * span * m0
            + (-2 * t3 + 3 * t2) * p1
            + (t3 - t2) * span * m1)


def value_at(keys, frame, static):
    """The value a track has at ``frame`` (keys sorted by frame)."""
    if not keys:
        return static
    if frame <= keys[0]["f"]:
        return keys[0]["v"]
    last = keys[-1]
    if frame >= last["f"]:
        return last["v"]
    i = 0
    while i < len(keys) - 1 and keys[i + 1]["f"] <= frame:
        i += 1
    a, b = keys[i], keys[i + 1]
    span = b["f"] - a["f"]
    ease = a.get("ease", "smooth")
    p0, p1 = a["v"], b["v"]
    if ease == "hold" or span <= 0 or not (_is_number(p0) and _is_number(p1)):
        return p0
    t = (frame - a["f"]) / span
    m0 = a["to"] if _is_number(a.get("to")) else _auto_slope(ease, p0, p1, span)
    m1 = b["ti"] if _is_number(b.get("ti")) else _auto_slope(ease, p0, p1, span)
    return _hermite(float(p0), float(p1), float(m0), float(m1), t, span)


class Animation:
    """The keys of one node, read from its ``animation`` input."""

    def __init__(self, raw):
        self.tracks = {}
        if not raw:
            return
        try:
            data = json.loads(raw) if isinstance(raw, str) else raw
        except (TypeError, ValueError):
            print("\033[93m[Spaces] animation: unreadable keys, ignored\033[0m")
            return
        tracks = (data or {}).get("tracks") or {}
        for name, keys in tracks.items():
            good = [k for k in (keys or []) if isinstance(k, dict) and "f" in k and "v" in k]
            if good:
                self.tracks[name] = sorted(good, key=lambda k: k["f"])

    def __bool__(self):
        return bool(self.tracks)

    def animated(self, name):
        return name in self.tracks

    def any_animated(self, names):
        return any(n in self.tracks for n in names)

    def at(self, name, frame, static):
        return value_at(self.tracks.get(name), frame, static)

    def values(self, name, static, count, cast=None):
        """The parameter's value on frames 0..count-1, as a list."""
        keys = self.tracks.get(name)
        if not keys:
            out = [static] * count
        else:
            out = [value_at(keys, f, static) for f in range(count)]
        if cast is int:
            return [int(round(v)) for v in out]
        if cast is float:
            return [float(v) for v in out]
        return out

    def frames(self, name, static, count, device=None, dtype=torch.float32):
        """The parameter per frame as a [count, 1, 1, 1] tensor, ready to scale
        a [B, H, W, C] image frame by frame. Un-animated, it is [1, 1, 1, 1]."""
        if name not in self.tracks:
            return torch.full((1, 1, 1, 1), float(static), dtype=dtype, device=device)
        vals = self.values(name, static, count, cast=float)
        return torch.tensor(vals, dtype=dtype, device=device).view(-1, 1, 1, 1)
