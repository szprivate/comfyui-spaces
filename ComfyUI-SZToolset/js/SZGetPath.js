// Helper for adding the "Open in Explorer" button to SZGetPath nodes
import { api } from "../../scripts/api.js";

export function registerSZGetPath(nodeType) {
    const onNodeCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function() {
        onNodeCreated?.apply(this, arguments);
        this.addWidget("button", "Open in Explorer", null, () => {
            const paths_id = this.widgets.find(w => w.name === "paths_id")?.value;
            const path_key = this.widgets.find(w => w.name === "path_key")?.value;
            const suffix = this.widgets.find(w => w.name === "suffix")?.value;
            console.log("[Spaces Get Path] explorer button clicked", {paths_id, path_key, suffix});
            const url = api.apiURL("/sztoolset/open_path");
            fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ paths_id, path_key, suffix }),
            })
            .then(res => res.json().then(data => ({ ok: res.ok, data })))
            .then(({ ok, data }) => {
                if (!ok) {
                    alert(`[Spaces Open in Explorer]\n${data?.message ?? "Unknown error"}`);
                } else {
                    console.log("[Spaces Get Path] opened", data.path);
                }
            })
            .catch(err => {
                alert(`[Spaces Open in Explorer]\nRequest failed: ${err}`);
            });
        });
    };
}
