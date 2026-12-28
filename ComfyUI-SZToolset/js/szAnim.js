// SZToolset animatable nodes: the canvas side.
//
// A node that can be animated declares an optional STRING input "animation"
// (sz_anim.py) whose spec lists its keyable parameters under
// "sz_animatable". It holds the keys as JSON, written by the ComfyUI Image Viewer's
// Parameters panel. Here it is only kept out of sight, and every widget that
// has keys gets a marker in front of its name, so the canvas says which values
// are no longer the ones shown in the widget.
import { app } from "../../scripts/app.js";

const ANIM = "animation";
const MARK = "◆ ";          // ◆

function animatedNames(raw) {
    try {
        const tracks = (JSON.parse(raw || "{}") || {}).tracks || {};
        return new Set(Object.keys(tracks).filter((k) => Array.isArray(tracks[k]) && tracks[k].length));
    } catch (e) {
        return new Set();
    }
}

function markAnimated(node, raw) {
    const names = animatedNames(raw);
    for (const w of node.widgets || []) {
        if (w.name === ANIM) continue;
        if (w._szAnimLabel === undefined) w._szAnimLabel = w.label;
        const on = names.has(w.name);
        const base = w._szAnimLabel || w.name;
        w.label = on ? MARK + base : w._szAnimLabel;
        w._szAnimated = on;
    }
    node.setDirtyCanvas?.(true, false);
}

// Out of sight, still serialized: the value reaches the backend as an input.
function hide(widget) {
    if (widget._szAnimHidden) return;
    widget._szAnimHidden = true;
    widget.computeSize = () => [0, -4];     // -4 cancels litegraph's per-widget gap
    widget.type = "sz-hidden";
    widget.hidden = true;
    if (widget.element) widget.element.style.display = "none";
}

// Re-mark whenever the keys change, whoever writes them (the viewer, an undo,
// a workflow load): the value is watched rather than every writer told.
function watch(node, widget) {
    if (widget._szAnimWatched) return;
    widget._szAnimWatched = true;
    let proto = widget, desc = null;
    while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, "value"))) proto = Object.getPrototypeOf(proto);
    let stored = widget.value;
    const get = desc && desc.get ? () => desc.get.call(widget) : () => stored;
    const set = desc && desc.set ? (v) => desc.set.call(widget, v) : (v) => { stored = v; };
    Object.defineProperty(widget, "value", {
        configurable: true,
        enumerable: true,
        get,
        set(v) {
            set(v);
            markAnimated(node, v);
        },
    });
}

function setUp(node) {
    const w = (node.widgets || []).find((x) => x.name === ANIM);
    if (!w) return;
    hide(w);
    watch(node, w);
    markAnimated(node, w.value);
    const sz = node.computeSize?.();
    if (sz) node.setSize([Math.max(node.size[0], sz[0]), sz[1]]);
}

app.registerExtension({
    name: "sztoolset.AnimatableNodes",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        const spec = nodeData?.input?.optional?.[ANIM];
        if (!spec || !spec[1] || !Array.isArray(spec[1].sz_animatable)) return;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated?.apply(this, arguments);
            setUp(this);
            return r;
        };
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const r = onConfigure?.apply(this, arguments);
            setUp(this);
            return r;
        };
    },
});
