// imageViewer_mixinLayout.js
// Layout management: load/save/apply named and factory-default layouts.
import { api } from "../../scripts/api.js";

import * as DT from "./imageViewer_dockTree.js";

const spaceName = key => key === "3d" ? "3D" : key.charAt(0).toUpperCase() + key.slice(1);
function label(data) {
    if (data.scope === "space") return spaceName(data.dock.space) + " only";
    const count = data.dock?.windows?.length || 0;
    return "Workspace · " + (count ? count + " detached window" + (count === 1 ? "" : "s") : "Main window");
}

function add(parent, tag, cls, text = "") {
    const node = parent.ownerDocument.createElement(tag);
    node.className = cls;
    node.textContent = text;
    parent.append(node);
    return node;
}
function action(parent, text, run, cls = "") {
    const b = add(parent, "button", cls, text);
    b.type = "button";
    b.onclick = run;
    return b;
}

// A schematic of the saved splits. Inactive tabs and panels in other windows
// do not occupy a second slot in the main window preview.
function preview(parent, data, space) {
    const box = add(parent, "div", "layout-map");
    box.setAttribute("aria-hidden", "true");
    const dock = data.dock;
    const detached = new Set(dock?.windows?.flatMap(w => w.ids));
    function draw(target, n) {
        if (!n || n.hidden || n.behind || detached.has(n.view ? "__view__" : n.id)) return;
        const part = add(target, "div", n.view ? "picture" : "");
        if (DT.isSplit(n)) {
            part.style.flexDirection = n.split === "row" ? "row" : "column";
            for (const child of n.children) draw(part, child);
            if (!part.children.length) part.remove();
        }
        part.style.flexGrow = n.view || DT.containsView(n) ? 3 : n.collapsed ? .3 : 1;
    }
    draw(box, dock?.spaces?.[space] || dock?.root);
    if (!box.childElementCount) add(box, "div", "picture");
}

