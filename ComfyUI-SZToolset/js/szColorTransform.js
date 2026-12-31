// Spaces Color Transform (OCIO) node UI:
//   * The colorspace and display/view lists belong to the selected OCIO config,
//     but INPUT_TYPES can only bake in the lists of the config a fresh node
//     starts on. So whenever "ocio_config" changes, the lists are refetched
//     from /sztoolset/ocio/config and the combos repopulated.
//   * "output_colorspace" is unused while a display/view is selected, so it is
//     hidden then.
//   * Workflows saved before the config widget existed stored three values
//     ([input, output, clamp]); those are remapped on load, since widget values
//     are restored by position.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_NAME = "SZColorTransform";
const NO_VIEW = "(none)";
const BUNDLED = "bundled";
// [input_colorspace, output_colorspace, clamp] -- the pre-config-widget layout.
const LEGACY_VALUES = 3;

// A hidden widget has to leave the canvas layout (hidden) and the properties
// panel (options.hidden), which the frontend reads separately.
function setHidden(widget, hidden) {
    widget.hidden = hidden;
    if (widget.options) widget.options.hidden = hidden;
}

app.registerExtension({
    name: "sztoolset.ColorTransform",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE_NAME) return;

        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (info) {
            const r = onConfigure?.apply(this, arguments);
            this._szMigrateOcio?.(info);
            // The restored config is rarely the one whose lists are baked into
            // the node definition, so refill them -- but keep the restored
            // values even if they are missing from the config, so a mismatch
            // surfaces as a validation error rather than a silent change.
            this._szRefreshOcio?.(false);
            return r;
        };

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated?.apply(this, arguments);
            const node = this;

            const byName = new Map((node.widgets ?? []).map((w) => [w.name, w]));
            const configWidget = byName.get("ocio_config");
            const inputWidget = byName.get("input_colorspace");
            const outputWidget = byName.get("output_colorspace");
            const viewWidget = byName.get("output_view");
            if (!configWidget || !inputWidget || !outputWidget || !viewWidget) return r;

            const syncLayout = () => {
                setHidden(outputWidget, viewWidget.value !== NO_VIEW);
                node.setSize([node.size[0], node.computeSize()[1]]);
                node.setDirtyCanvas(true, true);
            };

            const setValues = (widget, values, fallback, reset) => {
                widget.options = { ...(widget.options ?? {}), values };
                if (reset && !values.includes(widget.value)) widget.value = fallback;
            };

            // Pull the selected config's lists. `reset` decides what happens to
            // a value the config doesn't have: dropped for the config's default
            // (the user switched configs) or kept (a workflow just loaded).
            let pending = 0;
            const refresh = async (reset = true) => {
                const name = configWidget.value;
                const token = ++pending;
                let info;
                try {
                    const res = await api.fetchApi(
                        "/sztoolset/ocio/config?name=" + encodeURIComponent(name));
                    if (!res.ok) throw new Error(await res.text());
                    info = await res.json();
                } catch (e) {
                    console.error(`[sztoolset.ColorTransform] config '${name}':`, e);
                    return;
                }
                // A newer switch already went out; its lists are the ones to keep.
                if (token !== pending) return;

                setValues(inputWidget, info.colorspaces,
                          info.defaults.input_colorspace, reset);
                setValues(outputWidget, info.colorspaces,
                          info.defaults.output_colorspace, reset);
                setValues(viewWidget, info.views, info.defaults.output_view, reset);
                syncLayout();
            };

            const hook = (widget, fn) => {
                const orig = widget.callback;
                widget.callback = function () {
                    const res = orig?.apply(this, arguments);
                    fn.apply(this, arguments);
                    return res;
                };
            };
            hook(configWidget, () => refresh(true));
            hook(viewWidget, syncLayout);

            // Widget values are restored by position, so a workflow saved before
            // ocio_config and output_view existed lands them on the wrong
            // widgets. Put them back where they belong.
            node._szMigrateOcio = (info) => {
                const saved = info?.widgets_values;
                if (!saved) return;
                // Old workflows can carry the object form; the frontend reads
                // that as its values in order, so match it.
                const values = Array.isArray(saved) ? saved : Object.values(saved);
                if (values.length !== LEGACY_VALUES) return;
                if (typeof values[2] !== "boolean") return;
                configWidget.value = BUNDLED;
                inputWidget.value = values[0];
                outputWidget.value = values[1];
                viewWidget.value = NO_VIEW;
                if (byName.has("clamp")) byName.get("clamp").value = values[2];
            };
            node._szRefreshOcio = refresh;

            syncLayout();

            return r;
        };
    },
});
