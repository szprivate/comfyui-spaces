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

    panelWindowActions(id) {
        return [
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
            :host {display:block!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important}
            .panel-container {display:flex!important;position:fixed!important;inset:0!important;
                width:100vw!important;height:100vh!important;transform:none!important}
            .satellite {display:flex;flex:1;min-width:0;min-height:0;gap:4px;overflow:auto}
            .satellite > section {display:flex;flex-direction:column;min-width:140px;min-height:100px;
                flex:1 1 0;overflow:hidden}
            .satellite > section {position:relative}
            .pane-divider {position:absolute;inset:0 0 0 auto;width:6px;cursor:col-resize;z-index:10;touch-action:none}
            .satellite[style*="column"] .pane-divider {inset:auto 0 0;height:6px;width:auto;cursor:row-resize}
            section:last-child > .pane-divider {display:none}
            .satellite > section > header {display:flex;gap:6px;align-items:center;padding:5px}
            .satellite > section > header > span {flex:1}
            .satellite > section > :last-child {flex:1 1 0!important;display:flex!important;
                width:100%!important;height:auto!important;max-width:none!important;max-height:none!important;min-width:0!important;min-height:0!important;order:1!important}
            .satellite > section > div > .panel-titlebar {display:none!important}
        `;
        shadow.append(container,style);
        const row = doc.createElement("div");
        row.className = "satellite";
        row.style.flexDirection = vertical ? "column" : "row";
        container.append(row);
        const group = {win,container,row};
        // Keep a split's proportions as the window changes size or orientation.
        row.addEventListener("pointerdown", e => {
            const handle = e.target.closest(".pane-divider");
            if (!handle) return;
            const a = handle.parentNode, b = a.nextElementSibling;
            if (!b) return;
            const vertical = row.style.flexDirection === "column";
            const axis = vertical ? "clientY" : "clientX";
            const size = vertical ? "clientHeight" : "clientWidth";
            const start = e[axis], length = a[size], total = length + b[size];
            const weight = Number(a.style.flexGrow) + Number(b.style.flexGrow);
            handle.setPointerCapture(e.pointerId);
            handle.onpointermove = ev => {
                const f = Math.max(.1, Math.min(.9, (length + ev[axis] - start) / total));
                a.style.flexGrow = weight * f;
                b.style.flexGrow = weight * (1-f);
            };
            handle.onlostpointercapture = () => {
                handle.onpointermove = null;
                this.queuePersistViewerState?.();
            };
        });
        win.addEventListener("pagehide", () => {
            const before = this.panelWindows.size;
            for (const id of ids(this,group)) this.panelWindows.delete(id);
            if (this.isConnected && this.panelWindows.size !== before) this.windowsChanged();
        }, {once:true});
        win.addEventListener("resize", () => this.queuePersistViewerState?.());
        return group;
    },

    movePanel(id, target, layout = {}) {
        const el = panel(this,id);
        if (!el || id === "comfyGraph") return;
        const old = this.panelWindows.get(id);
        const group = target === undefined ? this.newPanelWindow(layout) : target;
        if (target === undefined && !group) return;
        if (old) {
            const section = el.closest("section");
            this.panelWindows.delete(id);
            section?.remove();
        }
        if (group) {
            const doc = group.win.document;
            const section = doc.createElement("section");
            const header = doc.createElement("header");
            const title = doc.createElement("span");
            title.textContent = id === view ? "Main view" : el.querySelector(".pt-name")?.textContent || id;
            header.append(title);
            const action = (name,fn) => {
                const b = doc.createElement("button");
                b.textContent = name;
                b.onclick = fn;
                header.append(b);
            };
            action("Arrange", () => {
                const s = group.row.style;
                s.flexDirection = s.flexDirection === "column" ? "row" : "column";
                this.windowsChanged();
            });
            const move = doc.createElement("select");
            const populate = () => {
                move.replaceChildren(new Option("Move…",""));
                move.actions = this.panelWindowActions(id);
                move.actions.forEach((a,i) => move.add(new Option(a.label,String(i))));
            };
            populate();
            move.onpointerdown = populate;
            move.onchange = () => move.actions[move.value]?.run();
            header.append(move);
            action("Return", () => this.movePanel(id,null));
            const handle = doc.createElement("div");
            handle.className = "pane-divider";
            const weight = layout.weights?.[layout.ids.indexOf(id)];
            section.style.flexGrow = Number.isFinite(weight) && weight > 0 ? weight : 1;
            section.append(header,handle,el);
            group.row.append(section);
            this.panelWindows.set(id,group);
        }
        this.windowsChanged();
        if (old && !ids(this,old).length) old.win.close();
        return group;
    },

    windowsChanged() {
        this.applyDockLayout();
        this.queuePersistViewerState?.();
    },

    syncPanelWindows() {
        this.graphOpen = this.isPanelFront("comfyGraph");
        for (const group of groups(this)) {
            group.container.className = this.container.className;
            group.container.style.cssText = this.container.style.cssText;
            group.container.dataset.space = this.container.dataset.space || "";
        }
    },

    windowLayout() {
        return groups(this).filter(g => !g.win.closed).map(g => ({
            weights:[...g.row.children].map(section => Number(section.style.flexGrow)),
            ids:ids(this,g), vertical:g.row.style.flexDirection === "column",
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
            let group;
            for (const id of item.ids) {
                if (typeof id !== "string" || this.panelWindows.has(id) || !panel(this,id)) continue;
                group = this.movePanel(id,group,item);
            }
        }
    },
};
