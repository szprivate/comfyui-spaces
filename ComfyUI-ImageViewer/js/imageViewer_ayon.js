// The AYON Launcher owns one project, folder and task for this Desktop session.
// ComfyUI gets ordinary workflow JSON. No login, host paths or Qt dependencies.
import { shotOf } from "./imageViewer_sendGroups.js";
import { viewerContext } from "./imageViewer_stateContext.js";

export function bindLaunch(graph) {
    if (!graph) return;
    if (!globalThis.spacesAyon?.context) {
        if (graph.extra?.imageViewerContext?.launcher) delete graph.extra.imageViewerContext.launcher;
        return;
    }
    const ctx = viewerContext(graph);
    const settings = { ...graph.extra?.imageViewerContext, ...shotOf(ctx),
        task: ctx.parts.task, ayonKey: ctx.key, launcher: true };
    delete settings.manualOnly;
    delete settings.taskOverride;
    graph.extra = { ...graph.extra, imageViewerContext: settings };
}

function loadMedia(app, panel, asset) {
    const graph = app.rootGraph || app.graph;
    const node = globalThis.LiteGraph?.createNode("SZImageLoad");
    const path = node?.widgets?.find(w => w.name === "image_path");
    if (!path) throw Error("Enable Spaces Image Load in this ComfyUI build.");
    const index = (graph._nodes || []).filter(n => n.properties?.spacesAyon).length;
    const view = app.canvas?.visible_area;
    node.pos = [(view?.[0] || 0) + 60 + (index % 4) * 340, (view?.[1] || 0) + 60 + Math.floor(index / 4) * 420];
    node.title = "Spaces Load · " + asset.name;
    graph.beforeChange?.();
    try {
        graph.add(node);
        const info = { id: "ayon.load.container", schema: "ayon:container-3.0",
            name: asset.name, namespace: String(node.id), objectName: String(node.id),
            representation: asset.representation, loader: "LoadSpacesMedia" };
        node.properties ||= {};
        node.properties.spacesAyon = info;
        panel._setSequenceMode(node, !!asset.sequence);
        panel._setWidget(path, asset.path);
        panel._afterNodeMediaChange(node);
        return info;
    } catch (error) {
        graph.remove(node);
        throw error;
    } finally { graph.afterChange?.(); }
}

function selectedFiles(panel) {
    // Read the original snapshot, not the agent's truncated list of frame paths.
    const items = panel.agentHistorySelection()?.items || [];
    if (items.length !== 1) throw Error("Click one saved image, sequence or video in History first.");
    const snapshot = panel.historyStack()[items[0].index];
    const frames = Array.isArray(snapshot) ? snapshot : [snapshot];
    if (!frames?.length || frames.some(f => !f?.path || f.type === "temp"))
        throw Error("Select media saved on disk. Temporary previews cannot be published.");
    return frames.map(f => f.path);
}

export function desktopAyon(app, panel) {
    if (!globalThis.spacesAyon?.context) return {};
    bindLaunch(app.rootGraph || app.graph);
    return {
        ayonReady: () => !!panel._viewerStateRestored && !!app.graph,
        async ayon(op, payload) {
            const graph = app.rootGraph || app.graph;
            switch (op) {
                case "open":
                case "new": {
                    const data = payload?.graph || { nodes: [], links: [], groups: [], version: 0.4,
                        last_node_id: 0, last_link_id: 0, config: {}, extra: {} };
                    bindLaunch(data);
                    // A name opens a separate workflow tab, preserving any restored drafts.
                    const result = await app.loadGraphData(data, true, true, payload?.name || "AYON");
                    if (result === false) throw Error("ComfyUI could not open this workflow.");
                    bindLaunch(app.rootGraph || app.graph);
                    panel._stateContextTick(true);
                    return true;
                }
                case "snapshot": {
                    bindLaunch(graph);
                    const workflow = JSON.parse(JSON.stringify((await app.graphToPrompt()).workflow));
                    // Keep the task, but never lock a saved file to a past launch.
                    delete workflow.extra.imageViewerContext.launcher;
                    return workflow;
                }
                case "load": return loadMedia(app, panel, payload);
                case "containers": return (graph._nodes || []).flatMap(n =>
                    n.properties?.spacesAyon ? [{ ...n.properties.spacesAyon }] : []);
                case "selection": return selectedFiles(panel);
                default: throw Error("Unknown AYON operation.");
            }
        },
    };
}
