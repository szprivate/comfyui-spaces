// Spaces Nuke Grade / ColorCorrect node UI:
//   * Colour knobs work like Nuke's -- one ganged value per knob with its
//     r/g/b components hiding behind it. The components are only shown while
//     "per_channel" is on, and dragging the ganged value keeps them in sync,
//     the same way the main slider of an expanded Nuke colour knob moves every
//     channel at once.
//   * ColorCorrect carries four groups of those knobs, so its widgets are cut
//     into folding sections. Every "show_<name>" widget is a section header and
//     owns the widgets after it, up to the next header -- so the sections come
//     from the node definition's own order and nothing here needs updating when
//     a knob is added.
import { app } from "../../scripts/app.js";

const NODE_NAMES = ["SZGrade", "SZColorCorrect"];
const SECTION_PREFIX = "show_";

// A folded widget has to leave the canvas layout (hidden) and the properties
// panel (options.hidden), which the frontend reads separately.
function setHidden(widget, hidden) {
    widget.hidden = hidden;
    if (widget.options) widget.options.hidden = hidden;
}

app.registerExtension({
    name: "sztoolset.ColorNodes",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (!NODE_NAMES.includes(nodeData.name)) return;

        // A saved workflow restores the toggles after creation, so re-apply the
        // visibility once the widget values are back.
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const r = onConfigure?.apply(this, arguments);
            this._szSyncWidgets?.(false);
            return r;
        };

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated?.apply(this, arguments);
            const node = this;

            const widgets = node.widgets ?? [];
            const byName = new Map(widgets.map((w) => [w.name, w]));
            const toggle = byName.get("per_channel");
            if (!toggle) return r;

            // Widgets named "<knob>_r|g|b" whose "<knob>" is itself a widget are
            // the components of a colour knob.
            const knobs = [];
            const componentOf = new Map();
            for (const w of widgets) {
                const match = /^(.*)_([rgb])$/.exec(w.name);
                if (!match || !byName.has(match[1])) continue;
                const master = byName.get(match[1]);
                let knob = knobs.find((k) => k.master === master);
                if (!knob) {
                    knob = { master, components: [] };
                    knobs.push(knob);
                }
                knob.components.push(w);
                componentOf.set(w, knob);
            }

            // Sections: a header plus every widget up to the next header. Widgets
            // ahead of the first header (channels, per_channel) are never folded.
            const sections = [];
            for (const w of widgets) {
                if (w.name.startsWith(SECTION_PREFIX)) {
                    sections.push({
                        header: w,
                        title: w.name.slice(SECTION_PREFIX.length).replace(/_/g, " "),
                        members: [],
                    });
                } else if (sections.length) {
                    sections[sections.length - 1].members.push(w);
                }
            }

            const syncWidgets = (resize = true) => {
                const unfolded = !!toggle.value;
                // Grade has no sections, so the fold state is all that applies;
                // on ColorCorrect the section pass below takes it from here.
                for (const knob of knobs) {
                    for (const w of knob.components) setHidden(w, !unfolded);
                }
                for (const section of sections) {
                    const open = !!section.header.value;
                    // Folding away a live test overlay would leave the node
                    // showing the range colours with nothing to explain it.
                    const test = section.members.find((w) => w.name === "test_ranges");
                    section.header.label = !open && test?.value
                        ? `${section.title} (test on)`
                        : section.title;
                    for (const w of section.members) {
                        setHidden(w, !open || (componentOf.has(w) && !unfolded));
                    }
                }
                if (resize) node.setSize([node.size[0], node.computeSize()[1]]);
                node.setDirtyCanvas(true, true);
            };

            const gang = (knob) => {
                for (const w of knob.components) {
                    w.value = knob.master.value;
                    w.callback?.(w.value, app.canvas, node);
                }
            };

            const hook = (widget, fn) => {
                const orig = widget.callback;
                widget.callback = function () {
                    const res = orig?.apply(this, arguments);
                    fn.apply(this, arguments);
                    return res;
                };
            };

            // Unfolding a knob starts its channels at the ganged value, and
            // moving the ganged value afterwards drags them along.
            hook(toggle, () => {
                if (toggle.value) for (const knob of knobs) gang(knob);
                syncWidgets();
            });
            for (const knob of knobs) {
                hook(knob.master, () => {
                    if (toggle.value) gang(knob);
                });
            }
            for (const section of sections) {
                hook(section.header, () => syncWidgets());
                const test = section.members.find((w) => w.name === "test_ranges");
                if (test) hook(test, () => syncWidgets(false));
            }

            node._szSyncWidgets = syncWidgets;
            syncWidgets();

            return r;
        };
    },
});
