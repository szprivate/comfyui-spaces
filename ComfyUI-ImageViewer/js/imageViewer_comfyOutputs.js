// ComfyUI reports the same file references to the Assets panel and to the
// submitting client's "executed" event, even without the optional asset index.
export function followComfyOutputs(api, panel, enabled) {
    const runs = new Map();
    let pending = Promise.resolve();
    function run(id) {
        if (!runs.has(id)) {
            if (runs.size >= 32) runs.delete(runs.keys().next().value);
            runs.set(id, { context: panel._stateContext?.key, cached: new Set(), seen: new Set() });
        }
        return runs.get(id);
    }
    api.addEventListener("execution_start", ({ detail }) => run(detail.prompt_id));
    api.addEventListener("execution_cached", ({ detail }) => {
        const { cached } = run(detail.prompt_id);
        for (const id of detail.nodes || []) cached.add(String(id));
    });
    api.addEventListener("executed", ({ detail }) => {
        const { output, node, display_node, prompt_id } = detail || {};
        if (!enabled() || !output || output.spaces_save?.[0]) return;
        const { cached, seen, context } = run(prompt_id);
        if (cached.has(String(node))) return;
        const paths = [];
        for (const entries of Object.values(output)) {
            if (!Array.isArray(entries)) continue;
            for (const entry of entries) {
                if (entry?.type !== "output" || typeof entry.filename !== "string" || !entry.filename) continue;
                const subfolder = entry.subfolder || "";
                const key = JSON.stringify([subfolder, entry.filename]);
                if (seen.has(key)) continue;
                seen.add(key);
                paths.push({ type: "output", subfolder, filename: entry.filename });
            }
        }
        if (!paths.length) return;
        // A slow movie probe mustn't overtake the next save, or put its
        // result in another shot's History after a context switch.
        const current = () => enabled() && context === panel._stateContext?.key;
        pending = pending.then(async () => {
            for (let i = 0; i < paths.length && current(); i += 500) {
                const response = await api.fetchApi("/imageviewer/browse_frames", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ paths: paths.slice(i, i + 500) }),
                });
                if (!response.ok) throw new Error("Cannot read ComfyUI outputs (" + response.status + ")");
                const { frames } = await response.json();
                if (!current()) return;
                if (prompt_id) for (const frame of frames) frame.prompt_id = prompt_id;
                panel.takeRendersInViewer(frames.map(frame => [frame]), {
                    group: "ComfyUI", nodeId: display_node ?? node, passive: true,
                });
            }
        }).catch(error => console.warn("Spaces: could not add ComfyUI outputs to History", error));
        return pending;
    });
}
