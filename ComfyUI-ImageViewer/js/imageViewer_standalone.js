import * as DT from "./imageViewer_dockTree.js";
// The native ComfyUI Vue tree stays mounted in its original document. The dock
// supplies its rectangle, preserving LiteGraph's input handlers and workflow.
export function desktopMode() {
    if (window.spacesDesktopHost === true) return true;
    const query = new URLSearchParams(location.search);
    return query.has("image_viewer_only") && query.get("spaces_desktop") === "1";
}

const view = "__view__";
const panel = (owner,id) => id === view ? owner.dockViewEl : owner._dockPanelEl(id);
const groups = owner => [...new Set(owner.panelWindows.values())];
const ids = (owner,group) => [...owner.panelWindows].filter(([,g]) => g === group).map(([id]) => id);

export const StandaloneMixin = {
    initDesktop(api) {
        this.panelWindows = new Map();
        this.nextWindow = 1;
        const el = this.comfyGraphPanel = document.createElement("div");
        el.className = "curves-panel";
        const slot = document.createElement("div");
        slot.style.flex = "1 1 0";
        el.append(slot);
        const badge = this.engineBadge = document.createElement("small");
        badge.textContent = "ComfyUI connected";
        badge.title = location.origin + " · Engine settings (Ctrl/Cmd + ,)";
        api.addEventListener("reconnecting", () => badge.textContent = "ComfyUI reconnecting…");
        api.addEventListener("reconnected", () => badge.textContent = "ComfyUI connected");
        api.addEventListener("status", e => {
            if (e.detail) badge.textContent = "ComfyUI connected";
        });
        window.addEventListener("pagehide", () => {
            const windows = groups(this);
            this.panelWindows.clear();
            for (const g of windows) g.win.close();
        }, {once:true});
        const style = document.createElement("style");
        style.textContent = "#undock-btn, #close-panel-btn { display:none !important }";
        this.shadowRoot.append(style);

        // A splitter, maximise, or rail animation can move a panel without
        // resizing it. Only measure while open and write when bounds change.
        let last = "";
        const align = () => {
            if (!this.isConnected) return;
            requestAnimationFrame(align);
            if (!last && !this.graphOpen) return;
            const root = document.querySelector("body > #vue-app,body > #app");
            if (!root) return;
            const r = this.graphOpen && slot.getBoundingClientRect();
            const key = r.width && r.height ? [r.x,r.y,r.width,r.height].join(",") : "";
            if (key === last) return;
            last = key;
            if (!key) {
                root.style.visibility = "hidden";
                root.style.pointerEvents = "none";
                return;
            }
            Object.assign(root.style, {left:r.x+"px", top:r.y+"px", width:r.width+"px", height:r.height+"px",
                visibility:"visible", pointerEvents:"auto"});
            window.dispatchEvent(new Event("resize"));
        };
        requestAnimationFrame(align);
    },

    // Pointer capture stays in the source window. Use screen coordinates
    // to hit-test the other windows without giving up capture.
    panelWindowPoint(source, ev) {
        const inside = (win,x,y) => x >= 0 && y >= 0 && x < win.innerWidth && y < win.innerHeight;
        if (inside(source?.win || window,ev.clientX,ev.clientY))
            return {group:source,x:ev.clientX,y:ev.clientY};
        for (const group of [...groups(this).reverse(), null]) {
            if (group === source) continue;
            const win = group?.win || window;
            if (win.closed || win.document.hidden) continue;
            const border = Math.max(0,(win.outerWidth - win.innerWidth)/2);
            const x = ev.screenX - win.screenX - border;
            const y = ev.screenY - win.screenY - Math.max(0,win.outerHeight-win.innerHeight-border);
            if (inside(win,x,y)) return {group,x,y};
        }
        return {group:undefined,x:ev.clientX,y:ev.clientY};
    },

    panelWindowActions(id) {
        return [
            ...(this.panelWindows.has(id) ? [{label:"Return to main window", run:() => this.movePanel(id,null)}] : []),
            {label:"Move to new window", run:() => this.movePanel(id)},
            ...groups(this).filter(g => g !== this.panelWindows.get(id)).map(g => ({
                label:"Move to " + g.win.document.title, run:() => this.movePanel(id,g)
            }))
        ];
    },

    newPanelWindow(layout) {
        const {x,y,width=820,height=640,vertical=false} = layout;
        let features = "popup,width=" + Math.max(300,width) + ",height=" + Math.max(200,height);
        if (Number.isFinite(x) && Number.isFinite(y)) features += ",left=" + x + ",top=" + y;
        const win = window.open("", "_blank", features);
        if (!win) return null;
        const doc = win.document;
        doc.title = "ComfyUI Spaces · Window " + this.nextWindow++;
        const base = doc.createElement("base");
        base.href = document.baseURI;
        doc.head.append(base);
        const host = doc.createElement("div");
        doc.body.style.cssText = "margin:0;background:#171717;color:#ddd;font:13px system-ui";
        doc.body.append(host);
        const shadow = host.attachShadow({mode:"open"});
        for (const style of this.shadowRoot.querySelectorAll("style")) shadow.append(style.cloneNode(true));
        const container = this.container.cloneNode(false);
        const style = doc.createElement("style");
        style.textContent = `
            :host {display:block!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important}
            .panel-container {display:flex!important;position:fixed!important;inset:0!important;
                width:100vw!important;height:100vh!important;transform:none!important}
            .satellite {display:flex;flex:1;min-width:0;min-height:0;position:relative;overflow:hidden}
            .satellite > .dock-split {flex:1 1 0;width:100%;height:100%}
            .satellite .window-max {position:fixed!important;inset:0!important;width:100%!important;
                height:100%!important;z-index:100!important;display:flex!important}
        `;
        shadow.append(container,style);
        const row = doc.createElement("div");
        row.className = "satellite";
        const overlay = doc.createElement("div");
        overlay.className = "dock-overlay";
        row.append(overlay);
        container.append(row);
        const group = {win,container,row,overlay,root:{split:vertical ? "col" : "row",children:[]}};
        win.addEventListener("pagehide", () => {
            const members = ids(this,group);
            for (const id of members) this.panelWindows.delete(id);
            if (this.isConnected && members.length) this.windowsChanged();
        }, {once:true});
        win.addEventListener("resize", () => this.queuePersistViewerState?.());
        return group;
    },

    movePanel(id, target, layout = {}) {
        if (!panel(this,id) || id === "comfyGraph") return;
        const old = this.panelWindows.get(id);
        const group = target === undefined ? this.newPanelWindow(layout) : target;
        if (!group && target !== null) return;
        if (group === old) return group;
        if (old) {
            DT.detach(old.root,id);
            prune(old.root);
            old.max = null;
            this.panelWindows.delete(id);
        }
        if (this._dockMaxId === id) this._dockMaxId = null;
        if (group) {
            group.max = null;
            group.root.children.push({id,size:1});
            this.panelWindows.set(id,group);
        }
        this.windowsChanged();
        if (old && !ids(this,old).length) old.win.close();
        return group;
    },

    windowDrop(group,id,target) {
        if (!target || target.ref.id === id) return;
        const node = DT.detach(group.root,id);
        if (!node) return;
        delete node.collapsed;
        const onto = DT.locate(group.root,target.ref.id)?.node || group.root;
        if (target.kind === "tab") DT.insertAsTab(group.root,onto,node);
        else group.root = DT.insertBeside(group.root,onto,target.edge,node);
        prune(group.root);
        group.max = null;
        this.windowsChanged();
    },

    windowPanelMenu(id,group) {
        const choices = this.panelSwitchGroups().flatMap(g => g.items)
            .filter(it => it.id !== "comfyGraph" && it.id !== id);
        const add = (it,replace) => {
            if (!this.isPanelDocked(it.id)) this.setPanelDocked(it.id,true);
            this.movePanel(it.id,group);
            this.windowDrop(group,it.id,{kind:"edge",edge:"right",ref:{id}});
            if (replace) this.movePanel(id,null);
        };
        const items = [...this.panelWindowActions(id),
            {label:"Add panel",sub:choices.map(it => ({label:it.label,run:()=>add(it,false)}))},
            {label:"Change panel",sub:choices.map(it => ({label:it.label,run:()=>add(it,true)}))},
            {label:"Maximise / restore",run:()=>this.dockToggleMaximized(id)},
            {label:"Collapse / expand",run:()=>this.dockToggleCollapsed(id)}];
        const base = id.split("@")[0];
        if (this._dockCanMulti(base)) {
            for (const [edge,label] of [["bottom","Duplicate below"],["right","Duplicate beside"]]) {
                items.push({label,run:() => {
                    const copy = this.dockNewInstance(base,id,edge);
                    if (!copy) return;
                    this.movePanel(copy,group);
                    this.windowDrop(group,copy,{kind:"edge",edge,ref:{id}});
                }});
            }
        }
        if (id !== view) items.push({label:"Close panel",run:() => {
            this.movePanel(id,null);
            if (id.includes("@")) this.dockCloseInstance(id);
            else this.setPanelDocked(id,false);
        }});
        return items;
    },

    windowsChanged() {
        this.applyDockLayout();
        this.queuePersistViewerState?.();
    },

    syncPanelWindows(place,used) {
        this.graphOpen = this.isPanelFront("comfyGraph");
        for (const group of groups(this)) {
            group.container.className = this.container.className;
            group.container.style.cssText = this.container.style.cssText;
            group.container.dataset.space = this.container.dataset.space || "";
            place(group.root,group.row,null,0);
            for (const el of group.row.querySelectorAll(".dock-split")) if (!used.has(el)) el.remove();
            this._syncDockTabs(group.root);
            for (const id of ids(this,group)) {
                panel(this,id).classList.toggle("window-max",group.max === id);
            }
        }
    },

    windowLayout() {
        return groups(this).filter(g => !g.win.closed).map(g => ({
            ids:ids(this,g), root:DT.cleanCopy(g.root),
            x:g.win.screenX, y:g.win.screenY, width:g.win.innerWidth, height:g.win.innerHeight
        }));
    },

    restorePanelWindows(layout) {
        const old = groups(this);
        this.panelWindows.clear();
        this.applyDockLayout();
        for (const g of old) g.win.close();
        for (const item of layout.slice(0,16)) {
            if (!Array.isArray(item?.ids)) continue;
            const available = new Set(item.ids.filter(id => typeof id === "string" && id !== "comfyGraph" &&
                !this.panelWindows.has(id) && (id === view || this._dockKnown(id)) && panel(this,id)));
            if (!available.size) continue;
            const group = this.newPanelWindow(item);
            if (!group) continue;
            // Accept the original flat window format as well as nested splits.
            if (DT.isSplit(item.root)) group.root = DT.cleanCopy(item.root);
            const take = split => {
                split.children = split.children.filter(n => {
                    if (DT.isSplit(n)) { take(n); return true; }
                    return DT.isPanel(n) && available.delete(n.id);
                });
            };
            take(group.root);
            for (const id of available) {
                const size = item.weights?.[item.ids.indexOf(id)];
                group.root.children.push({id,size:Number.isFinite(size) && size > 0 ? size : 1});
            }
            prune(group.root);
            for (const n of DT.panels(group.root)) this.panelWindows.set(n.id,group);
        }
        this.applyDockLayout();
    },
};

// Satellite trees have no mandatory viewport, unlike the main dock.
function prune(split) {
    split.children = split.children.flatMap(n => {
        if (!DT.isSplit(n)) return [n];
        prune(n);
        if (!n.children.length) return [];
        if (n.children.length > 1) return [n];
        const child = n.children[0];
        child.size = n.size || 1;
        return [child];
    });
    DT.regroupTabs(split);
}
