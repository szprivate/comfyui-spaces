import { viewerContext } from "./imageViewer_stateContext.js";
import { shotOf } from "./imageViewer_sendGroups.js";

export function installContextEditor(panel, app) {
    const button = panel.container.querySelector("#context-button");
    const form = panel.container.querySelector("#context-editor");
    const { base, sequence, shot } = form.elements;
    const source = form.querySelector("strong");
    let editing, origin;
    const close = () => {
        form.hidden = true;
        button.setAttribute("aria-expanded", "false");
    };
    panel.refreshContext = () => {
        const ctx = viewerContext(app.graph);
        const label = ctx ? [ctx.parts.base, ctx.label].filter(Boolean).join(" / ") : "Set context";
        const pending = panel._stateCtxBusy || ctx?.key !== panel._stateContext?.key;
        const held = pending && panel._stateCtxHeld === (ctx?.key || "");
        const status = held ? "Save or close unsaved tabs to switch History"
            : pending ? "Switching History" : panel._stateFileError;
        button.textContent = (held || panel._stateFileError ? "⚠ " : pending ? "… " : "") + label + " ▾";
        button.title = [(ctx ? ctx.source + " · " : "") + label, status,
            "History · " + (panel._stateContext?.label || "Shared"),
            panel._restoredFrom === "local" ? "Restored from browser storage" : "",
            panel._stateFileName].filter(Boolean).join("\n");
        if (!form.hidden && (editing !== app.graph || origin !== ctx?.key)) close();
    };
    panel.refreshContext();
    button.onpointerdown = button.onmousedown = e => e.stopPropagation();
    button.onclick = () => {
        if (!form.hidden) return close();
        editing = app.graph;
        if (!editing) return;
        const ctx = viewerContext(editing);
        origin = ctx?.key;
        const ayon = !!ctx?.parts.folder;
        const values = shotOf(ctx) || {};
        source.textContent = ayon ? "Shot from AYON" : "Shot context";
        base.value = editing.extra?.imageViewerContext?.base || "";
        sequence.value = values.sequence || "";
        shot.value = values.shot || "";
        sequence.readOnly = shot.readOnly = ayon;
        form.hidden = false;
        button.setAttribute("aria-expanded", "true");
        (ayon ? base : sequence).focus();
    };
    panel.container.addEventListener("pointerdown", e => {
        if (!form.contains(e.target) && e.target !== button) close();
    }, true);
    form.onkeydown = e => {
        e.stopPropagation();
        if (e.key === "Escape") { close(); button.focus(); }
    };
    form.querySelector("button[type=button]").onclick = close;
    form.oninput = () => { for (const field of [base, sequence, shot]) field.setCustomValidity(""); };
    form.onsubmit = e => {
        e.preventDefault();
        panel.refreshContext();
        if (form.hidden) return;
        const settings = { ...editing.extra?.imageViewerContext };
        for (const field of [base, sequence, shot]) {
            if (field.readOnly) continue;
            const value = field.value.trim().replaceAll("\\", "/");
            if (value && ((field !== base && value.includes("/")) ||
                value.split("/").some(part => !part.trim() || /[:<>"|?*]|[. ]$/.test(part)))) {
                field.setCustomValidity(field === base ? "Use a relative folder such as show/render" : "Use a single folder name");
                return field.reportValidity();
            }
            settings[field.name] = value;
        }
        if (!shot.readOnly && settings.sequence && !settings.shot) {
            shot.setCustomValidity("Enter a shot or clear both fields");
            return shot.reportValidity();
        }
        editing.beforeChange?.();
        editing.extra = { ...editing.extra, imageViewerContext: settings };
        editing.afterChange?.();
        // Metadata-only edits can bypass ComfyUI's canvas interaction listeners.
        // Include the shot in its workflow draft even if no node was edited.
        const tracker = app.extensionManager?.workflow?.activeWorkflow?.changeTracker;
        if (tracker?.captureCanvasState) tracker.captureCanvasState();
        else tracker?.checkState?.();
        close();
        panel.refreshContext();
        panel._stateContextTick();
    };
}
