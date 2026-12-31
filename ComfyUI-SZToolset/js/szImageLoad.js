// Spaces Image Load (OIIO) node UI:
//   * Shows a live preview of image_path directly on the node. The browser can't
//     decode EXR / DPX / TIFF, so the pixels are rendered server-side and served
//     by the /sztoolset/imageload/preview route as a PNG (single image) or an
//     animated PNG for video and sequences. The preview
//     refreshes whenever image_path / load_sequence / fps / frame range changes.
//   * The "frame_start", "frame_end" and "fps" widgets only apply to sequences,
//     so they are hidden unless load_sequence is on.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const PREVIEW_MIN_H = 60;
const PREVIEW_MAX_H = 400;
const DEBOUNCE_MS = 300;

// Narrow the server's union for LiteGraph. Keep old IMAGE consumers of
// video batches working by moving those links to the dedicated frames slot.
function syncMediaOutput(node, video) {
    const main = node.outputs?.[0];
    if (!main) return;
    const driven = node.inputs?.some(input => input.name === "image_path" && input.link != null);
    const type = driven ? "IMAGE,VIDEO" : video ? "VIDEO" : "IMAGE";
    main.type = type;
    main.name = driven ? "media" : video ? "video" : "image";
    main.label = main.name;
    if (driven || !node.graph || !main.links?.length) return;
    const frames = node.outputs.findIndex(slot => slot.name === "frames");
    for (const id of [...main.links]) {
        const link = node.graph.links[id];
        const target = link && node.graph.getNodeById(link.target_id);
        const input = target?.inputs?.[link.target_slot];
        if (!input || input.link !== id) continue;
        if (LiteGraph.isValidConnection(type, input.type)) {
            link.type = type;
        } else if (video && frames >= 0 && LiteGraph.isValidConnection("IMAGE", input.type)) {
            node.connect(frames, target, link.target_slot);
        } else {
            node.graph.removeLink(id);
        }
    }
}

