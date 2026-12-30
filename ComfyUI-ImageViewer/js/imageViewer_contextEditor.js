import { api } from "../../scripts/api.js";
import { savedAyon } from "./imageViewer_stateContext.js";
import { shotOf } from "./imageViewer_sendGroups.js";

export function installContextEditor(panel, app) {
    const button = panel.container.querySelector("#context-button");
    const form = panel.container.querySelector("#context-editor");
    const { base, sequence, shot, task, saved } = form.elements;
    const source = form.querySelector("strong");
    let editing, origin, live, request = 0;
    const showFields = ctx => {
        const values = shotOf(ctx) || {};
        sequence.value = values.sequence || "";
        shot.value = values.shot || "";
        task.value = ctx?.parts.task || "";
    };
    const addHistory = ctx => {
        const { project, folder, task } = ctx.parts;
        const option = document.createElement("option");
        option.value = ctx.key;
        option.textContent = [task, project, folder].filter(Boolean).join(" · ");
        saved.append(option);
    };
    const loadHistories = async ctx => {
        const id = ++request;
        const initial = document.createElement("option");
        initial.value = "";
        initial.textContent = live ? ["Follow AYON task", live.parts.task].filter(Boolean).join(" · ") : "Manual context";
        saved.replaceChildren(initial);
        if (!live && panel.panelWindows) {
            initial.textContent = ctx?.matchedFrom ? "Automatic · " + ctx.label : "Automatic";
            const manual = document.createElement("option");
            manual.value = "manual";
            manual.textContent = "Manual history only";
            saved.append(manual);
            if (editing.extra?.imageViewerContext?.manualOnly) saved.value = manual.value;
        }
        if (ctx?.parts.folder && ctx.key !== live?.key) {
            addHistory(ctx);
            if (!ctx.matchedFrom) saved.value = ctx.key;
        }
        try {
            const response = await api.fetchApi("/imageviewer/ayon_contexts", {cache:"no-store"});
            const keys = response.ok && await response.json();
            if (request !== id || form.hidden) return;
            if (!Array.isArray(keys)) throw new Error("Missing AYON history list");
            for (const key of keys) {
                const item = savedAyon(key);
                if (!item || key === ctx?.key || key === live?.key) continue;
                if (live && (item.parts.project !== live.parts.project || item.parts.folder !== live.parts.folder)) continue;
                addHistory(item);
            }
        } catch (_) {
            if (request !== id || form.hidden) return;
            const unavailable = document.createElement("option");
            unavailable.disabled = true;
            unavailable.textContent = "Saved histories unavailable";
            saved.append(unavailable);
        }
    };
    saved.onchange = () => {
        const item = savedAyon(saved.value) || live;
        if (item) showFields(item);
        else if (saved.value === "manual") task.value = editing.extra?.imageViewerContext?.task || "";
        for (const field of [sequence, shot, task]) field.setCustomValidity("");
    };
    const close = () => {
        form.hidden = true;
        button.setAttribute("aria-expanded", "false");
    };
    panel.refreshContext = () => {
        const ctx = panel._stateContextNow();
        const label = ctx ? [ctx.parts.base, ctx.label].filter(Boolean).join(" / ") : "Set context";
        const pending = panel._stateCtxBusy || ctx?.key !== panel._stateContext?.key;
        const held = pending && panel._stateCtxHeld === (ctx?.key || "");
        const status = ctx?.ambiguous ? "Multiple AYON histories match. Choose a saved History or specify a task."
            : held ? "Save or close unsaved tabs to switch History"
            : pending ? "Switching History" : panel._stateFileError;
        button.textContent = (held || ctx?.ambiguous || panel._stateFileError ? "⚠ " : pending ? "… " : "") + label + " ▾";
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
        const ctx = panel._stateContextNow();
        origin = ctx?.key;
        live = savedAyon(ctx?.liveKey);
        source.textContent = live ? "Shot from AYON" : "Shot context";
        base.value = editing.extra?.imageViewerContext?.base || "";
        showFields(ctx);
        if (ctx?.matchedFrom) task.value = editing.extra?.imageViewerContext?.task || "";
        sequence.readOnly = shot.readOnly = !!live;
        loadHistories(ctx);
        form.hidden = false;
        button.setAttribute("aria-expanded", "true");
        (live ? task : sequence).focus();
    };
    panel.container.addEventListener("pointerdown", e => {
        if (!form.contains(e.target) && e.target !== button) close();
    }, true);
    form.onkeydown = e => {
        e.stopPropagation();
        if (e.key === "Escape") { close(); button.focus(); }
    };
    form.querySelector("button[type=button]").onclick = close;
    form.oninput = e => {
        if (saved.value !== "manual" && (e.target === sequence || e.target === shot)) saved.value = "";
        for (const field of [base, sequence, shot, task]) field.setCustomValidity("");
    };
    form.onsubmit = e => {
        e.preventDefault();
        panel.refreshContext();
        if (form.hidden) return;
        const settings = { ...editing.extra?.imageViewerContext };
        for (const field of [base, sequence, shot, task]) {
            if (field.readOnly) continue;
            const value = field.value.trim().replaceAll("\\", "/");
            if (value && ((field !== base && value.includes("/")) ||
                value.split("/").some(part => !part.trim() || /[:<>"|?*]|[. ]$/.test(part)))) {
                field.setCustomValidity(field === base ? "Use a relative folder such as show/render" : "Use a single folder name");
                return field.reportValidity();
            }
            if (field === task && live) {
                if (!value || value === live.parts.task) delete settings.taskOverride;
                else settings.taskOverride = {key: live.key, task: value};
            } else settings[field.name] = value;
        }
        if (!live) {
            if (saved.value === "manual") settings.manualOnly = true;
            else delete settings.manualOnly;
            if (savedAyon(saved.value)) settings.ayonKey = saved.value;
            else delete settings.ayonKey;
        }
        if (!shot.readOnly && (settings.sequence || settings.task) && !settings.shot) {
            shot.setCustomValidity("Enter a shot or clear sequence and task");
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
        panel._ayonLookup = null;
        panel.refreshContext();
        panel._stateContextTick(!!panel.panelWindows);
    };
}
