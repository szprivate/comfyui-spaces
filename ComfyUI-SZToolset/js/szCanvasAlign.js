// Spaces Canvas: align & distribute selected nodes (Houdini-style gesture).
//
//   Hold the bound "align" key and drag the mouse over the canvas to lay out the
//   currently selected nodes so they no longer overlap:
//     * drag mostly HORIZONTAL -> align tops, distribute left-to-right
//     * drag mostly VERTICAL   -> align left edges, stack top-to-bottom
//   The axis follows the dominant drag direction and can flip mid-drag; the
//   ordering/anchor are taken from a snapshot captured when the drag starts, so
//   the result stays stable no matter how you wiggle the mouse. Nodes ANIMATE
//   into place (ease-out tween, configurable; 0 = instant snap).
//
//   ORDER: nodes are laid out in the order you SELECTED them (click one, then
//   shift/ctrl-click the rest). Nodes that joined the selection together (one
//   box-select) keep their on-screen order among themselves.
//
// GRID: a second command ("Spaces Canvas: Arrange selected nodes in a grid",
// also in the canvas / node right-click menu and the selection toolbox) packs
// the selection into a tidy grid of rows and columns, in the same order.
//
// NODES 2.0: works with the classic canvas and with Vue nodes. With Vue nodes
// the nodes are DOM elements laid over the <canvas>, so a press that starts on a
// node never reaches the canvas element. The gesture therefore listens on the
// window (capture phase) for presses inside the graph area, and node sizes are
// measured from the DOM, which can be larger than node.size.
//
// KEYBINDING: this registers ComfyUI commands with NO default key, so they never
// collide. Assign keys in Settings > Keybindings (search "Spaces Canvas").
// ComfyUI fires the align command on the bound keydown, which ARMS the gesture;
// it disarms on the next non-modifier keyup (or window blur). Working with
// ComfyUI's dispatch this way -- instead of racing it for the raw key -- is also
// why keys that ComfyUI consumes work reliably.
//
// This is a pure canvas gesture -- no node is involved. It hooks the shared
// LiteGraph canvas that ComfyUI exposes at app.canvas, using only read APIs
// (selectedItems / selected_nodes, convertEventToCanvasOffset) plus node.pos
// writes.
import { app } from "../../scripts/app.js";

const GAP = 24;            // graph-space gap between neighbours
const AXIS_THRESHOLD = 6;  // min drag distance (graph px) before an axis is chosen
const DEFAULT_DURATION_MS = 180;
const ARM_GRACE_MS = 6000; // safety: auto-disarm if a keyup is ever missed

const COMMAND_ID = "sztoolset.canvas.alignSelected";
const GRID_COMMAND_ID = "sztoolset.canvas.gridSelected";
const SETTING_ID = "sztoolset.CanvasTools.align";
const DURATION_SETTING_ID = "sztoolset.CanvasTools.alignDuration";

// Read live each time so the ComfyUI settings toggles take effect without a reload.
function isEnabled() {
    const v = app.ui?.settings?.getSettingValue?.(SETTING_ID);
    return v === undefined ? true : v;
}
function animDurationMs() {
    const v = app.ui?.settings?.getSettingValue?.(DURATION_SETTING_ID);
    return typeof v === "number" && v >= 0 ? v : DEFAULT_DURATION_MS;
}

const titleHeight = () => window.LiteGraph?.NODE_TITLE_HEIGHT ?? 30;

// --- arming (driven by the bound command; disarmed on non-modifier keyup) ---
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "OS", "AltGraph"]);
let armed = false;
let disarmTimer = null;
function arm() {
    if (!isEnabled()) return;
    syncSelectionOrder();
    armed = true;
    if (disarmTimer) clearTimeout(disarmTimer);
    disarmTimer = setTimeout(() => (armed = false), ARM_GRACE_MS);
}
function disarm() {
    armed = false;
    if (disarmTimer) {
        clearTimeout(disarmTimer);
        disarmTimer = null;
    }
}

