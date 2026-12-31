// Spaces Nuke Merge node UI:
//  - relabels the "source"/"destination" input slots to "A"/"B" (Nuke convention).
// The underlying input names are unchanged, so existing workflow connections are
// preserved; this only changes the displayed slot label. Labels are matched by
// name, so it works regardless of the slot order a saved node loaded in.
import { app } from "../../scripts/app.js";

const LABELS = { source: "A", destination: "B" };

function applyMergeLabels(node) {
    for (const inp of node.inputs ?? []) {
        const label = LABELS[inp.name];
        if (label) inp.label = label;
    }
}

app.registerExtension({
    name: "sztoolset.MergeLabels",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "SZMerge") return;

        // New nodes: label right after creation.
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated?.apply(this, arguments);
            applyMergeLabels(this);
            return r;
        };

        // Loaded nodes: configure() rebuilds inputs from saved data (without our
        // labels), so re-apply after it runs. Matching by name means this is safe
        // even when an old node reloads in its original slot order.
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const r = onConfigure?.apply(this, arguments);
            applyMergeLabels(this);
            return r;
        };
    },
});
