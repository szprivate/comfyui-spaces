import { api } from "../../scripts/api.js";
import { savedAyon } from "./imageViewer_stateContext.js";
import { contextPrefix, shotOf } from "./imageViewer_sendGroups.js";

export function installContextEditor(panel, app) {
    const button = panel.container.querySelector("#context-button");
    const pin = panel.container.querySelector("#context-pin");
    const form = panel.container.querySelector("#context-editor");
    const { base, sequence, shot, task, saved, routeOutputs } = form.elements;
    const destination = form.querySelector("#context-destination");
    const preview = () => {
        const path = contextPrefix({ base: base.value.trim().replaceAll("\\", "/"),
            sequence: sequence.value.trim(), shot: shot.value.trim() }).replace(/_$/, "");
        destination.textContent = !routeOutputs.checked ? "Other nodes use their own filenames."
            : path ? "Image prefix: output/" + path + " · Wired prefixes stay connected."
            : "Enter a shot to set filenames automatically when queuing.";
    };
    const source = form.querySelector("strong");
    const launcher = globalThis.spacesAyon;
    if (launcher) {
        const menu = button.ownerDocument.createElement("button");
        menu.id = "ayon-menu";
        menu.textContent = "AYON ▾";
        menu.title = "Workfiles, Loader and Publisher";
        menu.onclick = () => launcher.menu();
        button.before(menu);
        task.readOnly = true;
        saved.closest("label").hidden = true;
    }
    const historySource = form.querySelector("#history-source");
    const recovery = form.querySelector("#history-recovery");
    recovery.onclick = () => {
        if (!panel._recoveryKey) return;
        const raw = localStorage.getItem(panel._recoveryKey);
        if (!raw) return;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([raw], {type:"application/json"}));
        link.download = "spaces-local-history.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    };
    let editing, origin, live, request = 0;
    const showFields = ctx => {
        const values = shotOf(ctx) || {};
        sequence.value = values.sequence || "";
        shot.value = values.shot || "";
        task.value = ctx?.parts.task || "";
        preview();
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
    function setPin(enabled, owner = null) {
        const active = panel._stateContext || null;
        const current = panel._stateContextNow();
        const ctx = current?.key === active?.key && !current?.needsLookup ? current : active;
        panel._contextPin = enabled ? {ctx, owner} : null;
        panel._stateCtxSeen = null;
        panel._stateCtxHeld = null;
        panel.refreshContext();
    }
    // A manual pin survives tab switches. Only the tab that acquired an
    // automatic pin may release it, including when a background tab closes.
    let automation;
    panel._automationContext = (rec, shown) => {
        if (shown && automation !== rec) {
            automation = rec;
            if (!panel._contextPin) setPin(true, rec);
        } else if (!shown && automation === rec) {
            automation = null;
            if (panel._contextPin?.owner === rec) setPin(false);
        }
    };
    pin.onpointerdown = pin.onmousedown = e => e.stopPropagation();
    pin.onclick = () => setPin(!panel._contextPin);
    panel.refreshContext = () => {
        const ctx = panel._stateContextNow();
        pin.setAttribute("aria-pressed", String(!!panel._contextPin));
        pin.title = panel._contextPin
            ? (panel._contextPin.owner ? "Pinned by Automation" : "Pinned") + " · " +
                (ctx?.label || "Shared History") + " · Click to follow the current workflow"
            : "Pin the current History and tabs when changing ComfyUI workflows";
        const label = ctx ? [ctx.parts.base, ctx.label].filter(Boolean).join(" / ") : "Set context";
        const pending = panel._stateCtxBusy || ctx?.key !== panel._stateContext?.key;
        const held = pending && panel._stateCtxHeld === (ctx?.key || "");
        const status = ctx?.ambiguous ? "Multiple AYON histories match. Choose a saved History or specify a task."
            : held ? "Save or close unsaved tabs to switch History"
            : pending ? "Switching History" : panel._stateFileError;
        button.textContent = (held || ctx?.ambiguous || panel._stateFileError ? "⚠ " : pending ? "… " : "") + label + " ▾";
        button.title = [(ctx ? ctx.source + " · " : "") + label, status,
            "History · " + (panel._stateContext?.label || "Shared"),
            panel._restoredFrom === "local" ? "Restored from browser storage"
                : panel._restoredFrom === "file" ? "Restored from ComfyUI file" : "",
            panel._stateFileName].filter(Boolean).join("\n");
        historySource.hidden = !panel.panelWindows;
        if (panel.panelWindows) {
            const restored = panel._restoredFrom === "local" ? "Electron storage"
                : panel._restoredFrom === "file" ? "ComfyUI file" : "No saved state";
            historySource.textContent = [status, restored + " · " + location.host, panel._stateFileName].filter(Boolean).join("\n");
        }
        recovery.hidden = !panel._recoveryKey || pending;
        if (!form.hidden && (editing !== app.graph || origin !== panel._workflowContext()?.key)) close();
    };
    panel.refreshContext();
    button.onpointerdown = button.onmousedown = e => e.stopPropagation();
    button.onclick = () => {
        if (!form.hidden) return close();
        editing = app.graph;
        if (!editing) return;
        // The form edits the active workflow. Opening a different workflow
        // while pinned must never copy the held shot into its save settings.
        const ctx = panel._workflowContext();
        origin = ctx?.key;
        live = savedAyon(ctx?.liveKey);
        source.textContent = live ? "Shot from AYON" : "Shot context";
        base.value = editing.extra?.imageViewerContext?.base || "";
        routeOutputs.checked = editing.extra?.imageViewerContext?.routeOutputs !== false;
        showFields(ctx);
        if (ctx?.matchedFrom) task.value = editing.extra?.imageViewerContext?.task || "";
        sequence.readOnly = shot.readOnly = !!live;
        if (launcher) source.textContent = "AYON Launcher · " + ctx.parts.project;
        else loadHistories(ctx);
        if (panel._contextPin && origin !== panel._contextPin.ctx?.key)
            source.textContent += " · Apply to change the pinned History";
        form.hidden = false;
        button.setAttribute("aria-expanded", "true");
        (launcher ? base : live ? task : sequence).focus();
    };
    panel.container.addEventListener("pointerdown", e => {
        if (!form.contains(e.target) && e.target !== button) close();
    }, true);
    form.onkeydown = e => {
        e.stopPropagation();
        if (e.key === "Escape") { close(); button.focus(); }
    };
    form.querySelector(":scope > div button[type=button]").onclick = close;
    form.oninput = e => {
        preview();
        if (saved.value !== "manual" && (e.target === sequence || e.target === shot)) saved.value = "";
        for (const field of [base, sequence, shot, task]) field.setCustomValidity("");
    };
    form.onsubmit = e => {
        e.preventDefault();
        panel.refreshContext();
        if (form.hidden) return;
        const settings = { ...editing.extra?.imageViewerContext };
        if (routeOutputs.checked) delete settings.routeOutputs;
        else settings.routeOutputs = false;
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
        if (panel._contextPin) panel._contextPin.ctx = panel._workflowContext();
        panel.refreshContext();
        panel._stateContextTick(!!panel.panelWindows);
    };
}
