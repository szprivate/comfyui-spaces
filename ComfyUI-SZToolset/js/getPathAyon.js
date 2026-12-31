// Spaces Get Path (AYON) node UI:
//  - adds an "Open in Explorer" button that opens the node's resolved "path"
//    output (from its most recent run) in Windows Explorer.
// The server keeps the last resolved path per node id, so the workflow needs to
// have run once before there is anything to open.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

app.registerExtension({
    name: "sztoolset.GetPathAyon",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "get_path_ayon") return;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated?.apply(this, arguments);

            this.addWidget("button", "Open in Explorer", null, () => {
                const url = api.apiURL("/sztoolset/open_ayon_path");
                fetch(url, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ node_id: String(this.id) }),
                })
                    .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
                    .then(({ ok, data }) => {
                        if (!ok) {
                            alert(`[Spaces Open in Explorer]\n${data?.message ?? "Unknown error"}`);
                        } else {
                            console.log("[get_path_ayon] opened", data.path);
                        }
                    })
                    .catch((err) => {
                        alert(`[Spaces Open in Explorer]\nRequest failed: ${err}`);
                    });
            });

            this.setSize(this.computeSize());
            return r;
        };
    },
});
