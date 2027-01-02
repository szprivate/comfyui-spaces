import * as DT from "./imageViewer_dockTree.js";
import { graphHost } from "./imageViewer_graphWindow.js";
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
        const badge = this.engineBadge = document.createElement("span");
        badge.className = "ws-engine";
        badge.setAttribute("role", "status");
        // ComfyUI_frontend (GPL-3.0), packages/design-system/src/icons/comfy-c.svg
        badge.innerHTML = `<svg aria-hidden="true" viewBox="0 0 8 9">
  <path d="M1.82148 8.68376C1.61587 8.68376 1.44996 8.60733 1.34177 8.46284C1.23057 8.31438 1.20157 8.10711 1.26219 7.89434L1.50561 7.03961C1.52502 6.97155 1.51151 6.89831 1.46918 6.8417C1.42684 6.7852 1.3606 6.75194 1.29025 6.75194H0.590376C0.384656 6.75194 0.21875 6.67562 0.110614 6.53113C-0.000591531 6.38256 -0.0295831 6.17529 0.0310774 5.96252L0.867308 3.03952L0.959638 2.71838C1.08375 2.28258 1.53638 1.9284 1.96878 1.9284H2.80622C2.90615 1.9284 2.99406 1.86177 3.02157 1.76508L3.29852 0.79284C3.4225 0.357484 3.87514 0.0033043 4.30753 0.0033043L6.09854 0.000112775L7.40967 0C7.61533 0 7.78124 0.0763259 7.88937 0.220813C8.00058 0.369269 8.02957 0.576538 7.96895 0.78931L7.59405 2.10572C7.4701 2.54096 7.01746 2.89503 6.58507 2.89503L4.79008 2.89844H3.95292C3.8531 2.89844 3.7653 2.96496 3.73762 3.06155L3.03961 5.49964C3.02008 5.56781 3.03359 5.64127 3.07604 5.69787C3.11837 5.75437 3.18461 5.78763 3.2549 5.78763C3.25507 5.78763 4.44105 5.78532 4.44105 5.78532H5.7483C5.95396 5.78532 6.11986 5.86164 6.228 6.00613C6.33921 6.1547 6.3682 6.36197 6.30754 6.57474L5.93263 7.89092C5.80869 8.32628 5.35605 8.68034 4.92366 8.68034L3.12872 8.68376H1.82148Z" fill="currentColor"/>
</svg>`;
        const availability = online => {
            if (badge.dataset.online === String(online)) return;
            const label = online ? "ComfyUI connected" : "ComfyUI unavailable";
            badge.dataset.online = String(online);
            badge.setAttribute("aria-label", label);
            badge.title = label + " · " + location.origin + " · Engine settings (Ctrl/Cmd + ,)";
        };
        availability(!api.socket || api.socket.readyState === WebSocket.OPEN);
        api.addEventListener("reconnecting", () => availability(false));
        api.addEventListener("reconnected", () => availability(true));
        api.addEventListener("status", e => availability(!!e.detail));
        window.addEventListener("pagehide", () => {
            const windows = groups(this);
            this.panelWindows.clear();
            for (const g of windows) g.win.close();
        }, {once:true});
        const style = document.createElement("style");
        style.textContent = "#undock-btn, #close-panel-btn { display:none !important }";
        this.shadowRoot.append(style);

        this.syncGraphHost = graphHost(this,slot);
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
        this.setupGraphDropTarget(win);
        const doc = win.document;
        doc.title = "Spaces · Window " + this.nextWindow++;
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
            :host {display:block!important;position:fixed!important;z-index:1!important;inset:0!important;width:100vw!important;height:100vh!important}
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
        if (!panel(this,id)) return;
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
            .filter(it => it.id !== id);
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
        const graph = this.panelWindows.get("comfyGraph");
        this.graphOpen = this.isPanelFront("comfyGraph") && (!!graph || !this._dockMaxId || this._dockMaxId === "comfyGraph");
        this.syncGraphHost(graph?.win || window);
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
            const available = new Set(item.ids.filter(id => typeof id === "string" &&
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
