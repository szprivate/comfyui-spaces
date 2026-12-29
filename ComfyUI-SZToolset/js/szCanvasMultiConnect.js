// Drag one selected output to start a batch. Keep that link, then route one
// output per remaining source to free inputs. Autogrow can insert slots
// synchronously, so plan again whenever a connection changes the input list.
import { app } from "../../scripts/app.js";

const SETTING_ID = "sztoolset.CanvasTools.multiConnect";
// Read live each time so the ComfyUI settings toggle takes effect without a reload.
function isEnabled() {
    const v = app.ui?.settings?.getSettingValue?.(SETTING_ID);
    return v === undefined ? true : v;
}

function autogrowGroup(node, input) {
    const name = input.name ?? "";
    const dot = name.lastIndexOf(".");
    const group = dot > 0 && name.slice(0, dot);
    return group && node.comfyDynamic?.autogrow?.[group] ? group : null;
}

// Keep the dragged group and type preferred among equally good matches.
// A wildcard or union must not take precedence over a dedicated socket.
function planLinks(sources, target, dropped) {
    const group = autogrowGroup(target, dropped);
    const slots = target.inputs.filter(input => input && input !== dropped && input.link == null);
    const priority = input => group && autogrowGroup(target, input) === group ? 0
        : input.type === dropped.type ? 1 : 2;
    slots.sort((a, b) => priority(a) - priority(b));
    if (!slots.length) return new Map();
    const choices = new Map();
    for (const source of sources) {
        const exact = [], compatible = [];
        for (const input of slots) {
            if (input.type == null) continue;
            const output = source.outputs.findIndex(out => out?.type === input.type);
            if (output >= 0) {
                exact.push({ input, output });
            } else {
                const index = source.outputs.findIndex(out => out?.type != null &&
                    window.LiteGraph?.isValidConnection?.(out.type, input.type));
                if (index >= 0) compatible.push({ input, output: index });
            }
        }
        choices.set(source, { exact, all: exact.concat(compatible) });
    }

    // Try free sockets first to preserve canvas order. If a single-type source
    // is blocked, move an earlier flexible source to an alternative socket.
    const owners = new Map();
    const links = new Map();
    function assign(source, seen, phase) {
        const options = choices.get(source)[phase];
        let match = options.find(({ input }) => !owners.has(input));
        if (!match) {
            match = options.find(({ input }) => {
                if (seen.has(input)) return false;
                seen.add(input);
                return assign(owners.get(input), seen, phase);
            });
        }
        if (!match) return false;
        owners.set(match.input, source);
        links.set(source, match);
        return true;
    }
    for (const phase of ["exact", "all"]) {
        for (const source of sources) {
            if (owners.size === slots.length) break;
            if (!links.has(source)) assign(source, new Set(), phase);
        }
    }
    return links;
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
            const dropped = target.inputs?.[link.target_slot];
            if (!dropped) return;
            const remaining = Object.values(selected)
                .filter(n => n && n !== origin && n !== target && n.outputs?.length)
                .sort((a, b) => a.pos[1] - b.pos[1] || a.pos[0] - b.pos[0]);

            if (!remaining.length) return;
            busy = true;
            try {
                // Raw connect normally bypasses link-created. Guard against
                // extensions that also emit the event for programmatic links.
                while (remaining.length) {
                    const links = planLinks(remaining, target, dropped);
                    if (!links.size) break;
                    for (const [node, { input, output }] of links) {
                        remaining.splice(remaining.indexOf(node), 1);
                        const index = target.inputs.indexOf(input);
                        if (index < 0 || input.link != null) break;
                        const count = target.inputs.length;
                        node.connect(output, target, index);
                        if (target.inputs.length !== count) break;
                    }
                }
            } finally {
                busy = false;
            }
            app.canvas.setDirty(true, true);
        });
    },
});
