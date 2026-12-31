// Spaces Group Panel: a list of the graph's groups, with an eye per row that
// bypasses everything inside it. It opens from a button in the canvas's own
// lower-right button bar (beside the minimap) and floats above that bar.
//
// The list is a view of the graph, not a second copy of it -- names are the
// group titles (editing a row renames the group on canvas), colours are the
// group colours, and the order is reading order on canvas: down the page, then
// left to right. The one thing it adds is folders, which exist only here: they
// group the *rows*, never the nodes, so a folder can gather groups that sit
// nowhere near each other on canvas.
//
// Because the canvas fixes the order of the group rows, dragging one only ever
// decides which folder it belongs to. Folders have no canvas position of their
// own, so those stay hand-ordered, and sort above the loose groups.
//
// Rows multi-select (shift for a range, ctrl/cmd to toggle) and the selection is
// mirrored onto the canvas, so the right-click menu -- bypass, fit view, copy,
// delete -- always acts on exactly what is highlighted in both places.
//
// Folders still have to survive a reload, so they live in `graph.extra`, which
// serializes with the workflow and is ignored by the backend. Everything else
// in the panel is recomputed from the graph on every render, so nothing here
// can drift out of sync with what is on canvas.
//
// The panel re-renders off a cheap signature poll rather than a graph hook:
// group titles/colours/bounds and node modes/positions cover every change that
// can show up in the list, including a node dragged in or out of a group, which
// no event reports.
import { app } from "../../scripts/app.js";

const STATE_KEY = "szGroupPanel";
const STATE_VERSION = 1;
const POLL_MS = 400;

// LGraphEventMode. Not exported anywhere an extension can import from, and
// these values are part of the serialized workflow, so they are stable.
const MODE_ALWAYS = 0;
const MODE_BYPASS = 4;

// ── graph access ─────────────────────────────────────────────────────────────

// The graph being edited, which is the subgraph when the user has stepped into
// one. Both root graphs and subgraphs serialize `extra`, so folders work in
// either.
function activeGraph() {
    return app.canvas?.graph ?? app.graph ?? null;
}

function graphGroups(graph) {
    return graph?.groups ?? graph?._groups ?? [];
}

// The nodes a group owns, recomputed because litegraph only refreshes `_nodes`
// when something asks it to -- a node dragged into the group since the last ask
// would otherwise be missing.
function groupNodes(group) {
    try {
        group.recomputeInsideNodes();
    } catch (e) {
        // A group mid-construction (no graph yet) throws; an empty list is the
        // honest answer.
        return [];
    }
    return group.nodes ?? group._nodes ?? [];
}

function groupBounds(group) {
    return group.boundingRect ?? group._bounding ?? null;
}

// Tell the frontend the graph changed, so the canvas repaints and the edit
// lands in the undo stack. Without the capture, the change is only picked up by
// the tracker's next global mouseup -- which has already fired by the time a
// click handler runs, so the edit would be skipped until the user did something
// else.
function commitGraphEdit(graph) {
    graph?.change?.();
    app.canvas?.setDirty(true, true);
    try {
        app.extensionManager?.workflow?.activeWorkflow?.changeTracker?.captureCanvasState?.();
    } catch (e) {
        // An older frontend, or no workflow open. The edit itself still stands.
    }
}

function toast(severity, summary, detail, life = 3000) {
    const add = app.extensionManager?.toast?.add;
    if (add) app.extensionManager.toast.add({ severity, summary, detail, life });
    else console.log(`[Spaces Groups] ${summary}${detail ? ` -- ${detail}` : ""}`);
}

async function confirmAction(title, message) {
    const confirm = app.extensionManager?.dialog?.confirm;
    if (!confirm) return window.confirm(message);
    return !!(await app.extensionManager.dialog.confirm({ title, message, type: "delete" }));
}

// litegraph's clipboard is a local-storage key, shared with the canvas' own
// Ctrl+C / Ctrl+V. Reading it is how "Paste" knows whether it has anything.
const CLIPBOARD_KEY = "litegrapheditor_clipboard";

function clipboardHasItems() {
    try {
        const raw = localStorage.getItem(CLIPBOARD_KEY);
        if (!raw) return false;
        const data = JSON.parse(raw);
        return !!(data?.nodes?.length || data?.groups?.length || data?.reroutes?.length);
    } catch (e) {
        // Written by an older litegraph, or truncated. Offering a paste that
        // does nothing is worse than not offering it.
        return false;
    }
}

// ── persisted state ──────────────────────────────────────────────────────────
//
// {
//   version: 1,
//   tree:    [ {kind:"folder", id, name, collapsed, children:[{kind:"group", id}]}
//            | {kind:"group", id} ],   // one level deep; only folder order is
//                                      // meaningful, groups are re-sorted by
//                                      // canvas position on every reconcile
//   restore: { "<groupId>": { "<nodeId>": mode } }
// }
//
// `restore` is what the eye needs to be reversible: un-bypassing puts every
// node back the way it was, including nodes that were muted or already
// bypassed on their own, instead of flattening the group to "always".

function newFolderId() {
    return `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// Ids come back from JSON as whatever they were written as; the tree keys on
// strings throughout so a number/string mismatch can never lose a group.
const key = (id) => String(id);

// Read defensively: this is workflow data, and a workflow can come from
// anywhere.
function readState(graph) {
    const state = { tree: [], restore: {} };
    const raw = graph?.extra?.[STATE_KEY];
    if (!raw || typeof raw !== "object") return state;

    for (const entry of Array.isArray(raw.tree) ? raw.tree : []) {
        if (!entry || typeof entry !== "object") continue;
        if (entry.kind === "folder") {
            state.tree.push({
                kind: "folder",
                id: key(entry.id ?? newFolderId()),
                name: typeof entry.name === "string" ? entry.name : "Folder",
                collapsed: !!entry.collapsed,
                children: (Array.isArray(entry.children) ? entry.children : [])
                    .filter((c) => c && c.kind === "group" && c.id != null)
                    .map((c) => ({ kind: "group", id: key(c.id) })),
            });
        } else if (entry.kind === "group" && entry.id != null) {
            state.tree.push({ kind: "group", id: key(entry.id) });
        }
    }
    if (raw.restore && typeof raw.restore === "object") {
        for (const [gid, modes] of Object.entries(raw.restore)) {
            if (modes && typeof modes === "object") state.restore[key(gid)] = { ...modes };
        }
    }
    return state;
}

// Only called from a user action. Reconciling on load must NOT write, or merely
// opening the panel would mark the workflow modified.
function writeState(graph, state, live) {
    if (!graph) return;
    for (const gid of Object.keys(state.restore)) {
        if (!live.has(gid)) delete state.restore[gid];
    }
    graph.extra ??= {};
    graph.extra[STATE_KEY] = {
        version: STATE_VERSION,
        tree: state.tree.map((e) =>
            e.kind === "folder"
                ? {
                      kind: "folder",
                      id: e.id,
                      name: e.name,
                      collapsed: e.collapsed,
                      children: e.children.map((c) => ({ kind: "group", id: c.id })),
                  }
                : { kind: "group", id: e.id }
        ),
        restore: state.restore,
    };
}

// How far apart two group tops can be and still count as the same row on
// canvas. Groups laid out side by side are rarely aligned to the pixel, and
// sorting them on raw y would order a row of them by a few units of jitter
// instead of left to right.
const ROW_BAND = 64;

/** Reading order on canvas: down the page in bands, then left to right. */
function canvasOrder(live) {
    const at = (entry) => {
        const b = groupBounds(live.get(entry.id));
        return b ? [Math.round(b[1] / ROW_BAND), b[0]] : [Infinity, Infinity];
    };
    return (a, b) => {
        const [ay, ax] = at(a);
        const [by, bx] = at(b);
        return ay - by || ax - bx;
    };
}

// Fold the live groups into the saved tree: drop rows whose group is gone, pick
// up ones the panel has never seen, and put every level back into canvas order.
function reconcile(state, groups) {
    const live = new Map(groups.map((g) => [key(g.id), g]));
    const placed = new Set();
    const tree = [];

    const take = (id) => {
        const k = key(id);
        if (!live.has(k) || placed.has(k)) return null;
        placed.add(k);
        return { kind: "group", id: k };
    };

    for (const entry of state.tree) {
        if (entry.kind === "folder") {
            entry.children = entry.children.map((c) => take(c.id)).filter(Boolean);
            tree.push(entry);
        } else {
            const row = take(entry.id);
            if (row) tree.push(row);
        }
    }
    for (const group of groups) {
        const row = take(group.id);
        if (row) tree.push(row);
    }

    // Group rows are ordered by the canvas, not by hand -- so dragging a group
    // decides which folder it lives in, never where it sits in the list.
    // Folders keep the order the user gave them, and go first: with group order
    // fixed by the canvas, "between two groups" is not a slot anything could
    // hold on to.
    const order = canvasOrder(live);
    for (const entry of tree) if (entry.kind === "folder") entry.children.sort(order);
    state.tree = [
        ...tree.filter((e) => e.kind === "folder"),
        ...tree.filter((e) => e.kind === "group").sort(order),
    ];
    return live;
}

// ── bypass ───────────────────────────────────────────────────────────────────

/** "live" | "bypassed" (all of them) | "mixed" | "empty" */
function bypassState(group) {
    const nodes = groupNodes(group);
    if (!nodes.length) return "empty";
    let bypassed = 0;
    for (const node of nodes) if (node.mode === MODE_BYPASS) bypassed++;
    if (bypassed === 0) return "live";
    return bypassed === nodes.length ? "bypassed" : "mixed";
}

function setGroupBypassed(state, group, bypass) {
    const nodes = groupNodes(group);
    if (!nodes.length) return false;
    const gid = key(group.id);

    if (bypass) {
        // Remember everything that was not plain "always" -- a muted node, or
        // one the user had already bypassed by hand, has to come back as it
        // was, not as "on".
        const modes = {};
        for (const node of nodes) {
            if (node.mode !== MODE_ALWAYS) modes[key(node.id)] = node.mode;
        }
        state.restore[gid] = modes;
        for (const node of nodes) node.mode = MODE_BYPASS;
    } else {
        // No memory (bypassed before this panel existed, or by the canvas menu)
        // means "always" is the only sensible guess -- it is what the frontend's
        // own group menu restores to.
        const modes = state.restore[gid] ?? {};
        for (const node of nodes) node.mode = modes[key(node.id)] ?? MODE_ALWAYS;
        delete state.restore[gid];
    }
    return true;
}

// ── colour ───────────────────────────────────────────────────────────────────

// Group colours are opaque hex; a row needs that same hue faint enough to read
// text over, so parse once and hand back rgba().
function tint(color, alpha) {
    if (typeof color !== "string") return null;
    let hex = color.trim().replace(/^#/, "");
    if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
    const n = parseInt(hex, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

// <input type="color"> silently ignores any value that isn't exactly
// "#rrggbb" -- group colours (and this file's own palette) are often the
// shorthand 3-digit form, which CSS accepts but the input element does not.
function expandHex(color) {
    if (typeof color !== "string") return null;
    let hex = color.trim().replace(/^#/, "");
    if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toLowerCase()}` : null;
}

