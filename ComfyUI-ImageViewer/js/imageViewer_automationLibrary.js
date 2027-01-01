// The artist approves a snapshot, never a path that a later generation can overwrite.
// Keep the full userdata listing out of the library, including on initial tab open.
import { copy, uid } from "./imageViewer_automationModel.js";
import { officialTemplates, savedWorkflows, workflow } from "./imageViewer_automationHost.js";

export function workflowLibrary({v, rec, el, div, button, say, inspector, inspect, drawLibrary, store}) {
    const doc = inspector.ownerDocument;
    let approved = [];
    async function refresh() {
        approved = (await store("getAll")).sort((a,b) => a.label.localeCompare(b.label));
    }
    const searchBox = label => {
        const input = el("input","library-search");
        input.type = "search";
        input.placeholder = label;
        input.setAttribute("aria-label",label);
        return input;
    };

    async function approve(node, path) {
        if (rec.busy || rec.closed) return;
        if (node.kind !== "workflow") throw Error("Choose a ComfyUI workflow or App.");
        const label = path || node.name.trim();
        if (!label) throw Error("Give this workflow a name first.");
        const id = path ? "file:"+path : "node:"+label;
        if (await store("get",id) && !doc.defaultView.confirm("Replace the approved copy of "+label+"?")) return;
        await store("put",{id,label,node:copy(node)});
        await refresh();
        drawLibrary();
        say("Approved for this browser · "+label);
    }

    async function manage() {
        const panel = div("manage"), filter = searchBox("Find a workflow"), list = div("choices");
        const header = div("manage-header");
        header.append(div("heading","Manage workflows"),button("Done",inspect));
        panel.append(header,div("muted",
            "Approve a copy for ComfyUI Workflows / Apps. Removing a copy leaves your source and existing graphs intact."),
            filter,list);
        inspector.replaceChildren(panel);
        filter.focus();
        list.append(div("muted","Loading saved workflows…"));
        const paths = await savedWorkflows(v);
        function render() {
            const query = filter.value.trim().toLowerCase();
            const matches = text => text.toLowerCase().includes(query);
            const ids = new Set(approved.map(a => a.id));
            const chosen = approved.filter(a => matches(a.label));
            const available = paths.filter(path => !ids.has("file:"+path) && matches(path));
            list.replaceChildren();
            if (chosen.length) list.append(div("heading","Approved"));
            for (const {id,label} of chosen) {
                const row = div("choice",label);
                row.append(button("Remove",async () => {
                    await store("delete",id);
                    await refresh();
                    drawLibrary();
                    render();
                    say("Removed from ComfyUI Workflows / Apps · "+label);
                }));
                list.append(row);
            }
            if (available.length) list.append(div("heading","Saved workflows · "+available.length));
            for (const path of available) {
                const row = div("choice",path);
                const action = button("Approve",async () => {
                    action.disabled = true;
                    try {
                        await approve(await workflow(path),path);
                        render();
                    } finally { action.disabled = false; }
                });
                row.append(action);
                list.append(row);
            }
            if (!list.childElementCount) list.append(div("muted",query ? "No matches" :
                "No saved workflows. Add Current canvas or import JSON and choose Approve for library on its node."));
        }
        filter.oninput = render;
        render();
    }

    // Retain the disclosure, search and expanded categories across graph redraws.
    const templates = el("details","templates");
    const content = div("catalogue");
    templates.append(el("summary",null,"Official ComfyUI templates"),content);
    let loading = false, groups, entry;
    async function load() {
        if (!templates.open || groups || loading) return;
        loading = true;
        content.replaceChildren(div("muted","Loading templates…"));
        try {
            groups = await officialTemplates();
        } catch (e) {
            content.replaceChildren(div("muted",e.message),button("Retry",load));
            return;
        } finally { loading = false; }
        const filter = searchBox("Find a template"), results = div("results");
        content.replaceChildren(filter,results);
        function render() {
            const query = filter.value.trim().toLowerCase();
            results.replaceChildren();
            for (const group of groups) {
                const items = query ? group.items.filter(item => item.search.includes(query)) : group.items;
                if (!items.length) continue;
                const category = el("details","category");
                category.append(el("summary",null,group.title+" ("+items.length+")"));
                function populate() {
                    if (!category.open || category.childElementCount > 1) return;
                    for (const item of items) {
                        const b = entry(item.title,item.get,category);
                        b.title = item.title+" · "+item.name;
                    }
                }
                category.ontoggle = populate;
                category.open = !!query;
                populate();
                results.append(category);
            }
            if (!results.childElementCount) results.append(div("muted","No matching templates"));
        }
        filter.oninput = render;
        render();
    }
    templates.ontoggle = load;
    function draw(library,makeEntry) {
        entry = makeEntry;
        for (const {label,node} of approved) entry(label,() => ({...copy(node),id:uid()}));
        for (const b of content.querySelectorAll(".au-item")) {
            b.disabled = rec.busy;
            b.draggable = !rec.busy;
        }
        library.append(templates);
    }
    return {draw,manage,approve,refresh};
}