export const LayoutMixin = {
    /**
     * A user-data JSON file by its name, else by its name from before the
     * rename (bEpicViewer_*.json, until 1.18) - null when neither is there.
     * The first save writes the new name; the old file is left alone.
     */
    async _readUserJson(name) {
        for (const n of [`imageViewer_${name}`, `bEpicViewer_${name}`]) {
            try {
                const res = await api.getUserData(n);
                if (res.status === 200) return await res.json();
            } catch (e) { /* not there, or not JSON: try the next */ }
        }
        return null;
    },

    async loadLayouts() {
        const saved = await this._readUserJson("layouts.json");
        if (saved && typeof saved === "object") this.customLayouts = saved;
        else console.log("imageViewer: No saved layouts found in user folder.");
        this.refreshLayoutMenu();
    },

    refreshLayoutMenu() {
        const placeholder = new Option("", "", true, true);
        placeholder.hidden = placeholder.disabled = true;
        this.layoutSel.replaceChildren(placeholder,
            new Option("Save workspace layout…", "__store__"),
            new Option("Save current Space layout…", "__store_space__"),
            new Option("Layout editor…", "__manage__"));
    },

    _captureLayout(scope) {
        const data = {scope, dock:this.serializeDock(scope === "space")};
        if (scope === "workspace") data.browserPreviewHeight = this._browserPreviewH || null;
        return structuredClone(data);
    },

    storeCurrentLayout(scope = "workspace") {
        this.openManagePanel(scope);
    },

    async loadFactoryDefault() {
        const saved = await this._readUserJson("factory_default.json");
        if (saved && typeof saved === "object") this.factoryDefaultLayout = saved;
        else console.log("imageViewer: no saved factory default layout found");
        if (!this.factoryDefaultLayout) {
            this.factoryDefaultLayout = { dock: this._defaultDockLayout() };
        }
    },

    applyFactoryDefault() {
        if (!this.factoryDefaultLayout) return;
        this._applyLayoutData(this.factoryDefaultLayout);
    },

    openManagePanel(scope) {
        const host = this.container;
        if (host.querySelector("#layout-manage-panel[open]")) return;
        const dialog = add(host, "dialog", "ws-dialog layout-editor");
        dialog.id = "layout-manage-panel";
        dialog.setAttribute("aria-labelledby","layout-heading");
        dialog.onclose = () => dialog.remove();
        const header = add(dialog, "header", "");
        const heading = add(header, "h2", "", "Layout editor");
        heading.id = "layout-heading";
        action(header, "×", () => dialog.close(), "layout-close").setAttribute("aria-label","Close");
        const body = add(dialog, "div", "layout-body");
        const error = add(dialog, "div", "layout-error");
        error.setAttribute("role","alert");
        const clear = title => {
            heading.textContent = title;
            body.replaceChildren();
            error.textContent = "";
        };
        const save = async next => {
            if (dialog.hasAttribute("aria-busy")) return false;
            dialog.setAttribute("aria-busy","true");
            body.inert = true;
            try {
                const result = await api.storeUserData("imageViewer_layouts.json", next);
                if (result?.ok === false) throw new Error("HTTP " + result.status);
                this.customLayouts = next;
                return true;
            } catch (e) {
                error.textContent = "Could not save layouts. " + e.message;
                return false;
            } finally {
                dialog.removeAttribute("aria-busy");
                body.inert = false;
            }
        };
        const edit = (mode, key, data) => {
            const creating = mode === "Save";
            const naming = creating || mode === "Rename";
            clear(creating ? (data.scope === "space" ? "Save current Space layout" : "Save workspace layout") : mode + " layout");
            const form = add(body, "form", "layout-form");
            const details = add(form, "div", "layout-summary");
            preview(details, data, this.dockSpace());
            const summary = add(details, "div", "layout-meta");
            add(summary, "strong", "", creating ? label(data) : key);
            add(summary, "span", "", creating ? (data.scope === "space"
                ? "Other Spaces and detached windows stay as they are."
                : "All Spaces, including detached window sizes and positions.") : label(data));
            let input;
            if (naming) {
                const field = add(form,"label","", "Layout name");
                input = add(field,"input","ws-filter");
                input.value = key;
                input.placeholder = "Name this layout";
                input.required = true;
                input.autofocus = true;
            } else {
                add(form,"p","",mode === "Delete" ? "Permanently delete this saved layout?" :
                    "Replace the saved arrangement with your current panel layout?");
            }
            const footer = add(form, "footer", "");
            action(footer, "Cancel", () => scope ? dialog.close() : list());
            const confirm = add(footer,"button",mode === "Delete" ? "danger" : "primary",mode);
            confirm.type = "submit";
            form.onsubmit = async e => {
                e.preventDefault();
                const name = naming ? input.value.trim() : key;
                if (!name) { error.textContent = "Enter a layout name."; input.focus(); return; }
                if ((creating || name !== key) && Object.hasOwn(this.customLayouts,name)) {
                    error.textContent = "That name is taken. Use Replace in the layout editor to update it.";
                    input.select();
                    return;
                }
                const next = {...this.customLayouts};
                if (!creating) delete next[key];
                if (await save(mode === "Delete" ? next : {...next,[name]:data})) {
                    if (creating) dialog.close();
                    else list();
                }
            };
            input?.select();
        };
        const list = () => {
            clear("Layout editor");
            const search = add(body,"input","ws-filter");
            search.type = "search";
            search.placeholder = "Search saved layouts";
            search.setAttribute("aria-label",search.placeholder);
            const rows = add(body,"div","layout-rows");
            const draw = () => {
                rows.replaceChildren();
                const space = this.dockSpace();
                const names = Object.keys(this.customLayouts).sort((a,b) => a.localeCompare(b));
                for (const name of names) {
                    const data = this.customLayouts[name];
                    if (!data || !name.toLowerCase().includes(search.value.trim().toLowerCase())) continue;
                    const row = add(rows,"div","layout-row");
                    preview(row,data,space);
                    const meta = add(row,"div","layout-meta");
                    add(meta,"strong","",name);
                    const other = data.scope === "space" && data.dock.space !== space;
                    add(meta,"span","",other ? "Switch to " + spaceName(data.dock.space) + " to apply" : label(data));
                    const controls = add(row,"div","layout-controls");
                    action(controls,"Rename",() => edit("Rename",name,data));
                    action(controls,"Replace",() => edit("Replace",name,
                        this._captureLayout(data.scope || "workspace"))).disabled = other;
                    action(controls,"Delete",() => edit("Delete",name,data),"remove");
                    action(controls,"Apply",() => {
                        if (this.applyLayout("custom:" + name)) dialog.close();
                        else error.textContent = "This layout cannot be applied in the current Space.";
                    },"primary").disabled = other;
                }
                if (!rows.children.length) add(rows,"p","layout-empty",names.length
                    ? "No matching layouts." : "Save a workspace or Space layout to see it here.");
            };
            search.oninput = draw;
            draw();
            const footer = add(body,"footer","");
            action(footer,"Reset current Space",() => {
                this.applyLayout("__space_reset__");
                dialog.close();
            });
            action(footer,"Done",() => dialog.close());
            search.focus();
        };
        if (scope) edit("Save","",this._captureLayout(scope));
        else list();
        dialog.showModal();
    },

    applyLayout(mode) {
        if (mode === "__space_reset__") { this._wsManualLayout = false; this.dockSpaceReset(); return; }
        if (mode === "__factory__") { this._wsManualLayout = false; this.applyFactoryDefault(); return; }
        if (!mode.startsWith("custom:")) return false;
        const data = this.customLayouts[mode.slice(7)];
        if (!data) return false;
        if (data.scope === "space") {
            if (data.dock?.space !== this.dockSpace() || !DT.isTreeLayout(data.dock)) return false;
            // Windows belong to the desktop. Leave them in place and preserve
            // every other Space's live arrangement when replacing this tree.
            const {v, root, space, inst} = data.dock;
            if (!this.applyDockData({v, root, space, inst, spaces:this._dockSpaceMap()})) return false;
        } else {
            const previous = this._wsManualLayout;
            this._wsManualLayout = true;
            if (!this._applyLayoutData(data)) {
                this._wsManualLayout = previous;
                return false;
            }
        }
        this.queuePersistViewerState?.();
        return true;
    },

    // ── Internal helper shared by applyFactoryDefault + applyLayout ──────────

    _applyLayoutData(data) {
        // A saved layout controls the inner panels, never the outer viewer.
        try {
            // Layouts saved before docking existed carry params/history/browser
            // blocks instead; those are converted rather than dropped, because
            // they live in the user's ComfyUI folder and outlive this change.
            const dock = data.dock || (this.dockLayoutFromLegacy && this.dockLayoutFromLegacy(data));
            if (!dock || !this.applyDockData(dock)) return false;

            const ph = data.browserPreviewHeight ||
                       (data.browser && data.browser.previewHeight) || null;
            if (ph && this._setBrowserPreviewHeight) this._setBrowserPreviewHeight(ph);

            return true;
        } catch (e) {
            console.warn('Could not restore panel states from layout data', e);
        }
    },
};
