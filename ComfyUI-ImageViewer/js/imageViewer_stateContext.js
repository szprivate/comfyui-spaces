// History, tabs and layout follow the active AYON shot or manual workflow settings.
// Keep the original agenty: keys and read old AgentYContext nodes as a fallback.

import { ayonFolderPath } from "./imageViewer_exportData.js";

export const AGENTY_CONTEXT_TYPE = "AgentYContext";
const MUTED = 2, BYPASSED = 4;              // LiteGraph's node modes

const str = (v) => (typeof v === "string" ? v.trim() : "");
const nameOf = (v) => (typeof v === "string" ? v.trim() : (v && typeof v === "object" ? str(v.name) : ""));

function ayonInstance(ctx) {
    const inst = Array.isArray(ctx && ctx.instances)
        ? ctx.instances.filter((i) => i && (i.folderPath || i.folder_path)) : [];
    return inst.find((i) => i.active) || inst[0] || null;
}

/** {project, folder, task} from a parsed AYON context, or null without a folder path. */
export function ayonContextParts(ctx) {
    if (!ctx || typeof ctx !== "object") return null;
    const folder = str(ayonFolderPath(ctx)).replace(/\\/g, "/");
    if (!folder) return null;
    const inst = ayonInstance(ctx) || {};
    const c = (ctx.context && typeof ctx.context === "object") ? ctx.context : {};
    const first = (...vals) => { for (const v of vals) { const s = nameOf(v); if (s) return s; } return ""; };
    return {
        project: first(inst.projectName, inst.project_name, inst.project, c.projectName, c.project_name,
                       c.project, ctx.projectName, ctx.project_name, ctx.project),
        folder,
        task: first(inst.task, inst.taskName, inst.task_name, c.task, c.taskName, c.task_name, ctx.task, ctx.taskName, ctx.task_name),
    };
}

/** A context as the viewer keeps it: `key` (names the file), `label` (for people), `source`. */
function made(source, parts, key, label) {
    return { key, label, source, parts };
}

/**
 * The context the nodes name, or null. `nodes` is `[{type, mode, widgets: {name: value}}]`
 * (canvasStateNodes below makes it from the graph).
 */
export function stateContextFromNodes(nodes) {
    const live = (nodes || []).filter((n) => n && n.mode !== MUTED && n.mode !== BYPASSED);
    for (const n of live) {
        if (!String(n.type || "").toLowerCase().includes("ayon")) continue;
        for (const value of Object.values(n.widgets || {})) {
            let parsed = value;
            if (typeof value === "string") {
                if (!value.includes("{")) continue;
                try { parsed = JSON.parse(value); } catch (_) { continue; }
            }
            const p = ayonContextParts(parsed);
            if (!p) continue;
            return ayonContext(p);
        }
    }
    for (const n of live) {
        if (String(n.type || "") !== AGENTY_CONTEXT_TYPE) continue;
        const sequence = str((n.widgets || {}).sequence), shot = str((n.widgets || {}).shot);
        if (!sequence && !shot) continue;
        const label = [sequence, shot].filter(Boolean).join(" / ");
        return made("agentY context", { sequence, shot }, `agenty:${sequence}|${shot}`, label);
    }
    return null;
}

/** The graph's nodes in the shape stateContextFromNodes reads. */
export function canvasStateNodes(graph) {
    return ((graph && graph._nodes) || []).map((n) => ({
        type: n.type || n.comfyClass || "",
        mode: n.mode,
        // LiteGraph keeps serialized widget values on placeholder nodes when
        // the AYON extension is unavailable. Live widgets take precedence.
        widgets: n.widgets?.length
            ? Object.fromEntries(n.widgets.map((w, i) => [w.name || i, w.value]))
            : n.widgets_values || {},
    }));
}

/** The query that names a context on /imageviewer/viewer_state ("" for the shared state). */
export function contextQuery(ctx) {
    return ctx && ctx.key ? `?context=${encodeURIComponent(ctx.key)}` : "";
}

/** The localStorage key of a context's copy: the shared key, plus the context. */
export function contextStorageKey(base, ctx) {
    return ctx && ctx.key ? `${base}:ctx:${ctx.key}` : base;
}

/** Whether the History of a saved state (an object) holds anything. */
export function stateHasContent(state) {
    if (!state || typeof state !== "object") return false;
    const h = state.history && typeof state.history === "object" ? state.history : {};
    const any = Object.values(h).some((stack) => Array.isArray(stack) && stack.length > 0);
    return any || Object.keys(state.allTabs || {}).length > 0;
}

function ayonContext(parts) {
    const { project, folder, task } = parts;
    const label = [project, folder.split("/").filter(Boolean).slice(-2).join(" / "), task].filter(Boolean).join(" · ");
    return made("AYON Context", parts, `ayon:${project}|${folder}|${task}`, label);
}

export function savedAyon(key) {
    if (typeof key !== "string" || !key.startsWith("ayon:")) return null;
    const fields = key.slice(5).split("|");
    if (fields.length !== 3 || !fields[1]) return null;
    const [project, folder, task] = fields;
    return ayonContext({ project, folder, task });
}

export function viewerContext(graph) {
    const manual = graph?.extra?.imageViewerContext || {};
    const base = str(manual.base);
    const launch = globalThis.spacesAyon?.context;
    if (launch) {
        const ctx = ayonContext({ ...launch, base });
        return { ...ctx, liveKey: ctx.key, source: "AYON Launcher" };
    }
    const ctx = stateContextFromNodes(canvasStateNodes(graph));
    if (ctx?.parts.folder) {
        const override = manual.taskOverride;
        const task = override?.key === ctx.key ? str(override.task) : ctx.parts.task;
        return { ...ayonContext({ ...ctx.parts, task, base }), liveKey: ctx.key };
    }
    if (ctx && !graph?.extra?.imageViewerContext) return { ...ctx, parts: { ...ctx.parts, base } };
    const sequence = str(manual.sequence), shot = str(manual.shot), task = str(manual.task);
    if (!shot) return null;
    const saved = savedAyon(manual.ayonKey);
    if (saved) {
        const segments = saved.parts.folder.split("/").filter(Boolean);
        if (segments.at(-1) === shot && (segments.at(-2) || "") === sequence) {
            return ayonContext({ ...saved.parts, task, base });
        }
    }
    const key = `agenty:${sequence}|${shot}` + (task ? "|" + task : "");
    const label = [sequence, shot].filter(Boolean).join(" / ");
    return made("Viewer", { sequence, shot, task, base }, key, task ? label + " · " + task : label);
}

// Desktop workflows can carry only the short shot name. Resolve to a complete
// saved key before choosing either the file or the browser storage namespace.
export function matchAyonHistory(ctx, keys) {
    if (!ctx?.key.startsWith("agenty:") || !ctx.parts.shot) return ctx;
    const { sequence, shot, task, base } = ctx.parts;
    let match;
    for (const key of keys) {
        const candidate = savedAyon(key);
        if (!candidate || (task && candidate.parts.task !== task)) continue;
        const path = candidate.parts.folder.split("/").filter(Boolean);
        if (path.at(-1) !== shot || (sequence && path.at(-2) !== sequence)) continue;
        if (match && match.key !== key) return { ...ctx, ambiguous: true };
        match = candidate;
    }
    return match ? { ...match, parts: { ...match.parts, base }, matchedFrom: ctx.key } : ctx;
}
