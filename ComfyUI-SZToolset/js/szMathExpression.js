// Spaces Math Expression node UI:
//  - starts with two operand widgets (a, b) plus the expression field
//  - "Add input" / "Remove input" buttons add/remove extra operand sockets
//    (c, d, ...) that the formula can reference by name
//  - shows the evaluated result as a read-only preview inside the node
import { app } from "../../scripts/app.js";

// Extra operand input names: c, d, e, ...  (must match nodes.py _extra_names()).
const MAX_INPUTS = 16;
const EXTRA_NAMES = [];
for (let i = 2; i < MAX_INPUTS; i++) {
    EXTRA_NAMES.push(String.fromCharCode("a".charCodeAt(0) + i));
}

function addExtraInput(node) {
    for (const name of EXTRA_NAMES) {
        const exists = node.inputs?.some((inp) => inp.name === name);
        if (!exists) {
            node.addInput(name, "FLOAT");
            break;
        }
    }
    node.setSize(node.computeSize());
    node.setDirtyCanvas?.(true, true);
}

function removeExtraInput(node) {
    for (let i = EXTRA_NAMES.length - 1; i >= 0; i--) {
        const idx = node.inputs?.findIndex((inp) => inp.name === EXTRA_NAMES[i]);
        if (idx !== undefined && idx >= 0) {
            node.removeInput(idx);
            break;
        }
    }
    node.setSize(node.computeSize());
    node.setDirtyCanvas?.(true, true);
}

function addPreviewWidget(node) {
    const widget = {
        name: "result",
        type: "SZ_MATHEXPR_PREVIEW",
        value: "",
        // read-only: no mouse / keyboard handlers are defined
        draw(ctx, node, width, posY, height) {
            const margin = 15;
            const visibleWidth = width - margin * 2;
            ctx.save();
            ctx.fillStyle = LiteGraph.WIDGET_BGCOLOR || "#222";
            ctx.beginPath();
            if (ctx.roundRect) {
                ctx.roundRect(margin, posY, visibleWidth, height, 4);
            } else {
                ctx.rect(margin, posY, visibleWidth, height);
            }
            ctx.fill();

            ctx.font = "12px Arial";
            ctx.textBaseline = "middle";
            const midY = posY + height * 0.5;

            ctx.fillStyle = LiteGraph.WIDGET_SECONDARY_TEXT_COLOR || "#999";
            ctx.textAlign = "left";
            ctx.fillText("=", margin + 8, midY);

            ctx.fillStyle = LiteGraph.WIDGET_TEXT_COLOR || "#ddd";
            ctx.textAlign = "right";
            const val = this.value == null ? "" : String(this.value);
            ctx.fillText(val, margin + visibleWidth - 8, midY);
            ctx.restore();
        },
        computeSize(width) {
            return [width, 26];
        },
    };
    node.addCustomWidget(widget);
    return widget;
}

app.registerExtension({
    name: "sztoolset.MathExpression",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "SZMathExpression") return;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated?.apply(this, arguments);

            // ComfyUI auto-creates a socket for every optional input. Strip them
            // so the node starts with just the two operand widgets. Loaded nodes
            // get their saved sockets restored by configure() afterwards.
            if (this.inputs) {
                for (let i = this.inputs.length - 1; i >= 0; i--) {
                    if (EXTRA_NAMES.includes(this.inputs[i].name)) {
                        this.removeInput(i);
                    }
                }
            }

            this.previewWidget = addPreviewWidget(this);
            this.addWidget("button", "Add input", null, () => addExtraInput(this));
            this.addWidget("button", "Remove input", null, () => removeExtraInput(this));

            this.setSize(this.computeSize());
            return r;
        };

        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            onExecuted?.apply(this, arguments);
            let text = "";
            if (message && message.text) {
                text = Array.isArray(message.text) ? message.text.join("") : message.text;
            }
            if (this.previewWidget) {
                this.previewWidget.value = text;
            }
            this.setDirtyCanvas?.(true, false);
        };
    },
});