// --- selection, ordered by when each node joined it -------------------------
function isNode(item) {
    const LGraphNode = window.LiteGraph?.LGraphNode;
    if (LGraphNode && item instanceof LGraphNode) return true;
    // Fallback for builds that don't expose the class: nodes carry inputs/outputs
    // next to pos/size; groups and reroutes don't.
    return !!(item && item.pos && item.size && ("inputs" in item || "outputs" in item));
}

function currentSelection() {
    const canvas = app.canvas;
    if (!canvas) return [];
    // selectedItems is a Set (insertion order). The deprecated selected_nodes is
    // keyed by id, so it comes back in ascending-id order -- fallback only.
    const items = canvas.selectedItems;
    const list = items && typeof items[Symbol.iterator] === "function"
        ? [...items]
        : Object.values(canvas.selected_nodes || {});
    return list.filter(isNode);
}

// Selection history: node -> batch number. Nodes that join the selection get the
// next batch number; nodes joining at the same moment (a box-select) share one
// and are ordered by position among themselves.
const selOrder = new Map();
let batchCounter = 0;
function syncSelectionOrder() {
    const nodes = currentSelection();
    const live = new Set(nodes);
    for (const n of [...selOrder.keys()]) if (!live.has(n)) selOrder.delete(n);
    let added = false;
    for (const n of nodes) {
        if (selOrder.has(n)) continue;
        if (!added) {
            batchCounter++;
            added = true;
        }
        selOrder.set(n, batchCounter);
    }
    return nodes;
}

// --- geometry ---------------------------------------------------------------
function vueNodeElement(node) {
    try {
        return document.querySelector(`[data-node-id="${CSS.escape(String(node.id))}"]`);
    } catch {
        return null;
    }
}

// The node's VISUAL box in graph space (title bar included), plus the offset
// from the box's top-left to node.pos, so a box position converts back into a
// node.pos write: { left, top, w, h, ox, oy }.
function nodeBox(node) {
    const x = node.pos[0];
    const y = node.pos[1];
    const th = titleHeight();
    const el = vueNodeElement(node);
    if (el && el.getClientRects().length) {
        // Nodes 2.0: the DOM element is the truth (it can outgrow node.size).
        // Its top edge is the title bar, one title height above node.pos.
        const r = el.getBoundingClientRect();
        const scale = app.canvas?.ds?.scale || 1;
        if (r.width > 0 && r.height > 0) {
            return { left: x, top: y - th, w: r.width / scale, h: r.height / scale, ox: 0, oy: th };
        }
    }
    const b = typeof node.getBounding === "function" ? node.getBounding() : null;
    if (b && b[2] > 0 && b[3] > 0) {
        return { left: b[0], top: b[1], w: b[2], h: b[3], ox: x - b[0], oy: y - b[1] };
    }
    const size = node.renderingSize || node.size;
    return { left: x, top: y - th, w: size[0], h: size[1] + th, ox: 0, oy: th };
}

function snapshotOf(nodes) {
    return nodes.map((n) => ({ node: n, batch: selOrder.get(n) ?? Infinity, ...nodeBox(n) }));
}

// Selection order first; within one batch, by on-screen position.
const bySelection = (key) => (a, b) => (a.batch - b.batch) || key(a, b);
const byX = (a, b) => (a.left - b.left) || (a.top - b.top);
const byY = (a, b) => (a.top - b.top) || (a.left - b.left);

const place = (s, left, top) => ({ node: s.node, x: left + s.ox, y: top + s.oy });

// Target positions for a row / column, from a start-of-drag snapshot. Pure, so
// the same axis always yields the same targets regardless of where the nodes
// currently sit mid-tween.
function computeTargets(snapshot, axis) {
    const left = Math.min(...snapshot.map((s) => s.left));
    const top = Math.min(...snapshot.map((s) => s.top));
    const out = [];
    if (axis === "h") {
        let x = left;
        for (const s of [...snapshot].sort(bySelection(byX))) {
            out.push(place(s, x, top));
            x += s.w + GAP;
        }
    } else {
        let y = top;
        for (const s of [...snapshot].sort(bySelection(byY))) {
            out.push(place(s, left, y));
            y += s.h + GAP;
        }
    }
    return out;
}