// The same palette the canvas' own group/node "Colors" menu offers
// (LGraphCanvas.node_colors, groupcolor entries) -- picking from it here keeps
// a group re-coloured from the panel indistinguishable from one re-coloured
// on canvas.
const GROUP_COLORS = [
    { name: "Red", value: "#a88" },
    { name: "Brown", value: "#b06634" },
    { name: "Green", value: "#8a8" },
    { name: "Blue", value: "#88a" },
    { name: "Pale blue", value: "#3f789e" },
    { name: "Cyan", value: "#8aa" },
    { name: "Purple", value: "#a1309b" },
    { name: "Yellow", value: "#b58b2a" },
    { name: "Black", value: "#444" },
];

// ── icons ────────────────────────────────────────────────────────────────────

const svg = (paths, extra = "") =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ` +
    `stroke-linecap="round" stroke-linejoin="round" ${extra}>${paths}</svg>`;

const ICON = {
    eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'),
    eyeOff: svg(
        '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/>' +
        '<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.68"/>' +
        '<path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.39-1.61"/>' +
        '<line x1="2" y1="2" x2="22" y2="22"/>'
    ),
    eyeMixed: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><path d="M9 12h6"/>'),
    chevron: svg('<path d="m9 18 6-6-6-6"/>'),
    folder: svg('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
    folderPlus: svg(
        '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>' +
        '<line x1="12" y1="10" x2="12" y2="16"/><line x1="9" y1="13" x2="15" y2="13"/>'
    ),
    trash: svg(
        '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/>' +
        '<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>'
    ),
    fit: svg(
        '<path d="M3 8V5a2 2 0 0 1 2-2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/>' +
        '<path d="M21 16v3a2 2 0 0 1-2 2h-3"/><path d="M8 21H5a2 2 0 0 1-2-2v-3"/>'
    ),
    copy: svg(
        '<rect x="9" y="9" width="12" height="12" rx="2"/>' +
        '<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'
    ),
    paste: svg(
        '<path d="M15 2H9a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1Z"/>' +
        '<path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/>'
    ),
};

// The button in the canvas bar: a group frame with rows in it.
const BAR_ICON = svg(
    '<rect x="3" y="4" width="18" height="16" rx="2"/>' +
    '<line x1="7" y1="9" x2="17" y2="9"/><line x1="7" y1="13" x2="17" y2="13"/>' +
    '<line x1="7" y1="17" x2="13" y2="17"/>',
    'width="16" height="16" aria-hidden="true"'
);

// ── styles ───────────────────────────────────────────────────────────────────

const CSS = `
/* The floating box the panel lives in, anchored above the canvas button bar.
   Over the canvas and its bar (1200), under the row menu (10000). */