app.registerExtension({
    name: "sztoolset.ImageLoad",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "SZImageLoad") return;

        // Refresh the live preview once a saved workflow has restored widget values.
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const r = onConfigure?.apply(this, arguments);
            // Links may still be restoring while the node is configured.
            queueMicrotask(() => this._szSyncSeqWidgets?.());
            this._szUpdatePreview?.();
            return r;
        };

        const onConnectionsChange = nodeType.prototype.onConnectionsChange;
        nodeType.prototype.onConnectionsChange = function (side, index, ...args) {
            const result = onConnectionsChange?.call(this, side, index, ...args);
            if (side === LiteGraph.INPUT && this.inputs?.[index]?.name === "image_path") {
                queueMicrotask(() => this._szSyncSeqWidgets?.());
            }
            return result;
        };

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated?.apply(this, arguments);
            const node = this;

            const findWidget = (name) => node.widgets?.find((w) => w.name === name);
            const pathWidget = findWidget("image_path");
            const seqWidget = findWidget("load_sequence");
            const fpsWidget = findWidget("fps");
            const frameStartWidget = findWidget("frame_start");
            const frameEndWidget = findWidget("frame_end");

            const videoControls = ["force_rate", "frame_load_cap", "skip_first_frames", "select_every_nth"];
            const videoPath = () => /\.(mp4|mov|mkv|webm|m4v|avi|gif|mpeg|mpg|wmv|ogv|flv|mxf|mts|m2ts)$/i
                .test(String(pathWidget?.value || "").trim().replace(/"$/, ""));

            // --- preview DOM widget (an <img> that also plays animated PNG) ---
            const container = document.createElement("div");
            Object.assign(container.style, {
                width: "100%", height: "100%", boxSizing: "border-box",
                display: "flex", alignItems: "center", justifyContent: "center",
                overflow: "hidden", borderRadius: "6px",
                background: "var(--comfy-input-bg, #1e1e1e)",
                pointerEvents: "none", // let drags over the preview still move the node
            });
            const img = document.createElement("img");
            Object.assign(img.style, {
                maxWidth: "100%", maxHeight: "100%", objectFit: "contain", display: "none",
            });
            const msg = document.createElement("div");
            Object.assign(msg.style, {
                color: "#888", fontSize: "11px", padding: "4px",
                textAlign: "center", fontFamily: "monospace",
            });
            container.appendChild(img);
            container.appendChild(msg);

            const previewWidget = node.addDOMWidget("sz_preview", "preview", container, {
                serialize: false,
                hideOnZoom: false,
            });

            let aspect = null; // image width / height, drives the widget height
            previewWidget.computeSize = function (width) {
                const w = width || node.size?.[0] || 200;
                let h = aspect ? w / aspect : PREVIEW_MIN_H;
                h = Math.max(PREVIEW_MIN_H, Math.min(PREVIEW_MAX_H, h));
                return [w, h];
            };

            const applyFit = () => {
                node.setSize([node.size[0], node.computeSize()[1]]);
                node.setDirtyCanvas(true, true);
            };

            img.onload = () => {
                aspect = (img.naturalWidth / img.naturalHeight) || null;
                img.style.display = "block";
                msg.textContent = "";
                applyFit();
            };
            img.onerror = () => {
                img.removeAttribute("src");
                img.style.display = "none";
                aspect = null;
                msg.textContent = "no preview";
                applyFit();
            };

            const buildUrl = () => {
                const path = pathWidget?.value ?? "";
                if (!path) return null;
                const seq = !videoPath() && !!seqWidget?.value;
                const params = new URLSearchParams({
                    path,
                    sequence: seq ? "1" : "0",
                    fps: String(fpsWidget?.value ?? 24),
                });
                for (const name of ["custom_width", "custom_height", ...(videoPath() ? videoControls : [])]) {
                    const widget = findWidget(name);
                    if (widget) params.set(name, String(widget.value));
                }
                if (seq) {
                    if (frameStartWidget) params.set("frame_start", String(frameStartWidget.value));
                    if (frameEndWidget) params.set("frame_end", String(frameEndWidget.value));
                }
                return api.apiURL("/sztoolset/imageload/preview?" + params.toString());
            };

            const doUpdate = () => {
                const url = buildUrl();
                if (!url) {
                    img.removeAttribute("src");
                    img.style.display = "none";
                    aspect = null;
                    msg.textContent = "";
                    applyFit();
                    return;
                }
                // A single <img> holds one src, so a newer assignment cancels the
                // previous load -- no stale-response handling needed.
                msg.textContent = "loading preview…";
                img.src = url;
            };

            let debounce = null;
            const scheduleUpdate = () => {
                clearTimeout(debounce);
                debounce = setTimeout(doUpdate, DEBOUNCE_MS);
            };

            // frame_start / frame_end / fps only apply to sequences, so they are
            // shown only while load_sequence is on.
            const syncSeqWidgets = () => {
                const video = videoPath();
                syncMediaOutput(node, video);
                const on = !video && !!seqWidget?.value;
                if (seqWidget) seqWidget.hidden = video;
                for (const key of [...videoControls, "format"]) {
                    const w = findWidget(key);
                    if (w) w.hidden = !video;
                }
                for (const w of [frameStartWidget, frameEndWidget, fpsWidget]) {
                    if (w) w.hidden = !on;
                }
                applyFit();
            };

            // Re-run the preview / widget visibility whenever a relevant widget changes.
            const hook = (w, fn) => {
                if (!w) return;
                const orig = w.callback;
                w.callback = function () {
                    const res = orig?.apply(this, arguments);
                    fn.apply(this, arguments);
                    return res;
                };
            };
            hook(pathWidget, () => { syncSeqWidgets(); scheduleUpdate(); });
            for (const key of [...videoControls, "custom_width", "custom_height"]) hook(findWidget(key), scheduleUpdate);
            hook(seqWidget, () => { syncSeqWidgets(); scheduleUpdate(); });
            hook(fpsWidget, scheduleUpdate);
            hook(frameStartWidget, scheduleUpdate);
            hook(frameEndWidget, scheduleUpdate);

            // Expose to onConfigure, and do the initial pass.
            node._szUpdatePreview = scheduleUpdate;
            node._szSyncSeqWidgets = syncSeqWidgets;
            syncSeqWidgets();
            scheduleUpdate();

            return r;
        };
    },
});