// Targets for a grid: row-major in selection order, columns as wide as their
// widest node, rows as tall as their tallest, anchored at the selection's
// top-left. Column count aims for a roughly square overall footprint.
function computeGridTargets(snapshot) {
    const items = [...snapshot].sort(bySelection(byY));
    const n = items.length;
    const avgW = items.reduce((a, s) => a + s.w, 0) / n;
    const avgH = items.reduce((a, s) => a + s.h, 0) / n;
    const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * (avgH + GAP)) / (avgW + GAP)))));
    const rows = Math.ceil(n / cols);
    const colW = new Array(cols).fill(0);
    const rowH = new Array(rows).fill(0);
    items.forEach((s, i) => {
        colW[i % cols] = Math.max(colW[i % cols], s.w);
        rowH[Math.floor(i / cols)] = Math.max(rowH[Math.floor(i / cols)], s.h);
    });
    const left = Math.min(...snapshot.map((s) => s.left));
    const top = Math.min(...snapshot.map((s) => s.top));
    const colX = [left];
    for (let c = 1; c < cols; c++) colX[c] = colX[c - 1] + colW[c - 1] + GAP;
    const rowY = [top];
    for (let r = 1; r < rows; r++) rowY[r] = rowY[r - 1] + rowH[r - 1] + GAP;
    return items.map((s, i) => place(s, colX[i % cols], rowY[Math.floor(i / cols)]));
}

// --- tween machinery (module-level; one tween at a time) -------------------
let tween = null;         // { entries:[{node,fx,fy,tx,ty}], start, dur }
let raf = null;
let settleCallback = null; // fired once the current tween reaches its target

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

// Whole-array assignment goes through the node's position setter, which is what
// commits the move to the Nodes 2.0 layout store on every frontend version.
function setNodePos(node, x, y) {
    node.pos = [x, y];
}

function fireSettle() {
    if (!settleCallback) return;
    const cb = settleCallback;
    settleCallback = null;
    cb();
}

function tick(now) {
    raf = null;
    if (!tween) return;
    const t = Math.min(1, (now - tween.start) / tween.dur);
    const e = easeOutCubic(t);
    for (const it of tween.entries) {
        setNodePos(it.node, it.fx + (it.tx - it.fx) * e, it.fy + (it.ty - it.fy) * e);
    }
    app.canvas?.setDirty(true, true);
    if (t < 1) {
        raf = requestAnimationFrame(tick);
    } else {
        tween = null;
        fireSettle();
    }
}

// Ease the given targets in from each node's *current* position over `duration`
// ms. Retargeting mid-flight (axis flip) just starts a fresh tween from where
// the nodes are now. duration <= 0 applies the targets instantly.
function startTween(targets, duration) {
    if (duration <= 0) {
        for (const t of targets) setNodePos(t.node, t.x, t.y);
        tween = null;
        app.canvas?.setDirty(true, true);
        fireSettle();
        return;
    }
    tween = {
        entries: targets.map((t) => ({ node: t.node, fx: t.node.pos[0], fy: t.node.pos[1], tx: t.x, ty: t.y })),
        start: performance.now(),
        dur: duration,
    };
    if (!raf) raf = requestAnimationFrame(tick);
}

// Run fn once the current tween (if any) has settled -- one undo step per action.
function whenSettled(fn) {
    if (tween) settleCallback = fn;
    else fn();
}

function finishChange() {
    app.graph?.afterChange?.();
    app.canvas?.setDirty(true, true);
}

// --- grid command -------------------------------------------------------------
function arrangeGrid() {
    const nodes = syncSelectionOrder();
    if (nodes.length < 2) return;
    app.graph?.beforeChange?.();
    startTween(computeGridTargets(snapshotOf(nodes)), animDurationMs());
    whenSettled(finishChange);
}

const gridMenuItem = () => ({ content: "Arrange selected nodes in grid", callback: arrangeGrid });

