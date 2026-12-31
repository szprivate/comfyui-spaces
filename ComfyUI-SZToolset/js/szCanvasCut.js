// Spaces Canvas: slice links by dragging (Houdini-style gesture).
//
//   Hold the bound "cut" key and drag the mouse across one or more connections;
//   a red cut line is drawn along the drag, and every link the line crosses is
//   removed on release.
//
// KEYBINDING: this registers a ComfyUI command ("Spaces Canvas: Cut links") with
// NO default key, so it never collides. Assign a key in Settings > Keybindings
// (search "Spaces Canvas"). ComfyUI fires the command on the bound keydown, which
// ARMS the gesture; it disarms on the next non-modifier keyup (or window blur).
//
// Implementation notes (all verified against the @comfyorg/litegraph build):
//   * Links live in app.graph._links (Map<id, LLink>); each LLink has
//     origin_id / origin_slot / target_id / target_slot.
//   * Endpoint positions come from node.getConnectionPos(isInput, slot) and are
//     in GRAPH space -- the same space as convertEventToCanvasOffset() and the
//     onDrawForeground canvas transform -- so hit-testing and the overlay line
//     up without any manual conversion.
//   * We approximate each wire as a horizontal-tangent cubic spline (matching
//     how LiteGraph draws them), sample it, and test the drag stroke against it.
//   * app.graph.removeLink(id) is ComfyUI's own "delete link" path, so it also
//     fires the disconnect callbacks (e.g. autogrow inputs shrink correctly).
import { app } from "../../scripts/app.js";

const BEZIER_SAMPLES = 18;
const ARM_GRACE_MS = 6000; // safety: auto-disarm if a keyup is ever missed

const COMMAND_ID = "sztoolset.canvas.cutLinks";
const SETTING_ID = "sztoolset.CanvasTools.cut";

// Read live each time so the ComfyUI settings toggle takes effect without a reload.
function isEnabled() {
    const v = app.ui?.settings?.getSettingValue?.(SETTING_ID);
    return v === undefined ? true : v;
}

// --- arming (driven by the bound command; disarmed on non-modifier keyup) ---
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "OS", "AltGraph"]);
let armed = false;
let disarmTimer = null;
function arm() {
    if (!isEnabled()) return;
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

function links() {
    const g = app.graph;
    if (!g) return null;
    return g._links ?? g.links ?? null;
}

// Sample a wire between output p0 and input p3 as a cubic spline with horizontal
// tangents, the way LiteGraph renders spline links.
function sampleLink(p0, p3) {
    const off = Math.max(30, Math.abs(p3[0] - p0[0]) * 0.5);
    const c1 = [p0[0] + off, p0[1]];
    const c2 = [p3[0] - off, p3[1]];
    const pts = [];
    for (let i = 0; i <= BEZIER_SAMPLES; i++) {
        const t = i / BEZIER_SAMPLES;
        const mt = 1 - t;
        const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
        pts.push([
            a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0],
            a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1],
        ]);
    }
    return pts;
}

// Do segments (a,b) and (c,d) cross?
function segIntersect(a, b, c, d) {
    const den = (d[1] - c[1]) * (b[0] - a[0]) - (d[0] - c[0]) * (b[1] - a[1]);
    if (den === 0) return false;
    const ua = ((d[0] - c[0]) * (a[1] - c[1]) - (d[1] - c[1]) * (a[0] - c[0])) / den;
    const ub = ((b[0] - a[0]) * (a[1] - c[1]) - (b[1] - a[1]) * (a[0] - c[0])) / den;
    return ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1;
}

app.registerExtension({
    name: "sztoolset.CanvasCut",
    commands: [
        {
            id: COMMAND_ID,
            label: "Spaces Canvas: Cut links (hold + drag across wires)",
            function: arm,
        },
    ],
    setup() {
        const canvasEl = app.canvas?.canvas;
        if (!canvasEl) return;

        // Disarm on release of any non-modifier key (capture phase) and on blur.
        window.addEventListener("keyup", (e) => { if (!MODIFIER_KEYS.has(e.key)) disarm(); }, true);
        window.addEventListener("blur", disarm);

        let stroke = null;      // array of graph-space points, or null when idle
        let linkGeom = [];      // [{ id, pts }] snapshot of link shapes for this cut
        const cutSet = new Set();

        // Snapshot every link's on-screen shape once, when the cut starts.
        // Nodes don't move during the gesture, so this stays valid.
        function snapshotLinks() {
            linkGeom = [];
            const map = links();
            if (!map) return;
            map.forEach((link) => {
                const from = app.graph.getNodeById(link.origin_id);
                const to = app.graph.getNodeById(link.target_id);
                if (!from || !to) return;
                const p0 = from.getConnectionPos(false, link.origin_slot);
                const p3 = to.getConnectionPos(true, link.target_slot);
                linkGeom.push({ id: link.id, pts: sampleLink([...p0], [...p3]) });
            });
        }

        const onMove = (e) => {
            if (!stroke) return;
            const p = app.canvas.convertEventToCanvasOffset(e);
            const prev = stroke[stroke.length - 1];
            stroke.push(p);
            for (const lg of linkGeom) {
                if (cutSet.has(lg.id)) continue;
                for (let i = 0; i < lg.pts.length - 1; i++) {
                    if (segIntersect(prev, p, lg.pts[i], lg.pts[i + 1])) {
                        cutSet.add(lg.id);
                        break;
                    }
                }
            }
            app.canvas.setDirty(true, true);
            e.preventDefault();
            e.stopImmediatePropagation();
        };

        const endCut = (e) => {
            if (!stroke) return;
            stroke = null;
            window.removeEventListener("pointermove", onMove, true);
            window.removeEventListener("pointerup", endCut, true);
            if (cutSet.size) {
                app.graph?.beforeChange?.();
                for (const id of cutSet) app.graph.removeLink(id);
                app.graph?.afterChange?.();
            }
            cutSet.clear();
            linkGeom = [];
            app.canvas.setDirty(true, true);
            e.preventDefault();
            e.stopImmediatePropagation();
        };

        canvasEl.addEventListener(
            "pointerdown",
            (e) => {
                if (!armed || e.button !== 0 || !isEnabled()) return;
                cutSet.clear();
                snapshotLinks();
                stroke = [app.canvas.convertEventToCanvasOffset(e)];
                window.addEventListener("pointermove", onMove, true);
                window.addEventListener("pointerup", endCut, true);
                e.preventDefault();
                e.stopImmediatePropagation();
            },
            true
        );

        // Draw the cut line (graph space -- onDrawForeground shares the node
        // transform, so no conversion needed). Chain, don't replace, any
        // existing foreground hook.
        const prevDraw = app.canvas.onDrawForeground;
        app.canvas.onDrawForeground = function (ctx, area) {
            prevDraw?.call(this, ctx, area);
            if (!stroke || stroke.length < 2) return;
            ctx.save();
            ctx.lineJoin = "round";
            ctx.lineCap = "round";
            ctx.lineWidth = 2 / (app.canvas.ds?.scale ?? 1);
            ctx.strokeStyle = "#ff3b30";
            ctx.beginPath();
            ctx.moveTo(stroke[0][0], stroke[0][1]);
            for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i][0], stroke[i][1]);
            ctx.stroke();
            ctx.restore();
        };
    },
});
