// SZ Canvas: multi-connect a selection into an autogrow input (Houdini-style).
//
//   Select several nodes, then drag from ONE selected node's output onto a
//   target node's input. If (and only if) that input is a V3 "autogrow" input
//   whose element type matches, EVERY selected node with a compatible output is
//   wired into the target -- each connection grows the next empty slot, exactly
//   like fanning multiple sources into a Houdini merge.
//
// Why autogrow-only: a normal ComfyUI input accepts a single link, so
// "connect all selected" has no meaning there. An autogrow input can grow one
// slot per source, so the fan-out is well-defined. (Requested behaviour.)
//
// Implementation notes (verified against the @comfyorg/litegraph build):
//   * User drag-drops that create a link fire
//       app.canvas.linkConnector.events -> 'link-created'  (detail = the LLink).
//     Raw node.connect() does NOT go through the connector, so the extra
//     connections we make below never re-enter this handler.
//   * An autogrow node carries node.comfyDynamic.autogrow[group] =
//       { inputSpecs, min, max, names?, prefix? }.
//     Its concrete slots are named "<group>.<name>" and connecting the trailing
//     empty slot synchronously grows a new one, so we just re-find the empty
//     slot after each connect.
import { app } from "../../scripts/app.js";

const SETTING_ID = "sztoolset.CanvasTools.multiConnect";
// Read live each time so the ComfyUI settings toggle takes effect without a reload.
function isEnabled() {
    const v = app.ui?.settings?.getSettingValue?.(SETTING_ID);
    return v === undefined ? true : v;
}

// The group name for an input slot ("images.image_1" -> "images"), or null.
function groupNameOf(slot) {
    if (!slot?.name) return null;
    const dot = slot.name.lastIndexOf(".");
    return dot === -1 ? null : slot.name.slice(0, dot);
}

// If `input` on `node` belongs to an autogrow group, return { group, elementType }.
function autogrowGroupForInput(node, input) {
    const groups = node?.comfyDynamic?.autogrow;
    if (!groups) return null;
    const group = groupNameOf(input);
    if (!group || !groups[group]) return null;
    // The concrete slot already carries the element type (e.g. "IMAGE").
    return { group, elementType: input.type };
}

// First empty slot of an autogrow group, or null when the group is full.
function firstEmptyGroupSlot(node, group) {
    const prefix = group + ".";
    for (const inp of node.inputs ?? []) {
        if (inp.name?.startsWith(prefix) && (inp.link === null || inp.link === undefined)) return inp;
    }
    return null;
}

// First output slot on `node` that can feed `elementType`, or -1.
function matchingOutputSlot(node, elementType) {
    const LG = window.LiteGraph;
    const outs = node.outputs ?? [];
    for (let i = 0; i < outs.length; i++) {
        const t = outs[i]?.type;
        if (t == null) continue;
        if (LG?.isValidConnection ? LG.isValidConnection(t, elementType) : t === elementType) return i;
    }
    return -1;
}

app.registerExtension({
    name: "sztoolset.CanvasMultiConnect",
    setup() {
        const connector = app.canvas?.linkConnector;
        if (!connector?.events) {
            console.warn("[sztoolset.CanvasMultiConnect] linkConnector not available; multi-connect disabled.");
            return;
        }

        let busy = false;

        connector.events.addEventListener("link-created", (e) => {
            if (busy || app.configuringGraph || !isEnabled()) return;
            const link = e.detail;
            if (!link) return;

            const graph = app.graph;
            const origin = graph?.getNodeById?.(link.origin_id);
            const target = graph?.getNodeById?.(link.target_id);
            if (!origin || !target) return;

            // The user must have dragged from a node that is part of a multi-selection.
            const selected = app.canvas?.selected_nodes;
            if (!selected || !selected[origin.id]) return;
            const others = Object.values(selected).filter((n) => n && n !== origin && n.outputs?.length);
            if (others.length === 0) return;

            // The drop target input must be an autogrow group of a matching type.
            const targetInput = target.inputs?.[link.target_slot];
            const ag = autogrowGroupForInput(target, targetInput);
            if (!ag) return;

            // Fan the remaining selected nodes out into the group, in a stable
            // top-to-bottom / left-to-right order, each into the next empty slot.
            busy = true;
            try {
                const ordered = others.sort((a, b) => a.pos[1] - b.pos[1] || a.pos[0] - b.pos[0]);
                for (const node of ordered) {
                    const outSlot = matchingOutputSlot(node, ag.elementType);
                    if (outSlot === -1) continue;
                    const empty = firstEmptyGroupSlot(target, ag.group);
                    if (!empty) break; // group is at max
                    const idx = target.inputs.indexOf(empty);
                    node.connect(outSlot, target, idx);
                }
            } finally {
                busy = false;
            }
            app.canvas.setDirty(true, true);
        });
    },
});