app.registerExtension({
    name: "sztoolset.CanvasAlign",
    commands: [
        {
            id: COMMAND_ID,
            label: "Spaces Canvas: Align / distribute selected nodes (hold + drag)",
            function: arm,
        },
        {
            id: GRID_COMMAND_ID,
            label: "Spaces Canvas: Arrange selected nodes in a grid",
            icon: "pi pi-th-large",
            tooltip: "Arrange selected nodes in a grid",
            function: arrangeGrid,
        },
    ],
    getCanvasMenuItems() {
        return currentSelection().length > 1 ? [null, gridMenuItem()] : [];
    },
    getNodeMenuItems() {
        return currentSelection().length > 1 ? [null, gridMenuItem()] : [];
    },
    getSelectionToolboxCommands() {
        return currentSelection().length > 1 ? [GRID_COMMAND_ID] : [];
    },
    setup() {
        const canvasEl = app.canvas?.canvas;
        if (!canvasEl) return;
        // The graph area: the canvas and, with Nodes 2.0, the DOM node layer
        // that sits over it in the same container.
        const graphArea = canvasEl.parentElement || canvasEl;

        // Track selection order as it happens. onSelectionChange covers clicks
        // on both renderers; the pointerup/keyup syncs catch anything it misses.
        const prevSel = app.canvas.onSelectionChange;
        app.canvas.onSelectionChange = function (...args) {
            try { syncSelectionOrder(); } catch (err) { console.warn("[Spaces align] selection sync", err); }
            return prevSel?.apply(this, args);
        };
        const lateSync = () => requestAnimationFrame(() => syncSelectionOrder());
        window.addEventListener("pointerup", lateSync, true);
        window.addEventListener("keyup", lateSync, true);

        // Disarm on release of any non-modifier key (capture phase, so ComfyUI's
        // own key handling can't pre-empt it), and whenever the window loses focus.
        window.addEventListener("keyup", (e) => { if (!MODIFIER_KEYS.has(e.key)) disarm(); }, true);
        window.addEventListener("blur", disarm);

        let drag = null; // { start:[x,y], snapshot:[...], axis:null|'h'|'v' }

        const onMove = (e) => {
            if (!drag) return;
            const p = app.canvas.convertEventToCanvasOffset(e);
            const dx = p[0] - drag.start[0];
            const dy = p[1] - drag.start[1];
            if (Math.abs(dx) < AXIS_THRESHOLD && Math.abs(dy) < AXIS_THRESHOLD) return;
            const axis = Math.abs(dx) >= Math.abs(dy) ? "h" : "v";
            // Only (re)start a tween when the chosen axis actually changes -- the
            // targets for a given axis are fixed, so there's nothing to redo otherwise.
            if (axis !== drag.axis) {
                drag.axis = axis;
                startTween(computeTargets(drag.snapshot, axis), animDurationMs());
            }
            e.preventDefault();
            e.stopImmediatePropagation();
        };

        const endDrag = (e) => {
            if (!drag) return;
            drag = null;
            window.removeEventListener("pointermove", onMove, true);
            window.removeEventListener("pointerup", endDrag, true);
            // Register the whole gesture as a single undo step, once the nodes
            // have settled (the tween may outlive pointerup on a fast release).
            whenSettled(finishChange);
            e.preventDefault();
            e.stopImmediatePropagation();
        };

        // Window capture phase, so we run before LiteGraph's and the Vue nodes'
        // own pointer handling and can suppress box-select / node-drag while the
        // gesture is armed -- wherever in the graph area the press starts.
        window.addEventListener(
            "pointerdown",
            (e) => {
                if (!armed || e.button !== 0 || !isEnabled()) return;
                if (!(e.target instanceof Node) || !graphArea.contains(e.target)) return;
                const nodes = syncSelectionOrder();
                if (nodes.length < 2) return;
                drag = {
                    start: app.canvas.convertEventToCanvasOffset(e),
                    snapshot: snapshotOf(nodes),
                    axis: null,
                };
                app.graph?.beforeChange?.();
                window.addEventListener("pointermove", onMove, true);
                window.addEventListener("pointerup", endDrag, true);
                e.preventDefault();
                e.stopImmediatePropagation();
            },
            true
        );
    },
});