.sz-gp-float {
  position: fixed; z-index: 1300; display: none; flex-direction: column;
  width: 320px; height: min(60vh, 560px); min-width: 240px; min-height: 180px;
  max-width: calc(100vw - 24px); max-height: calc(100vh - 120px);
  overflow: auto; overscroll-behavior: contain;
  background: var(--comfy-menu-bg, #1b1b1b);
  border: 1px solid var(--border-color, rgba(128,128,128,.28)); border-radius: 8px;
  box-shadow: 0 8px 28px rgba(0,0,0,.45);
}
.sz-gp-float.open { display: flex; }
.sz-gp-grip {
  position: sticky; top: 0; left: 0; z-index: 3; flex: none; width: 14px; height: 0;
  cursor: nwse-resize; overflow: visible;
}
.sz-gp-grip::before {
  content: ""; position: absolute; top: 0; left: 0; width: 14px; height: 14px;
  background: linear-gradient(135deg, var(--border-color, rgba(128,128,128,.6)) 0 2px, transparent 2px);
  border-top-left-radius: 8px;
}
.sz-gp-barbtn.sz-gp-on { color: var(--p-primary-color, #4ea1ff) !important; }
.sz-gp {
  --gp-fg: var(--fg-color, #e5e5e5);
  --gp-muted: var(--p-text-muted-color, rgba(150,150,150,.9));
  --gp-border: var(--border-color, rgba(128,128,128,.28));
  --gp-hover: var(--content-hover-bg, rgba(128,128,128,.16));
  /* min-height, not height: the floating box around it does the scrolling, and
     a fixed height would let the list shrink and clip rows instead of overflow. */
  display: flex; flex-direction: column; min-height: 100%;
  color: var(--gp-fg); font-size: 12.5px; user-select: none;
}
.sz-gp-bar {
  position: sticky; top: 0; z-index: 2;
  display: flex; align-items: center; gap: 8px;
  padding: 8px 10px; border-bottom: 1px solid var(--gp-border);
  background: var(--comfy-menu-bg, #1b1b1b);
}
.sz-gp-bar .sz-gp-title { font-weight: 600; letter-spacing: .02em; }
.sz-gp-bar .sz-gp-spacer { flex: 1; }
.sz-gp-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  background: transparent; color: var(--gp-muted);
  border: 1px solid var(--gp-border); border-radius: 7px;
  padding: 4px 8px; font: inherit; font-size: 11.5px; cursor: pointer;
}
.sz-gp-btn:hover { background: var(--gp-hover); color: var(--gp-fg); }
.sz-gp-btn svg { width: 14px; height: 14px; }

.sz-gp-list { padding: 6px 6px 0; }
/* The "root, at the end" drop zone. flex-grow so it soaks up the leftover
   height -- otherwise a short list leaves nowhere to drop a group back out. */
.sz-gp-tail { flex: 1 0 44px; }

.sz-gp-row {
  position: relative;
  display: flex; align-items: center; gap: 4px;
  margin: 2px 0; padding: 3px 6px 3px 3px;
  border: 1px solid transparent; border-left: 3px solid var(--gp-stripe, transparent);
  border-radius: 6px; background: var(--gp-fill, transparent);
  cursor: pointer;
}
/* border-color would take the left edge with it and swallow the group colour. */
.sz-gp-row:hover {
  border-top-color: var(--gp-border);
  border-right-color: var(--gp-border);
  border-bottom-color: var(--gp-border);
}
.sz-gp-children { margin-left: 14px; }
.sz-gp-children:empty::after {
  content: "drop groups here"; display: block;
  padding: 3px 8px; font-size: 11px; font-style: italic; color: var(--gp-muted); opacity: .65;
}

.sz-gp-icon {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 0;
  background: transparent; border: 0; border-radius: 5px;
  color: var(--gp-muted); cursor: pointer;
}
.sz-gp-icon:hover { background: var(--gp-hover); color: var(--gp-fg); }
.sz-gp-icon svg { width: 15px; height: 15px; }
.sz-gp-icon[disabled] { opacity: .3; cursor: default; }
.sz-gp-icon[disabled]:hover { background: transparent; color: var(--gp-muted); }

/* A bypassed group reads as "off" twice over -- struck-through eye, struck-through
   name -- so a folder full of them is obvious from the row colour alone. */
.sz-gp-eye.is-live { color: var(--gp-fg); }
.sz-gp-eye.is-bypassed { color: #d98d3a; }
.sz-gp-eye.is-mixed { color: #d9b83a; }
.sz-gp-row.is-bypassed .sz-gp-name { opacity: .5; text-decoration: line-through; }

.sz-gp-twisty { transition: transform .12s ease; }
.sz-gp-twisty.is-open { transform: rotate(90deg); }
.sz-gp-folder-icon { flex: none; width: 15px; height: 15px; color: var(--gp-muted); }

.sz-gp-name {
  flex: 1; min-width: 0;
  background: transparent; color: inherit; border: 1px solid transparent;
  border-radius: 4px; padding: 2px 5px; font: inherit; text-overflow: ellipsis;
}
.sz-gp-name:hover { border-color: var(--gp-border); }
.sz-gp-name:focus {
  outline: none; border-color: var(--gp-fg); background: rgba(0,0,0,.25);
  text-decoration: none; opacity: 1;
}
.sz-gp-row.sz-gp-folder .sz-gp-name { font-weight: 600; }

/* Empty/mixed swatches read as a checkerboard rather than a colour, so
   "no colour set" and "children disagree" never look like a real hue. */
.sz-gp-swatch {
  flex: none; width: 13px; height: 13px; margin: 0 1px; padding: 0;
  border-radius: 50%; border: 1px solid var(--gp-border); cursor: pointer;
  background-color: var(--swatch-color, transparent);
}
.sz-gp-swatch.is-empty {
  background-image: linear-gradient(45deg, var(--gp-muted) 25%, transparent 25%, transparent 75%, var(--gp-muted) 75%),
                     linear-gradient(45deg, var(--gp-muted) 25%, transparent 25%, transparent 75%, var(--gp-muted) 75%);
  background-size: 6px 6px; background-position: 0 0, 3px 3px; opacity: .45;
}
.sz-gp-swatch:hover { box-shadow: 0 0 0 2px var(--gp-hover); }

.sz-gp-count { flex: none; font-size: 11px; color: var(--gp-muted); font-variant-numeric: tabular-nums; }
.sz-gp-row .sz-gp-del { opacity: 0; }
.sz-gp-row:hover .sz-gp-del { opacity: 1; }

/* Selection has to read over the group's own colour fill, so it is an inset ring
   plus a lift in brightness rather than a background of its own. */
.sz-gp-row.is-selected {
  border-top-color: var(--gp-fg);
  border-right-color: var(--gp-fg);
  border-bottom-color: var(--gp-fg);
  box-shadow: inset 0 0 0 1px var(--gp-hover);
}

.sz-gp-row.is-dragging { opacity: .4; }
.sz-gp-row.drop-into { border-color: var(--gp-fg); background: var(--gp-hover); }
.sz-gp-row.drop-before::before,
.sz-gp-row.drop-after::after {
  content: ""; position: absolute; left: 0; right: 0; height: 2px;
  background: var(--gp-fg); border-radius: 2px;
}
.sz-gp-row.drop-before::before { top: -3px; }
.sz-gp-row.drop-after::after { bottom: -3px; }
.sz-gp-tail.drop-end { border-top: 2px solid var(--gp-fg); }

.sz-gp-empty { padding: 22px 16px; color: var(--gp-muted); line-height: 1.6; text-align: center; }

/* Lives on <body>, so it repeats the panel's variables rather than inheriting them. */
.sz-gp-menu {
  --gp-fg: var(--fg-color, #e5e5e5);
  --gp-muted: var(--p-text-muted-color, rgba(150,150,150,.9));
  --gp-border: var(--border-color, rgba(128,128,128,.28));
  --gp-hover: var(--content-hover-bg, rgba(128,128,128,.16));
  position: fixed; z-index: 10000; min-width: 190px;
  padding: 5px; border: 1px solid var(--gp-border); border-radius: 9px;
  background: var(--comfy-menu-bg, #1b1b1b); color: var(--gp-fg);
  box-shadow: 0 12px 34px rgba(0,0,0,.45);
  font-size: 12.5px; user-select: none;
}
.sz-gp-menu hr { margin: 4px 6px; border: 0; border-top: 1px solid var(--gp-border); }
.sz-gp-menu-item {
  display: flex; align-items: center; gap: 9px; width: 100%;
  padding: 6px 9px; border: 0; border-radius: 6px;
  background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.sz-gp-menu-item:hover:not([disabled]) { background: var(--gp-hover); }
.sz-gp-menu-item[disabled] { opacity: .35; cursor: default; }
.sz-gp-menu-item.is-danger:hover:not([disabled]) { background: rgba(200,60,60,.22); }
.sz-gp-menu-icon { display: inline-flex; flex: none; color: var(--gp-muted); }
.sz-gp-menu-icon svg { width: 15px; height: 15px; }
.sz-gp-menu-item.is-danger .sz-gp-menu-icon { color: #d96a6a; }

.sz-gp-colormenu { min-width: 0; padding: 8px; }
.sz-gp-color-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.sz-gp-color-opt {
  width: 22px; height: 22px; padding: 0; border-radius: 50%; cursor: pointer;
  border: 1px solid var(--gp-border); background-color: var(--swatch-color, transparent);
}
.sz-gp-color-opt:hover { box-shadow: 0 0 0 2px var(--gp-hover); }
.sz-gp-color-opt.is-empty {
  background-image: linear-gradient(45deg, var(--gp-muted) 25%, transparent 25%, transparent 75%, var(--gp-muted) 75%),
                     linear-gradient(45deg, var(--gp-muted) 25%, transparent 25%, transparent 75%, var(--gp-muted) 75%);
  background-size: 8px 8px; background-position: 0 0, 4px 4px; opacity: .6;
}
.sz-gp-color-custom {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--gp-border);
  color: var(--gp-muted); font-size: 11.5px; cursor: pointer;
}
.sz-gp-color-custom input[type="color"] {
  width: 22px; height: 22px; padding: 0; border: 1px solid var(--gp-border);
  border-radius: 50%; background: none; cursor: pointer; overflow: hidden;
}
.sz-gp-color-custom input[type="color"]::-webkit-color-swatch-wrapper { padding: 0; }
.sz-gp-color-custom input[type="color"]::-webkit-color-swatch { border: none; border-radius: 50%; }
`;

function injectStyles() {
    if (document.getElementById("sz-gp-style")) return;
    const style = document.createElement("style");
    style.id = "sz-gp-style";
    style.textContent = CSS;
    document.head.appendChild(style);
}

// ── panel ────────────────────────────────────────────────────────────────────

class GroupPanel {
    constructor() {
        injectStyles();

        this.root = document.createElement("div");
        this.root.className = "sz-gp";

        this.bar = document.createElement("div");
        this.bar.className = "sz-gp-bar";
        this.bar.innerHTML =
            `<span class="sz-gp-title">Groups</span><span class="sz-gp-spacer"></span>` +
            `<button class="sz-gp-btn" data-act="new-folder" title="New folder (in this panel only)">` +
            `${ICON.folderPlus}Folder</button>`;
        this.bar.querySelector('[data-act="new-folder"]').addEventListener("click", () =>
            this.newFolder()
        );

        this.list = document.createElement("div");
        this.list.className = "sz-gp-list";

        // Somewhere to drop that always means "root, at the end" -- without it a
        // group cannot be dragged out of the last folder.
        this.tail = document.createElement("div");
        this.tail.className = "sz-gp-tail";

        this.root.append(this.bar, this.list, this.tail);

        this.graph = null;
        this.scope = null;
        this.state = { tree: [], restore: {} };
        this.live = new Map();
        this.sig = null;
        this.drag = null;
        this.timer = null;

        // Selection is by entry key, not by row element, so it survives the
        // re-render the poll can fire at any moment. `order` is the visible row
        // order the last render produced -- what shift-click ranges over.
        this.selection = new Set();
        this.anchor = null;
        this.order = [];
        this.menu = null;
        this.menuCleanup = null;

        this.list.addEventListener("dragover", (e) => this.onDragOver(e));
        this.list.addEventListener("drop", (e) => this.onDrop(e));
        this.tail.addEventListener("dragover", (e) => this.onDragOver(e));
        this.tail.addEventListener("drop", (e) => this.onDrop(e));
        this.root.addEventListener("dragend", () => this.endDrag());
        this.root.addEventListener("dragleave", (e) => {
            if (!this.root.contains(e.relatedTarget)) this.clearDropHint();
        });
        // Clicking past the last row clears the selection, the way a file list does.
        this.tail.addEventListener("click", () => this.setSelection([]));
        // Our own menu, so it must not also raise the browser's.
        this.root.addEventListener("contextmenu", (e) => e.preventDefault());
    }

    // ExtensionSlot re-runs render() whenever its element remounts, so this has
    // to be safe to call repeatedly.
    mount(el) {
        if (this.root.parentElement !== el) el.appendChild(this.root);
        this.refresh(true);
        if (!this.timer) this.timer = setInterval(() => this.refresh(false), POLL_MS);
    }

    unmount() {
        clearInterval(this.timer);
        this.timer = null;
        // The menu is parented to <body>, so closing the panel would otherwise
        // leave it floating over the canvas.
        this.closeMenu();
    }

    // ── state plumbing ──

    save() {
        writeState(this.graph, this.state, this.live);
        commitGraphEdit(this.graph);
    }

    /** Redraw after our own edit. Reconciling first re-applies the canvas order,
     *  so a row never shows where it was dropped and then jumps a poll later. */
    restack() {
        if (this.graph) this.live = reconcile(this.state, graphGroups(this.graph));
        this.render();
    }

    /** Pull the graph in, reconcile, and re-render when anything moved. */
    refresh(force) {
        const graph = activeGraph();
        if (!graph) return;

        const groups = graphGroups(graph);
        const sig = this.signature(graph, groups);
        if (!force && sig === this.sig) return;

        // Never yank the DOM out from under a name being typed or a row being
        // dragged; the next poll after either ends picks the change up.
        const editing =
            this.root.contains(document.activeElement) &&
            document.activeElement?.tagName === "INPUT";
        if (!force && (this.drag || editing)) return;

        // ComfyUI reuses the same LGraph across workflow loads, so its object
        // identity says nothing about whose folders we are holding.
        const scope = this.currentScope(graph);
        if (scope !== this.scope) {
            this.graph = graph;
            this.scope = scope;
            this.state = readState(graph);
        }
        this.live = reconcile(this.state, groups);
        this.render();
        this.sig = sig;
    }

    /** Identifies the graph these folders belong to: workflow, plus subgraph. */
    currentScope(graph) {
        const workflow = app.extensionManager?.workflow?.activeWorkflow;
        return JSON.stringify([workflow?.key ?? workflow?.path ?? "", graph.id ?? "root"]);
    }

    // Everything the list can show, cheaply: group identity and looks, plus the
    // node modes (the eye) and positions (which group a node falls in). Built
    // through JSON rather than string concatenation so no title can forge a
    // separator and hide a change behind an identical signature.
    signature(graph, groups) {
        const parts = [this.currentScope(graph)];
        for (const g of groups) {
            const b = groupBounds(g) ?? [0, 0, 0, 0];
            parts.push([g.id, g.title, g.color ?? "",
                        b[0] | 0, b[1] | 0, b[2] | 0, b[3] | 0]);
        }
        for (const n of graph._nodes ?? []) {
            parts.push([n.id, n.mode, n.pos?.[0] | 0, n.pos?.[1] | 0]);
        }
        return JSON.stringify(parts);
    }

    // ── rendering ──

    render() {
        this.list.textContent = "";
        this.order = [];

        // A group deleted on canvas takes its selection with it.
        const alive = new Set();
        for (const entry of this.state.tree) {
            alive.add(this.entryKey(entry));
            if (entry.kind === "folder") {
                for (const child of entry.children) alive.add(this.entryKey(child));
            }
        }
        for (const k of [...this.selection]) if (!alive.has(k)) this.selection.delete(k);
        if (this.anchor && !alive.has(this.anchor)) this.anchor = null;

        if (!this.state.tree.length) {
            const empty = document.createElement("div");
            empty.className = "sz-gp-empty";
            empty.textContent =
                "No groups in this workflow. Select some nodes and press Ctrl+G " +
                "to make one.";
            this.list.appendChild(empty);
            return;
        }

        this.state.tree.forEach((entry, index) => {
            const next = this.state.tree[index + 1];
            const nextKey = next ? this.entryKey(next) : "";
            if (entry.kind === "folder") {
                this.list.appendChild(this.folderRow(entry, index, nextKey));
                if (!entry.collapsed) {
                    const children = document.createElement("div");
                    children.className = "sz-gp-children";
                    children.dataset.folder = entry.id;
                    entry.children.forEach((child, i) => {
                        const sibling = entry.children[i + 1];
                        children.appendChild(
                            this.groupRow(child, entry.id, i, sibling ? this.entryKey(sibling) : "")
                        );
                    });
                    this.list.appendChild(children);
                }
            } else {
                this.list.appendChild(this.groupRow(entry, "", index, nextKey));
            }
        });
    }

    entryKey(entry) {
        return `${entry.kind}:${entry.id}`;
    }

    /** A row shell with the drag bookkeeping the drop logic reads back off it. */
    makeRow(entry, parentId, index, nextKey) {
        const rowKey = this.entryKey(entry);
        this.order.push(rowKey);

        const row = document.createElement("div");
        row.className = "sz-gp-row";
        row.draggable = true;
        row.dataset.kind = entry.kind;
        row.dataset.id = entry.id;
        row.dataset.key = rowKey;
        row.dataset.parent = parentId;
        row.dataset.index = String(index);
        row.dataset.nextkey = nextKey;
        if (this.selection.has(rowKey)) row.classList.add("is-selected");

        row.addEventListener("dragstart", (e) => {
            // Dragging one of several selected rows moves the whole selection;
            // dragging an unselected one makes it the selection first, so what
            // moves is always what is highlighted.
            if (!this.selection.has(rowKey)) this.setSelection([rowKey]);
            const keys = this.order.filter((k) => this.selection.has(k));
            this.drag = { keys, hasFolder: keys.some((k) => k.startsWith("folder:")) };
            for (const el of this.list.querySelectorAll(".is-selected")) {
                el.classList.add("is-dragging");
            }
            e.dataTransfer.effectAllowed = "move";
            // Firefox refuses to start a drag without payload.
            e.dataTransfer.setData("text/plain", keys.join(" "));
        });

        row.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            // Right-clicking outside the selection retargets it, as everywhere else.
            if (!this.selection.has(rowKey)) this.setSelection([rowKey]);
            this.openMenu(e.clientX, e.clientY);
        });

        return row;
    }

    // ── selection ────────────────────────────────────────────────────────────

    /** Replace the selection, mirror it onto the canvas, and repaint the rows. */
    setSelection(keys, anchor = keys[keys.length - 1] ?? null) {
        this.selection = new Set(keys);
        this.anchor = anchor;
        this.syncCanvasSelection();
        this.paintSelection();
    }

    // Cheaper than a re-render, and it keeps focus and scroll where they were.
    paintSelection() {
        for (const row of this.list.querySelectorAll(".sz-gp-row")) {
            row.classList.toggle("is-selected", this.selection.has(row.dataset.key));
        }
    }

    /**
     * What a click on a row does to the selection: plain replaces, shift takes
     * the range from the anchor, ctrl/cmd toggles one.
     */
    selectFromClick(e, rowKey) {
        if (e.shiftKey && this.anchor && this.anchor !== rowKey) {
            const from = this.order.indexOf(this.anchor);
            const to = this.order.indexOf(rowKey);
            if (from >= 0 && to >= 0) {
                const [lo, hi] = from < to ? [from, to] : [to, from];
                // The anchor stays put, so a second shift-click re-ranges from
                // the same origin instead of walking the selection along.
                this.setSelection(this.order.slice(lo, hi + 1), this.anchor);
                return;
            }
        }
        if (e.ctrlKey || e.metaKey) {
            const keys = new Set(this.selection);
            if (keys.has(rowKey)) keys.delete(rowKey);
            else keys.add(rowKey);
            this.setSelection([...keys], rowKey);
            return;
        }
        this.setSelection([rowKey]);
    }

    /** The selected entries, in visible order. */
    selectedEntries() {
        const byKey = new Map();
        for (const entry of this.state.tree) {
            byKey.set(this.entryKey(entry), entry);
            if (entry.kind === "folder") {
                for (const child of entry.children) byKey.set(this.entryKey(child), child);
            }
        }
        return this.order.filter((k) => this.selection.has(k)).map((k) => byKey.get(k)).filter(Boolean);
    }

    /**
     * The live groups the selection stands for. A selected folder means every
     * group inside it -- that is the only reading under which "fit view" or
     * "delete" on a folder means anything.
     */
    selectedGroups() {
        const groups = [];
        const seen = new Set();
        const add = (id) => {
            const group = this.live.get(id);
            if (group && !seen.has(id)) {
                seen.add(id);
                groups.push(group);
            }
        };
        for (const entry of this.selectedEntries()) {
            if (entry.kind === "folder") for (const child of entry.children) add(child.id);
            else add(entry.id);
        }
        return groups;
    }

    /** Every node the selected groups own, de-duplicated (groups can overlap). */
    selectedNodes(groups = this.selectedGroups()) {
        const nodes = [];
        const seen = new Set();
        for (const group of groups) {
            for (const node of groupNodes(group)) {
                if (seen.has(node.id)) continue;
                seen.add(node.id);
                nodes.push(node);
            }
        }
        return nodes;
    }

    /** Keep the canvas selection showing what the list shows. */
    syncCanvasSelection() {
        const canvas = app.canvas;
        if (!canvas?.selectItems) return;
        const groups = this.selectedGroups();
        canvas.selectItems([...groups, ...this.selectedNodes(groups)]);
        canvas.setDirty(true, true);
    }

    iconButton(html, className, title, onClick) {
        const button = document.createElement("button");
        button.className = `sz-gp-icon ${className}`;
        button.innerHTML = html;
        button.title = title;
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            onClick();
        });
        return button;
    }

    /** An inline rename field. Enter/blur commits, Escape puts the old text back. */
    nameField(value, commit) {
        // `current` tracks the last committed name, not the name at render time:
        // a second edit before the next poll rebuilds the row would otherwise
        // measure itself against a name that no longer exists.
        let current = value;
        const input = document.createElement("input");
        input.className = "sz-gp-name";
        input.value = value;
        input.spellcheck = false;
        // Typing here must not reach the canvas' own key handling, which reads
        // bare letters as shortcuts.
        input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") input.blur();
            else if (e.key === "Escape") {
                input.value = current;
                input.blur();
            }
        });
        // The name field covers most of the row, so it has to get out of the way
        // when the user is building a selection rather than editing a name.
        // preventDefault on mousedown is what stops it taking focus; the click
        // then reaches the row and extends the selection as it would anywhere.
        const modified = (e) => e.shiftKey || e.ctrlKey || e.metaKey;
        input.addEventListener("mousedown", (e) => {
            if (modified(e)) e.preventDefault();
        });
        input.addEventListener("click", (e) => {
            if (!modified(e)) e.stopPropagation();
        });
        // Double-clicking a folder name is renaming it, not collapsing the folder.
        input.addEventListener("dblclick", (e) => e.stopPropagation());
        input.addEventListener("blur", () => {
            const next = input.value.trim();
            if (!next) {
                // An empty name would leave a row with nothing to click; refuse it.
                input.value = current;
                return;
            }
            if (next === current) return;
            current = next;
            commit(next);
        });
        return input;
    }

    groupRow(entry, parentId, index, nextKey) {
        const group = this.live.get(entry.id);
        const row = this.makeRow(entry, parentId, index, nextKey);
        if (!group) return row;

        const stripe = group.color || null;
        if (stripe) {
            row.style.setProperty("--gp-stripe", stripe);
            const fill = tint(stripe, 0.16);
            if (fill) row.style.setProperty("--gp-fill", fill);
        }

        const state = bypassState(group);
        if (state === "bypassed") row.classList.add("is-bypassed");
        row.appendChild(
            this.eyeButton(state, () =>
                // The eye follows the selection when this row is part of one --
                // clicking an eye inside a highlighted block and having a single
                // group flip would read as a bug.
                this.applyBypass(
                    this.selection.has(row.dataset.key) && this.selection.size > 1
                        ? this.selectedGroups()
                        : [group],
                    state !== "bypassed"
                )
            )
        );

        row.appendChild(
            this.colorSwatch(group.color || null, (color) =>
                // Same selection rule as the eye: part of a multi-selection
                // recolours the whole selection, otherwise just this row.
                this.applyColor(
                    this.selection.has(row.dataset.key) && this.selection.size > 1
                        ? this.selectedGroups()
                        : [group],
                    color
                )
            )
        );

        row.appendChild(
            this.nameField(group.title, (name) => {
                group.title = name;
                commitGraphEdit(this.graph);
                this.sig = null; // the title moved; let the next poll settle it
            })
        );

        const count = document.createElement("span");
        count.className = "sz-gp-count";
        count.textContent = String(groupNodes(group).length);
        count.title = "Nodes in this group";
        row.appendChild(count);

        row.addEventListener("click", (e) => {
            this.selectFromClick(e, row.dataset.key);
            // A plain click means "show me this one"; a modifier click is the
            // user building a selection, and yanking the view mid-build is rude.
            if (!e.shiftKey && !e.ctrlKey && !e.metaKey) this.fitTo([group]);
        });
        return row;
    }

    folderRow(entry, index, nextKey) {
        const row = this.makeRow(entry, "", index, nextKey);
        row.classList.add("sz-gp-folder");

        // Empty groups have no say -- a folder of one bypassed group and one
        // empty one is bypassed, not mixed.
        const groups = entry.children.map((c) => this.live.get(c.id)).filter(Boolean);
        const states = groups.map(bypassState).filter((s) => s !== "empty");
        const state = !states.length
            ? "empty"
            : states.every((s) => s === "bypassed")
              ? "bypassed"
              : states.every((s) => s === "live")
                ? "live"
                : "mixed";
        if (state === "bypassed") row.classList.add("is-bypassed");

        const twisty = this.iconButton(ICON.chevron, "sz-gp-twisty", "Expand / collapse", () =>
            this.setCollapsed(entry, !entry.collapsed)
        );
        twisty.classList.toggle("is-open", !entry.collapsed);
        row.appendChild(twisty);

        row.appendChild(
            this.eyeButton(state, () =>
                this.applyBypass(
                    this.selection.has(row.dataset.key) && this.selection.size > 1
                        ? this.selectedGroups()
                        : groups,
                    state !== "bypassed"
                )
            )
        );

        // A folder has no colour of its own -- the swatch shows one only when
        // every group inside agrees, so "no colour" and "mixed colours" both
        // read as empty rather than picking a colour that is only half true.
        const colors = new Set(groups.map((g) => g.color).filter(Boolean));
        row.appendChild(
            this.colorSwatch(colors.size === 1 ? [...colors][0] : null, (color) =>
                this.applyColor(
                    this.selection.has(row.dataset.key) && this.selection.size > 1
                        ? this.selectedGroups()
                        : groups,
                    color
                )
            )
        );

        const folderIcon = document.createElement("span");
        folderIcon.className = "sz-gp-folder-icon";
        folderIcon.innerHTML = ICON.folder;
        row.appendChild(folderIcon);

        row.appendChild(
            this.nameField(entry.name, (name) => {
                entry.name = name;
                this.save();
            })
        );

        const count = document.createElement("span");
        count.className = "sz-gp-count";
        count.textContent = String(entry.children.length);
        count.title = "Groups in this folder";
        row.appendChild(count);

        row.appendChild(
            this.iconButton(ICON.trash, "sz-gp-del", "Delete folder (its groups stay)", () =>
                this.removeFolder(entry)
            )
        );

        // Selecting has to be the plain click, or a folder could never take part
        // in a shift range. Collapsing keeps the twisty, and double-click.
        row.addEventListener("click", (e) => this.selectFromClick(e, row.dataset.key));
        row.addEventListener("dblclick", () => this.setCollapsed(entry, !entry.collapsed));
        return row;
    }

    setCollapsed(folder, collapsed) {
        folder.collapsed = collapsed;
        this.save();
        this.restack();
    }

    eyeButton(state, onClick) {
        const icon =
            state === "bypassed" ? ICON.eyeOff : state === "mixed" ? ICON.eyeMixed : ICON.eye;
        const title =
            state === "empty"
                ? "Nothing inside to bypass"
                : state === "bypassed"
                  ? "Bypassed -- click to switch back on"
                  : state === "mixed"
                    ? "Partly bypassed -- click to bypass the rest"
                    : "Bypass";
        const button = this.iconButton(icon, `sz-gp-eye is-${state}`, title, onClick);
        if (state === "empty") button.disabled = true;
        return button;
    }

    /** A round colour button; click opens the palette popup under it. */
    colorSwatch(color, onPick) {
        const button = document.createElement("button");
        button.className = "sz-gp-swatch" + (color ? "" : " is-empty");
        button.title = "Group colour";
        if (color) button.style.setProperty("--swatch-color", color);
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            this.openColorPicker(button, onPick);
        });
        return button;
    }

    // ── actions ──

    applyBypass(groups, bypass) {
        let touched = false;
        for (const group of groups) {
            if (setGroupBypassed(this.state, group, bypass)) touched = true;
        }
        if (!touched) return;
        this.save();
        this.sig = null;
        this.restack();
    }

    applyColor(groups, color) {
        if (!groups.length) return;
        // Empty string is "reset to default": clearing the property lets the
        // group fall back to whatever litegraph would give a fresh one, rather
        // than locking it to a specific hex forever.
        for (const group of groups) group.color = color || undefined;
        commitGraphEdit(this.graph);
        this.sig = null;
        this.restack();
    }

    /** Frame these groups on canvas -- the union of their bounds, nothing else. */
    fitTo(groups) {
        const canvas = app.canvas;
        if (!canvas || !groups.length) return;

        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const group of groups) {
            const b = groupBounds(group);
            if (!b) continue;
            x0 = Math.min(x0, b[0]);
            y0 = Math.min(y0, b[1]);
            x1 = Math.max(x1, b[0] + b[2]);
            y1 = Math.max(y1, b[1] + b[3]);
        }
        if (!Number.isFinite(x0)) return;

        canvas.animateToBounds?.([x0, y0, x1 - x0, y1 - y0]);
        canvas.setDirty(true, true);
    }

    /** Delete the groups and everything in them. */
    async deleteSelected() {
        const entries = this.selectedEntries();
        const groups = this.selectedGroups();
        const nodes = this.selectedNodes(groups);
        const folders = entries.filter((e) => e.kind === "folder");
        if (!groups.length && !folders.length) return;

        const canvas = app.canvas;
        if (groups.length && !canvas?.deleteSelected) return;

        // Undo covers this, but a mis-click here can take a whole workflow's
        // worth of nodes with it -- worth one question.
        const what = [
            groups.length ? `${groups.length} group${groups.length > 1 ? "s" : ""}` : null,
            nodes.length ? `${nodes.length} node${nodes.length > 1 ? "s" : ""}` : null,
        ].filter(Boolean).join(" and ");
        const message = what
            ? `Delete ${what} from the canvas?`
            : `Delete ${folders.length} folder${folders.length > 1 ? "s" : ""}?`;
        if (!(await confirmAction("Delete groups", message))) return;

        if (groups.length) {
            // deleteSelected does the rest properly: it bridges each deleted
            // node's links, honours block_delete, and brackets the lot in the
            // graph's before/after change events.
            canvas.selectItems([...groups, ...nodes]);
            canvas.deleteSelected();
        }
        // A selected folder goes with its contents; its rows are gone either way.
        for (const folder of folders) {
            const at = this.state.tree.indexOf(folder);
            if (at >= 0) this.state.tree.splice(at, 1);
        }

        this.selection.clear();
        this.anchor = null;
        this.sig = null;
        // Reconcile before saving, so the dead groups are gone from `live` and
        // writeState drops their bypass-restore entries with them.
        if (this.graph) this.live = reconcile(this.state, graphGroups(this.graph));
        this.save();
        this.render();
    }

    /**
     * Copy the selected groups and their nodes to litegraph's clipboard -- the
     * same one Ctrl+C/Ctrl+V use, so a copy here pastes onto the canvas and
     * vice versa. The groups have to be handed over with their nodes: litegraph
     * serializes a group as a rectangle and would otherwise copy empty frames.
     */
    copySelection() {
        const canvas = app.canvas;
        const groups = this.selectedGroups();
        if (!canvas?.copyToClipboard || !groups.length) return;
        const nodes = this.selectedNodes(groups);
        canvas.copyToClipboard([...groups, ...nodes]);
        toast("success", "Copy groups",
              `${groups.length} group${groups.length > 1 ? "s" : ""}, ` +
              `${nodes.length} node${nodes.length === 1 ? "" : "s"} copied.`);
    }

    /** Paste into the middle of the view -- the panel has no canvas position
     *  of its own, and the last place the mouse crossed the canvas is a worse
     *  guess than "where you are looking". */
    pasteClipboard() {
        const canvas = app.canvas;
        const graph = activeGraph();
        if (!canvas?.pasteFromClipboard || !graph || !clipboardHasItems()) return;

        const before = new Set(graphGroups(graph).map((g) => key(g.id)));
        const area = canvas.ds?.visible_area;
        const position = area ? [area[0] + area[2] / 2, area[1] + area[3] / 2] : undefined;
        canvas.pasteFromClipboard(position ? { position } : {});
        canvas.setDirty(true, true);
        commitGraphEdit(graph);

        this.sig = null;
        this.refresh(true);

        // Paste leaves the new items selected on canvas; match that in the list
        // rather than leaving the old rows highlighted next to a different
        // canvas selection.
        const fresh = graphGroups(graph)
            .map((g) => key(g.id))
            .filter((id) => !before.has(id))
            .map((id) => `group:${id}`);
        if (fresh.length) this.setSelection(fresh);
    }

    /** Put the selected groups into a new folder. Canvas order applies inside
     *  it just as it does at the root, so nothing has to be ordered here. */
    groupIntoFolder() {
        const groups = this.selectedEntries().filter((e) => e.kind === "group");
        if (!groups.length) return;

        for (const entry of groups) this.detach(entry.kind, entry.id);
        this.newFolder(groups.map((e) => ({ kind: "group", id: e.id })));
    }

    /** Add a folder at the top and put the cursor in its name. */
    newFolder(children = []) {
        const folder = {
            kind: "folder",
            id: newFolderId(),
            name: "New folder",
            collapsed: false,
            children,
        };
        this.state.tree.unshift(folder);
        this.save();
        this.restack();
        // Straight into renaming it -- an unnamed folder is the only thing the
        // user can want to do next.
        this.setSelection([this.entryKey(folder)]);
        this.focusName(folder);
    }

    /** Drop the cursor into a row's name field, ready to type over it. */
    focusName(entry) {
        const input = this.list.querySelector(
            `.sz-gp-row[data-key="${this.entryKey(entry)}"] .sz-gp-name`
        );
        input?.focus();
        input?.select();
    }

    // ── context menu ─────────────────────────────────────────────────────────

    closeMenu() {
        this.menuCleanup?.();
        this.menuCleanup = null;
        this.menu?.remove();
        this.menu = null;
    }

    openMenu(clientX, clientY) {
        this.closeMenu();

        const groups = this.selectedGroups();
        const entries = this.selectedEntries();
        const withNodes = groups.filter((g) => groupNodes(g).length);
        const allBypassed =
            withNodes.length > 0 && withNodes.every((g) => bypassState(g) === "bypassed");
        const plural = groups.length > 1 ? "s" : "";

        const items = [
            {
                label: allBypassed ? `Activate group${plural}` : `Bypass group${plural}`,
                icon: allBypassed ? ICON.eye : ICON.eyeOff,
                enabled: withNodes.length > 0,
                run: () => this.applyBypass(groups, !allBypassed),
            },
            {
                label: "Group into folder",
                icon: ICON.folderPlus,
                enabled: entries.some((e) => e.kind === "group"),
                run: () => this.groupIntoFolder(),
            },
            {
                label: "Fit view",
                icon: ICON.fit,
                enabled: groups.length > 0,
                run: () => this.fitTo(groups),
            },
            { separator: true },
            {
                label: `Copy group${plural}`,
                icon: ICON.copy,
                enabled: groups.length > 0,
                run: () => this.copySelection(),
            },
            {
                label: "Paste",
                icon: ICON.paste,
                enabled: clipboardHasItems(),
                run: () => this.pasteClipboard(),
            },
            { separator: true },
            {
                label: "Delete",
                icon: ICON.trash,
                danger: true,
                enabled: groups.length > 0 || entries.some((e) => e.kind === "folder"),
                run: () => this.deleteSelected(),
            },
        ];

        const menu = document.createElement("div");
        menu.className = "sz-gp-menu";
        for (const item of items) {
            if (item.separator) {
                menu.appendChild(document.createElement("hr"));
                continue;
            }
            const button = document.createElement("button");
            button.className = "sz-gp-menu-item" + (item.danger ? " is-danger" : "");
            button.innerHTML = `<span class="sz-gp-menu-icon">${item.icon}</span>`;
            button.appendChild(document.createTextNode(item.label));
            button.disabled = !item.enabled;
            button.addEventListener("click", () => {
                this.closeMenu();
                // Delete waits on a confirm dialog, so some of these are async.
                Promise.resolve(item.run()).catch((err) =>
                    toast("error", item.label, String(err?.message ?? err), 8000)
                );
            });
            menu.appendChild(button);
        }

        // On body, not in the panel: the panel clips its own overflow, and a
        // menu opened on the last row would be cut in half.
        this.placeMenu(menu, clientX, clientY);
    }

    /**
     * A palette popup anchored under a colour swatch: the standard canvas
     * group-colour palette, plus a native picker for anything else. Selecting
     * a swatch commits and closes; dragging the custom picker previews live
     * and commits on release, so the popup only closes when the user is done.
     */
    openColorPicker(anchor, onPick) {
        this.closeMenu();

        const menu = document.createElement("div");
        menu.className = "sz-gp-menu sz-gp-colormenu";

        const grid = document.createElement("div");
        grid.className = "sz-gp-color-grid";
        for (const { name, value } of GROUP_COLORS) {
            const swatch = document.createElement("button");
            swatch.className = "sz-gp-color-opt";
            swatch.title = name;
            swatch.style.setProperty("--swatch-color", value);
            swatch.addEventListener("click", () => {
                this.closeMenu();
                onPick(value);
            });
            grid.appendChild(swatch);
        }
        const clear = document.createElement("button");
        clear.className = "sz-gp-color-opt is-empty";
        clear.title = "Default (no colour)";
        clear.addEventListener("click", () => {
            this.closeMenu();
            onPick("");
        });
        grid.appendChild(clear);
        menu.appendChild(grid);

        menu.appendChild(document.createElement("hr"));

        const custom = document.createElement("label");
        custom.className = "sz-gp-color-custom";
        custom.appendChild(document.createTextNode("Custom"));
        const input = document.createElement("input");
        input.type = "color";
        input.value = expandHex(anchor.style.getPropertyValue("--swatch-color")) || "#888888";
        // Live preview while dragging the picker; the popup only closes once
        // the user commits (releasing the picker fires "change") or clicks
        // elsewhere, same as the palette swatches above.
        input.addEventListener("input", () => onPick(input.value));
        input.addEventListener("change", () => this.closeMenu());
        custom.appendChild(input);
        menu.appendChild(custom);

        const rect = anchor.getBoundingClientRect();
        this.placeMenu(menu, rect.left, rect.bottom + 4);
    }

    /** Append a floating menu to <body>, keep it inside the viewport, and wire
     *  up the dismiss-on-anything-else handling every popup here shares. */
    placeMenu(menu, x, y) {
        // Place it at the point before it is measurable, so it never flashes
        // at the origin, then pull it back inside the viewport now that it
        // has a size.
        menu.style.left = `${x}px`;
        menu.style.top = `${y}px`;
        document.body.appendChild(menu);
        this.menu = menu;

        const { width, height } = menu.getBoundingClientRect();
        menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - width - 4))}px`;
        menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - height - 4))}px`;

        // Anything that moves the page out from under the menu dismisses it.
        const dismiss = (e) => {
            if (e?.type === "keydown" && e.key !== "Escape") return;
            if (e?.type === "pointerdown" && menu.contains(e.target)) return;
            this.closeMenu();
        };
        window.addEventListener("pointerdown", dismiss, true);
        window.addEventListener("keydown", dismiss, true);
        window.addEventListener("blur", dismiss);
        window.addEventListener("resize", dismiss);
        document.addEventListener("scroll", dismiss, true);
        // Torn down by closeMenu, whoever calls it -- a dismissed menu must not
        // leave listeners watching for a menu that is already gone.
        this.menuCleanup = () => {
            window.removeEventListener("pointerdown", dismiss, true);
            window.removeEventListener("keydown", dismiss, true);
            window.removeEventListener("blur", dismiss);
            window.removeEventListener("resize", dismiss);
            document.removeEventListener("scroll", dismiss, true);
        };
    }

    removeFolder(folder) {
        const index = this.state.tree.indexOf(folder);
        if (index < 0) return;
        // The groups inside are real; only the folder goes. They fall back to
        // the root, in place of the folder.
        this.state.tree.splice(index, 1, ...folder.children);
        this.save();
        this.restack();
    }

    // ── drag and drop ──

    clearDropHint() {
        for (const el of this.root.querySelectorAll(".drop-before, .drop-after, .drop-into, .drop-end")) {
            el.classList.remove("drop-before", "drop-after", "drop-into", "drop-end");
        }
    }

    endDrag() {
        this.drag = null;
        this.clearDropHint();
        for (const el of this.root.querySelectorAll(".is-dragging")) {
            el.classList.remove("is-dragging");
        }
    }

    /** The folder row that owns this row -- itself, or the one it sits under. */
    owningFolderRow(row) {
        if (!row) return null;
        if (row.dataset.kind === "folder") return row;
        if (!row.dataset.parent) return null;
        return this.list.querySelector(`.sz-gp-row[data-key="folder:${row.dataset.parent}"]`);
    }

    /**
     * Where a drop at this pointer would land.
     *
     * Group rows are ordered by the canvas, so dragging one asks a single
     * question -- which folder, if any -- and a "between these two rows" hint
     * would promise an order the next render would take away. Folders are
     * ordered by hand, so those keep before/after.
     *
     * The position is an insertion *before* another row rather than an index:
     * indices shift once the dragged rows are pulled out of the tree, keys do not.
     *
     * @returns {{folder: string, before: string, hint: [Element, string]}}
     *          folder: "" for the root; before: "" to append.
     */
    dropTarget(e) {
        const row = e.target.closest?.(".sz-gp-row");
        const toRoot = { folder: "", before: "", hint: [this.tail, "end"] };

        // One folder among the dragged rows is enough to rule out "into a
        // folder" for the whole move; folders only ever sit at the root.
        if (this.drag?.hasFolder) {
            const anchor = this.owningFolderRow(row);
            if (!anchor) return toRoot;
            const rect = anchor.getBoundingClientRect();
            // Dropped on a group inside a folder, the folder row itself is the
            // anchor and "after it" is the only reading that makes sense.
            if (anchor === row && e.clientY < rect.top + rect.height / 2) {
                return { folder: "", before: anchor.dataset.key, hint: [anchor, "before"] };
            }
            return { folder: "", before: anchor.dataset.nextkey, hint: [anchor, "after"] };
        }

        const folderRow =
            this.owningFolderRow(row) ??
            // The empty strip under a folder's children, so an empty folder is
            // still a target.
            this.owningFolderRow(e.target.closest?.(".sz-gp-children")?.previousElementSibling);
        if (folderRow) {
            return { folder: folderRow.dataset.id, before: "", hint: [folderRow, "into"] };
        }
        return toRoot;
    }

    onDragOver(e) {
        if (!this.drag) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const { hint } = this.dropTarget(e);
        this.clearDropHint();
        const [el, where] = hint;
        if (el instanceof Element) el.classList.add(`drop-${where}`);
    }

    onDrop(e) {
        if (!this.drag) return;
        e.preventDefault();
        const { folder, before } = this.dropTarget(e);
        const drag = this.drag;
        this.endDrag();

        // "Insert before yourself" is where you already are. Without this a row
        // dropped back on its own edge would detach, fail to find its own key in
        // the list it just left, and get appended to the end.
        if (drag.keys.includes(before)) return;

        // Detach everything first: pulling rows out one at a time while also
        // inserting would move the insertion point around under us.
        const moving = drag.keys
            .map((k) => {
                const [kind, ...rest] = k.split(":");
                return this.detach(kind, rest.join(":"));
            })
            .filter(Boolean);
        if (!moving.length) return;

        const target = folder
            ? this.state.tree.find((x) => x.kind === "folder" && x.id === folder)?.children
            : this.state.tree;
        if (!target) {
            // The folder vanished mid-drag; put them back where they can be seen.
            this.state.tree.push(...moving);
        } else {
            const at = before ? target.findIndex((x) => this.entryKey(x) === before) : -1;
            if (at < 0) target.push(...moving);
            else target.splice(at, 0, ...moving);
        }

        this.save();
        this.restack();
    }

    /** Pull an entry out of wherever it currently sits. */
    detach(kind, id) {
        const drop = (list) => {
            const at = list.findIndex((x) => x.kind === kind && x.id === id);
            return at < 0 ? null : list.splice(at, 1)[0];
        };
        const found = drop(this.state.tree);
        if (found) return found;
        for (const entry of this.state.tree) {
            if (entry.kind !== "folder") continue;
            const child = drop(entry.children);
            if (child) return child;
        }
        return null;
    }
}

// ── registration ─────────────────────────────────────────────────────────────

// ── the canvas button bar ────────────────────────────────────────────────────
//
// ComfyUI's lower-right canvas bar (fit view, zoom, minimap, links) has no
// extension API: its buttons are hard-wired in the frontend. So the button is
// placed beside the minimap's, copying its classes so it looks like one of
// them, and put back whenever the bar is rebuilt (focus mode, a frontend
// re-render). The bar is found by the minimap button's test id, the one stable
// handle it has; if that ever goes, the command below still opens the panel.

const OPEN_KEY = "szGroupPanel.open";
const SIZE_KEY = "szGroupPanel.size";
const MINIMAP_SEL = '[data-testid="toggle-minimap-button"]';
const GAP = 8;               // between the bar and the panel above it

let panel = null;
let float = null;
let barBtn = null;
let placeTimer = null;

function readJSON(k, fallback) {
    try { const v = JSON.parse(localStorage.getItem(k)); return v ?? fallback; }
    catch { return fallback; }
}
function writeJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ }
}

function canvasBar() {
    return document.querySelector(MINIMAP_SEL)?.parentElement ?? null;
}

function isOpen() {
    return !!float?.classList.contains("open");
}

/** Pin the panel's bottom-right corner just above the bar's top-right one. */
function place() {
    if (!isOpen()) return;
    const r = canvasBar()?.getBoundingClientRect();
    const right = r && r.width ? Math.max(4, innerWidth - r.right) : 16;
    const bottom = r && r.height ? Math.max(4, innerHeight - r.top + GAP) : 72;
    float.style.right = `${right}px`;
    float.style.bottom = `${bottom}px`;
}

function ensureFloat() {
    if (float) return float;
    injectStyles();
    float = document.createElement("div");
    float.className = "sz-gp-float";
    const size = readJSON(SIZE_KEY, null);
    if (size?.w) float.style.width = `${size.w}px`;
    if (size?.h) float.style.height = `${size.h}px`;

    const grip = document.createElement("div");
    grip.className = "sz-gp-grip";
    grip.title = "Drag to resize";
    grip.addEventListener("pointerdown", (e) => startResize(e));
    float.appendChild(grip);

    // The canvas listens on window for wheel and keys; a list scrolled or a
    // name typed in here is not a zoom or a hotkey.
    float.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
    float.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && document.activeElement?.tagName !== "INPUT") setOpen(false);
        e.stopPropagation();
    });
    document.body.appendChild(float);
    return float;
}

/** Resizing pulls the top-left corner: the box is pinned at its bottom-right. */
function startResize(e) {
    e.preventDefault();
    const r = float.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, sw = r.width, sh = r.height;
    const move = (ev) => {
        float.style.width = `${Math.max(240, sw + (sx - ev.clientX))}px`;
        float.style.height = `${Math.max(180, sh + (sy - ev.clientY))}px`;
    };
    const up = () => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        const fr = float.getBoundingClientRect();
        writeJSON(SIZE_KEY, { w: Math.round(fr.width), h: Math.round(fr.height) });
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
}

function setOpen(open) {
    ensureFloat();
    float.classList.toggle("open", !!open);
    writeJSON(OPEN_KEY, !!open);
    if (open) {
        panel ??= new GroupPanel();
        panel.mount(float);
        place();
        // The bar moves when a bottom panel opens or the window resizes; follow it.
        placeTimer ??= setInterval(place, 250);
    } else {
        panel?.unmount();
        clearInterval(placeTimer);
        placeTimer = null;
    }
    syncBarButton();
}

function syncBarButton() {
    if (!barBtn) return;
    const open = isOpen();
    barBtn.classList.toggle("sz-gp-on", open);
    barBtn.setAttribute("aria-pressed", String(open));
    const label = open ? "Hide Groups panel" : "Show Groups panel";
    barBtn.setAttribute("aria-label", label);
    barBtn.title = label;
}

/** Put the button beside the minimap's, if the bar is there and lacks it. */
function ensureBarButton() {
    const minimap = document.querySelector(MINIMAP_SEL);
    if (!minimap) return;
    if (barBtn && barBtn.parentElement === minimap.parentElement) return;
    barBtn = document.createElement("button");
    barBtn.type = "button";
    // Same look as its neighbours; theirs carry the size and hover styling.
    barBtn.className = `${minimap.className} sz-gp-barbtn`;
    barBtn.setAttribute("style", minimap.getAttribute("style") || "");
    barBtn.dataset.testid = "sz-groups-button";
    barBtn.innerHTML = BAR_ICON;
    barBtn.addEventListener("click", () => setOpen(!isOpen()));
    minimap.after(barBtn);
    syncBarButton();
}

app.registerExtension({
    name: "sztoolset.GroupPanel",
    commands: [
        {
            id: "sztoolset.groups.toggle",
            label: "Spaces: Toggle Groups panel",
            icon: "pi pi-objects-column",
            function: () => setOpen(!isOpen()),
        },
    ],
    setup() {
        // Checked once a second: the bar can be rebuilt at any time, and nothing
        // announces it. One querySelector is all a tick costs.
        ensureBarButton();
        setInterval(ensureBarButton, 1000);
        addEventListener("resize", place);
        if (readJSON(OPEN_KEY, false)) setOpen(true);
    },
});
