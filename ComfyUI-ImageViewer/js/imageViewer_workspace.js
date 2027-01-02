import { spaceIconSvg } from "./imageViewer_spaceIcons.js";
import { app } from "../../scripts/app.js";
// The workspace owns presentation. The dock tree still owns panel placement,
// and the commands below use the same handlers as menus and key bindings.
import { VIEWER_ACTIONS, runViewerAction, viewerActionKeyLabel } from "./imageViewer_keymap.js";
import { openPreferences } from "./spacesSettings.js";
import { PREF, pref, setPref } from "./imageViewer_settings.js";
import { notice } from "./imageViewer_exportUI.js";

import { sidebarGroups } from "./imageViewer_dockTree.js";
const paths = {
    comfyGraph:"M3 4h7v6H3zM14 14h7v6h-7zM10 7c7 0-3 10 4 10",
    search:"M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
    sliders:"M3 7h6m4 0h8M3 17h10m4 0h4M9 4h4v6H9zM13 14h4v6h-4z",
    history:"M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2",
    browser:"M3 6h7l2 2h9v12H3z", params:"M3 4h18v16H3zM14 4v16",
    compare:"M12 3v18M4 5h16v14H4zM7 8v8",
    roto:"M5 18C5 7 11 5 19 5M3 16h4v4H3zM17 3h4v4h-4z",
    sam3:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    sam3box:"M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M10 12h4M12 10v4",
    annotate:"M4 16 16 4l4 4L8 20H4zM14 6l4 4",
    transform:"M6 4h12M6 20h12M4 6v12M20 6v12M2 2h4v4H2zM18 2h4v4h-4zM2 18h4v4H2zM18 18h4v4h-4z",
    text:"M4 7V4h16v3M12 4v16M8 20h8", rect:"M3 5h18v14H3z",
    ellipse:"M2 12a10 8 0 1 0 20 0a10 8 0 1 0-20 0",
    list:"M4 5h16M4 12h16M4 19h16", pin:"M8 3h8l-1 8 4 4H5l4-4zM12 15v6",
    menu:"M3 6h18M3 12h18M3 18h18",
};
function el(parent, tag, cls, text = "") {
    const node = parent.ownerDocument.createElement(tag);
    node.className = cls;
    node.textContent = text;
    parent.append(node);
    return node;
}
function drawIcon(b,icon) {
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[icon]}"/></svg>`;
}
function button(parent, icon, title, action) {
    const b = el(parent, "button", "ws-button ws-" + icon);
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    if (icon === "agentChat") b.innerHTML = spaceIconSvg("agent");
    else if (paths[icon]) drawIcon(b,icon);
    else b.textContent = "•••";
    b.onclick = e => { e.stopPropagation(); action(b); };
    return b;
}
// Delegation also covers tools mounted later by a Space. Keep the hit targets
// stationary while the glyphs grow, with the label outside the scrolling strip.
function railLabels(rail) {
    const tip = el(rail.parentNode,"div","ws-rail-tip");
    tip.setAttribute("aria-hidden","true");
    const names = {history:"History",browser:"Files",params:"Inspector",agentChat:"Agent",
        comfyGraph:"Graph",sam3:"Points",sam3box:"Boxes",translate:"Move",
        space:"Axes",pivot:"Pivot",measure:"Measure",snap:"Snap",walk:"Walk",
        wand:"Wand",fill:"Fill",spot:"Heal",penadd:"Insert",pathdirect:"Anchors"};
    let current, title, suppliedLabel;
    function hide() {
        tip.classList.remove("show");
        if (current && !current.title && title) current.title = title;
        if (current && suppliedLabel && current.getAttribute("aria-label") === title) current.removeAttribute("aria-label");
        current = null;
    }
    function show(e) {
        if (e.pointerType === "touch") return;
        const b = e.target.closest("button");
        if (b === current) return;
        hide();
        if (!b || !rail.contains(b)) return;
        current = b;
        title = b.title;
        const text = title || b.getAttribute("aria-label") || b.dataset.tool || b.textContent;
        const word = text.trim().replace(/^Add /,"").split(/[\s(:·]/)[0];
        const label = b.matches(".ws-pin") ? (b.getAttribute("aria-pressed") === "true" ? "Unpin" : "Pin")
            : b.matches(".ws-menu") ? "Panels" : b.matches(".model-snap-more") ? "Targets"
            : b.matches(".paint-swatch.bg") ? "Background" : b.matches(".paint-swatch.fg") ? "Foreground"
            : b.matches(".paint-tools .quick") ? "Mask" : word;
        tip.textContent = names[b.dataset.panel] || names[b.dataset.tool] || label;
        suppliedLabel = !!title && !b.hasAttribute("aria-label");
        if (!tip.textContent) return;
        if (suppliedLabel) b.setAttribute("aria-label",title);
        b.title = "";
        const area = rail.parentNode.getBoundingClientRect(), r = b.getBoundingClientRect();
        tip.style.left = (rail.getBoundingClientRect().right - area.left + 7) + "px";
        tip.style.top = (r.top + r.height/2 - area.top) + "px";
        tip.classList.add("show");
    }
    rail.addEventListener("pointerover", show);
    rail.addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) show(e); });
    for (const event of ["pointerleave","pointerdown","focusout","scroll"]) {
        rail.addEventListener(event, hide, event === "scroll");
    }
    return hide;
}

function popup(panel, anchor, entries) {
    const r = anchor.getBoundingClientRect();
    return panel._previzOpenMenu(entries, r.left, r.bottom + 3, anchor, "ws-popup");
}
const settingsKey = "Spaces.workspace.controls";
function preferences() {
    try { return JSON.parse(localStorage.getItem(settingsKey)) || {}; } catch { return {}; }
}
function check(on, label) { return (on ? "✓ " : "") + label; }

export const WorkspaceMixin = {
    initWorkspace() {
        const c = this.container;
        this._workspacePrefs = preferences();
        c.dataset.density = pref(PREF.density) || "standard";
        const q = s => c.querySelector(s);
        const top = q(".tab-buttons");
        const actions = el(top, "div", "ws-actions");
        if (this.engineBadge) actions.append(this.engineBadge);
        const contextPin = q("#context-pin");
        drawIcon(contextPin, "pin");
        contextPin.after(actions);
        button(actions, "search", "Search commands", () => this.openCommands());
        actions.append(q(".layout-picker-wrap"));
        button(actions, "sliders", "Workspace options", b => popup(this, b, this.workspaceOptions()));

        const display = el(this.dockViewEl, "div", "ws-display");
        this.dockViewBody.before(display);
        display.append(q("#fit-btn"), q("#zoom-sel"), this.exposureControl);
        // The view header stays visible even when a space replaces the display bar.
        const header = this.dockViewEl.querySelector(".view-titlebar");
        const modes = el(header, "div", "ws-modes");
        header.querySelector(".pt-add").before(modes);
        modes.onpointerdown = e => e.stopPropagation(); // Header buttons must not drag the dock.
        for (const [tool,b] of Object.entries(this._toolBtns || {})) {
            if (paths[tool]) drawIcon(b,tool);
        }
        button(display,"compare","Cycle compare modes",() => this.cycleCompareMode());
        for (const id of ["overlays-btn","overlays-more-btn","frame-mask-btn","frame-mask-more-btn"]) {
            modes.append(q("#" + id));
        }
        modes.append(this.fullscreenBtn);
        const info = el(this.dockViewEl, "div", "ws-info");
        info.append(this.shapeOverlay, this.pathBar);
        this.pathBar.tabIndex = 0;
        this.pathBar.setAttribute("role", "button");
        this.pathBar.onclick = () => this.workspacePath();
        this.pathBar.onkeydown = e => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.workspacePath(); }
        };
        // Keep original button handlers for shortcuts, plug-ins and secondary menus.
        const secondary = el(c, "div", "ws-secondary");
        secondary.hidden = true;
        for (const id of ["help-btn","history-toggle-btn","browser-toggle-btn","clear-cache-btn","refresh"]) {
            secondary.append(q("#" + id));
        }
        this.workspaceHistory();
        this.workspaceInspector();
        this.workspaceRails();
        this.applyWorkspaceOptions();
        this.barGroupsSync();
    },

    workspaceNavigation() {
        const bar = this._spaceBar;
        const buttons = [...bar.children];
        const menu = button(bar, "menu", "Application menus", b => popup(this, b, buttons.map(item => ({
            label: item.textContent, run: () => this.previzMenuBarOpen(item.dataset.menu,
                Object.assign(b, { _entries: item._entries }), false),
        }))));
        bar.prepend(menu);
    },

    workspaceAgentState() {
        const agent = this._wsAgent;
        if (!agent) return;
        const state = window.agentYPanelHost?.status?.() || "offline";
        agent.dataset.status = state;
        const label = "Agent · " + state;
        if (agent.title) agent.title = label;
        agent.setAttribute("aria-label", label);
    },

    workspaceView(a) {
        const kind = this._tabSpaceKind(this.activeTab) || "viewer";
        if (kind === "automation") return this._vtState().tabs[this.activeTab]?.ui?.viewMenu() ||
            [{ label:"Loading graph…", disabled:true }];
        if (kind === "farm") {
            const rec = this._farmRec();
            return ["Machines","Queue","Storage","Setup"].map(name => ({
                label:check(rec?.view === name.toLowerCase(),name),
                run:() => this._farmView(rec,name.toLowerCase()),
            }));
        }
        const editor = this._spaceRecord(kind)?.editor;
        if (kind === "motion") return [{label:"Fit picture", run:() => editor.fitPicture()}];
        const viewer = kind === "viewer", edit = kind === "edit";
        return [
            ...(viewer ? [
                { label: "Cycle compare modes", run: () => this.cycleCompareMode() },
                { label: "Full screen", keys:"Shift+F", run: () => this.toggleFullscreen() },
            ] : []),
            ...(edit ? [{label:"Dual viewer", run:() => this.editSrcViewerMode()}] : []),
            ...(kind === "comp" ? [
                { label:"Fit picture", disabled:!editor, run:() => editor.fitPicture() },
                { label:"Fit node graph", disabled:!editor, run:() => editor.frameAll() },
            ] : [{ label: "Fit to screen", run: () => this.fitView() }]),
            ...this.workspaceDisplayMenu(a,!edit),
        ];
    },

    workspaceDisplayMenu(a, overlays = true) {
        return [
            ...(overlays ? [{ label: check(this.showOverlays, "Overlays"), run: () => this.toggleOverlays() },
                { label: "Overlay options…", run: () => this._overlaysMenu(null, a) }] : []),
            { label: "Framing mask…", run: () => this._frameMaskMenu(null, a) },
            { label: "Sound options…", run: () => this._viewerAudioMenu(a) },
        ];
    },

    openHotkeyEditor() { return openPreferences("hotkeys"); },

    workspaceToolsMenu(a) {
        return [
            { label: "Engine settings…", run: () => openPreferences() },
            { label: "Project context…", run: () => this.container.querySelector("#context-button").click() },
            { label: "Panel layout…", run: () => this.selectMenuOpen(this.layoutSel, a) },
            { label: "Workspace options…", run: () => popup(this, a, this.workspaceOptions(false)) },
            "-",
            { label: "Queue prompt", run: () => this.container.querySelector("#refresh").click() },
            { label: "Clear viewer temp files", run: () => this.container.querySelector("#clear-cache-btn").click() },
        ];
    },

    workspaceOptions(includeEngine = true) {
        return [
            ...(includeEngine ? [{label:"Engine settings…", run:() => openPreferences()}] : []),
            { label: "ComfyUI settings…", run: () => {
                if (app.extensionManager?.command?.execute) return app.extensionManager.command.execute("Comfy.ShowSettingsDialog");
                if (app.ui?.settings?.show) return app.ui.settings.show();
                notice("info","Settings","ComfyUI settings are unavailable.");
            }},
            { head: "Interface density" },
            ...["compact", "standard", "comfortable"].map(d => ({
                label: check(this.container.dataset.density === d, d[0].toUpperCase() + d.slice(1)),
                run: () => { this.container.dataset.density = d; setPref(PREF.density, d); },
            })),
            { head: "Workspace" },
            { label: check(this._workspacePrefs.auto !== false && !this._wsManualLayout,"Adapt sidebars to width"),
                run: () => {
                    const value = this._wsManualLayout || this._workspacePrefs.auto === false;
                    this._wsManualLayout = false;
                    this.workspaceSet("auto",value);
                }},
            ...["left","right"].map(side => ({
                label: check(this._workspacePrefs[side], "Pin " + side + " panels across Spaces"),
                run: () => this.workspaceSet(side, !this._workspacePrefs[side]),
            })),
            ...Object.entries({ playback: "Playback on stills", tools: "Drawing tools",
                exposure: "Exposure and colour", masks: "Overlays and framing", info: "Media information",
                badges: "Thumbnail badges" }).map(([key,label]) => ({
                label: check(this._workspacePrefs[key] !== false, label),
                run: () => this.workspaceSet(key, this._workspacePrefs[key] === false),
            })),
        ];
    },

    workspaceSet(key, value) {
        this.workspaceUpdate({[key]: value});
    },

    workspaceUpdate(changes) {
        Object.assign(this._workspacePrefs, changes);
        try { localStorage.setItem(settingsKey, JSON.stringify(this._workspacePrefs)); } catch {}
        this.applyWorkspaceOptions();
    },

    applyWorkspaceOptions() {
        for (const key of ["playback","tools","exposure","masks","info","badges"]) {
            this.container.classList.toggle("ws-hide-" + key, this._workspacePrefs[key] === false);
        }
        this.syncWorkspaceRails();
    },

    workspacePath() {
        const path = this.pathBar.title;
        const dialog = el(this.container, "dialog", "ws-dialog");
        el(dialog, "strong", "", "Media location");
        el(dialog, "p", "ws-path", path);
        if (this.shapeOverlay.title && !this._modelMode) el(dialog,"p","",this.shapeOverlay.title);
        const copy = el(dialog, "button", "", "Copy path");
        copy.onclick = async () => {
            try { await dialog.ownerDocument.defaultView.navigator.clipboard.writeText(path); dialog.close(); }
            catch { copy.textContent = "Select the path above to copy"; }
        };
        if (/^(?:[A-Za-z]:[\\/]|[\\/])/.test(path)) {
            el(dialog,"button","","Show folder").onclick = () => {
                dialog.close();
                this.setPanelDocked("browser",true);
                this.browseTo(path.slice(0,Math.max(path.lastIndexOf("/"),path.lastIndexOf("\\"))+1));
            };
        }
        el(dialog, "button", "", "Close").onclick = () => dialog.close();
        dialog.onclose = () => dialog.remove();
        dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
        dialog.showModal();
    },

    workspacePanelMenu(bar, id) {
        const more = button(bar, "more", "Panel options", b => {
            if (b.classList.contains("open") && this._previzAddMenu) {
                this._previzCloseAddMenu();
                return;
            }
            const group = this.panelWindows?.get(id);
            if (group) return popup(this,b,this.windowPanelMenu(id,group));
            const control = cls => bar.querySelector(".pt-" + cls);
            const items = [];
            for (const [key,label] of [["switch","Change panel…"],["add","Add panel…"],["max","Maximise / restore"],
                ["fold","Collapse / expand"],["close","Close panel"]]) {
                const target = control(key);
                if (!target || target.disabled) continue;
                items.push({label, run: () => {
                    if (key === "add") this._dockAddMenu(id,b);
                    else if (key === "switch") {
                        if (bar.classList.contains("view-titlebar")) this._dockViewMenu(b);
                        else this._dockSwitchMenu(id,b);
                    } else if (key === "close" && Object.values(sidebarGroups).some(ids => ids.includes(id))) {
                        this.workspaceOpenPanel(id);
                    } else target.click();
                }});
            }
            const base = id.split("@")[0];
            if (this._dockCanMulti(base)) {
                for (const [side,label] of [["bottom","Duplicate below"],["right","Duplicate beside"]]) {
                    items.splice(2,0,{label,run: () => this.dockNewInstance(base,id,side)});
                }
            }
            if (this.panelWindows) items.unshift(...this.panelWindowActions(id));
            popup(this,b,items);
        });
        more.onpointerdown = e => e.stopPropagation();
    },

    // Seat the original controls so shortcuts, alternate clicks and active states stay in sync.
    workspaceTools(space, ...controls) {
        const strip = this._wsTools;
        if (!strip) return;
        let group = strip.querySelector('[data-tools="' + space + '"]');
        if (!group) {
            group = el(strip, "div", "ws-tool-group");
            group.dataset.tools = space;
        }
        if (group.childNodes.length !== controls.length || controls.some((b, i) => group.childNodes[i] !== b)) {
            group.replaceChildren(...controls);
        }
        this.syncWorkspaceTools();
    },

    workspaceCreationTools(space, editor) {
        if (!this._wsTools) return;
        if (!editor) return this.workspaceTools(space);
        const tools = this.container.ownerDocument.createElement("div");
        tools.className = "ws-create";
        const comp = space === "comp";
        const items = comp ? [["transform","Transform"], ["roto","Roto"], ["annotate","Paint"]]
                           : [["text","Text"], ["rect","Rectangle"], ["ellipse","Ellipse"]];
        for (const [icon, label] of items) {
            button(tools, icon, "Add " + label + (comp ? " node" : " layer"), () => {
                if (comp) editor.addNodeAt(label.toLowerCase());
                else editor.addLayer(icon);
            });
        }
        this.workspaceTools(space, tools);
        // A scene can finish loading after the tab first built its menus.
        this._syncSpaceMenus();
    },

    syncWorkspaceTools() {
        const strip = this._wsTools;
        if (!strip) return;
        const space = this.container.dataset.space || "viewer";
        const plate = space === "3d" && this.isPanelFront("mmPlate");
        const active = plate ? "matchmove" : space;
        if (strip.dataset.active !== active) {
            this._hideRailLabel?.();
            strip.dataset.active = active;
            strip.scrollTop = 0;
        }
        for (const group of strip.children) {
            const kind = group.dataset.tools;
            const hidden = kind !== active && !(kind === "3d" && plate && !this.isViewBehind());
            if (group.hidden !== hidden) group.hidden = hidden;
        }
    },

    workspaceRails() {
        const main = this.container.querySelector(".main-area");
        // A single navigation strip controls both sides of the dock tree.
        const rail = el(main,"div","ws-rail ws-left");
        this._hideRailLabel = railLabels(rail);
        const body = el(rail,"div","ws-rail-body");
        this._wsRails = {};
        for (const [side,ids] of Object.entries(sidebarGroups)) {
            const group = el(body,"div","ws-panel-buttons");
            group.dataset.side = side;
            // Keep each side's drawer shortcut for panels without dedicated buttons.
            button(group,"menu","Show " + side + " panels", () => {
                const drawer = this.railEl[side];
                this._wsDrawer = drawer === this._wsDrawer ? null : drawer;
                this.syncWorkspaceRails();
            });
            for (const id of ids) {
                const b = button(group,id,({history:"History",browser:"Files",params:"Inspector",agentChat:"Agent"})[id],
                    () => this.workspaceOpenPanel(id));
                b.dataset.panel = id;
                if (id === "agentChat") this._wsAgent = b;
            }
            if (side === "left" && this.comfyGraphPanel) {
                const graph = button(group,"comfyGraph","ComfyUI Graph", () => this.togglePanelDocked("comfyGraph"));
                graph.dataset.panel = "comfyGraph";
            }
            this._wsRails[side] = group;
        }
        this._wsPin = button(rail,"pin","Pin both sides across Spaces", () => {
            const {left, right} = this._workspacePrefs;
            const on = !(left && right);
            this.workspaceUpdate({left:on, right:on});
        });
        this._wsTools = el(body, "div", "ws-tools");
        this._wsTools.setAttribute("role", "group");
        this._wsTools.setAttribute("aria-label", "Space tools");
        this.workspaceTools("viewer", this._toolbar);
        this.workspaceAgentState();
        main.addEventListener("pointerdown", e => {
            if (this._wsDrawer && !e.target.closest(".ws-drawer,.ws-rail,.stack-splitter")) {
                this._wsDrawer = null;
                this.syncWorkspaceRails();
            }
        });
        this._wsResize = new ResizeObserver(() => this.syncWorkspaceRails());
        this._wsResize.observe(main);
        // The Agent extension mounts lazily and can run in ComfyUI's sidebar.
        this.watchWorkspaceStatus();
    },

    watchWorkspaceStatus() {
        clearInterval(this._wsStatusTimer);
        this._wsStatusTimer = setInterval(() => {
            if (this.container.isConnected && this.container.clientWidth) this.workspaceAgentState();
        }, 2000);
    },

    workspaceOpenPanel(id) {
        if (this.panelWindows?.has(id)) return this.setPanelDocked(id,true);
        const node = this._dockPanelEl(id);
        const drawer = node?.closest(".ws-auto");
        const close = this.isPanelFront(id) && (!drawer || drawer.classList.contains("ws-drawer"));
        if (close && drawer) {
            this._wsDrawer = null;
        } else if (close) {
            // Close the sidebar slot without exposing another tab underneath.
            // Independent splits and custom panels retain their own visibility.
            const group = Object.values(sidebarGroups).find(ids => ids.includes(id)) || [id];
            const found = this._dockEntry(id);
            for (const mate of this._dockTabMates(found)) {
                if (group.includes(mate.id)) mate.hidden = true;
            }
            this.setPanelDocked(id,false);
        } else {
            if (!this.isPanelDocked(id)) this.setPanelDocked(id,true);
            else this.dockTabFront(id);
            this._wsDrawer = node?.closest(".ws-auto");
        }
        this.syncWorkspaceRails();
    },

    syncWorkspaceRails() {
        if (!this._wsRails || !this.railEl) return;
        const width = this.container.clientWidth;
        if (!width) return;
        const prefs = this._workspacePrefs;
        // A maximised panel must not be hidden with its usual rail.
        const maximised = this.container.querySelector(".dock-max");
        if (this._wsDrawer && !this._wsDrawer.isConnected) this._wsDrawer = null;
        this.syncWorkspaceTools();
        const compact = width < 900;
        this.container.classList.toggle("compact-workspace",compact);
        this.container.querySelector(".transport")?.classList.toggle("compact-tools",compact);
        const both = prefs.left && prefs.right;
        const one = !!prefs.left !== !!prefs.right;
        this._wsPin.setAttribute("aria-pressed", one ? "mixed" : String(!!both));
        this._wsPin.title = both ? "Unpin both sides" : one
            ? (prefs.left ? "Left" : "Right") + " panels pinned · Click to pin both sides"
            : "Pin panel sizes and visibility on both sides across Spaces";
        for (const side of ["left","right"]) {
            const rail = this.railEl[side];
            const buttons = this._wsRails[side];
            // Custom splits containing the picture must always stay on screen.
            const auto = rail && !rail.contains(maximised) && !rail.contains(this.dockViewEl) && prefs.auto !== false &&
                !this._wsManualLayout && !prefs[side] && width < (side === "left" ? 1200 : 900);
            // Only show a group shortcut for panels without their own button.
            buttons.querySelector(".ws-menu").hidden = !auto || !this.dockPanelEntries().some(entry =>
                !entry.hidden && !entry.behind && rail.contains(this._dockPanelEl(entry.id)) &&
                ![...buttons.querySelectorAll("[data-panel]")].some(b => b.dataset.panel === entry.id));
            if (rail) {
                // Keep the open drawer across resizes. A wider window shows
                // the same rail inline until the window narrows again.
                rail.classList.toggle("ws-auto",!!auto);
                rail.classList.toggle("ws-drawer",!!auto && rail === this._wsDrawer);
                rail.dataset.wsSide = side;
            }
            for (const b of buttons.querySelectorAll("[data-panel]")) {
                const panel = this._dockPanelEl(b.dataset.panel);
                const visible = this.isPanelFront(b.dataset.panel) && !panel?.closest(".ws-auto:not(.ws-drawer)");
                b.setAttribute("aria-pressed",!!visible);
            }
        }
    },

    workspaceHistory() {
        const strip = this.historyStrip;
        const controls = el(this.historyPanel,"div","ws-history");
        strip.before(controls);
        controls.onclick = e => e.stopPropagation();
        const search = el(controls,"input","ws-filter");
        search.type = "search";
        search.placeholder = "Search history";
        search.setAttribute("aria-label",search.placeholder);
        const footer = this.historyPanel.querySelector(".history-footer");
        const toggle = button(controls,"list","Toggle list or grid", b => {
            const list = strip.classList.toggle("ws-list");
            b.setAttribute("aria-pressed",list);
            this.workspaceSet("list",list);
        });
        if (this._workspacePrefs.list) toggle.click();
        button(controls,"more","History options", () => footer.classList.toggle("ws-expanded"));
        const size = el(footer,"input","ws-size");
        size.type = "range";
        size.min = 60; size.max = 240; size.value = this._workspacePrefs.thumb || 110;
        size.title = "Thumbnail size";
        const resize = () => strip.style.setProperty("--ws-thumb",size.value + "px");
        resize();
        size.oninput = resize;
        size.onchange = () => this.workspaceSet("thumb",size.value);
        footer.onclick = e => e.stopPropagation();
        const filter = () => {
            const query = search.value.toLowerCase().trim();
            for (const t of strip.querySelectorAll(".history-thumb")) {
                const hit = !query || (t.title.split("\n")[0] + " " + t.dataset.caption).toLowerCase().includes(query);
                t.classList.toggle("ws-filtered",!hit);
            }
        };
        search.oninput = filter;
        this._wsHistoryWatch = new MutationObserver(filter);
        this._wsHistoryWatch.observe(strip,{childList:true,subtree:true,attributes:true,attributeFilter:["title","data-caption"]});
        filter();
    },

    workspaceInspector() {
        const field = this._wsFilter = el(this.paramsPanel,"input","ws-filter");
        this.paramsContent.before(field);
        field.type = "search";
        field.placeholder = "Find a parameter";
        field.setAttribute("aria-label",field.placeholder);
        field.oninput = () => this.refreshInspector();
        this.refreshInspector();
    },

    refreshInspector() {
        if (!this._wsFilter) return;
        const root = this.paramsContent;
        const query = this._wsFilter.value.trim().toLowerCase().replaceAll("_"," ");
        const pins = new Set(this._workspacePrefs.pins || []);
        const node = this.currentParamNodeId;
        if (node !== this._wsNode) {
            this._wsNode = node;
            this._wsFilter.value = "";
            if (query) return this.refreshInspector();
        }
        const rows = [...root.querySelectorAll(".param-row")];
        this._wsFilter.hidden = rows.length < 5 && !query;
        for (const row of rows) {
            const name = row.dataset.paramName;
            const label = row.querySelector(".param-label");
            if (!label || !name) continue;
            const pin = label.querySelector(".ws-pin") || button(label,"pin","Pin parameter", () => {
                const next = new Set(this._workspacePrefs.pins || []);
                if (next.has(name)) next.delete(name); else next.add(name);
                this.workspaceSet("pins",[...next]);
                this.refreshInspector();
            });
            pin.setAttribute("aria-pressed",pins.has(name));
            row.classList.toggle("ws-pinned",pins.has(name));
            row.classList.toggle("ws-filtered",!label.textContent.toLowerCase().includes(query));
        }
        for (const group of root.querySelectorAll(".param-group")) {
            group.classList.toggle("ws-filtered",!!query && !group.querySelector(".param-row:not(.ws-filtered)"));
            group.classList.toggle("ws-searching",!!query);
        }
    },

    openCommands() {
        const c = this.container;
        if (c.querySelector(".ws-commands[open]")) return;
        const dialog = el(c,"dialog","ws-dialog ws-commands");
        dialog.setAttribute("aria-label","Search commands");
        const search = el(dialog,"input","ws-filter");
        search.placeholder = "Search commands and panels…";
        search.setAttribute("aria-label","Search commands");
        const list = el(dialog,"div","ws-results");
        const commands = VIEWER_ACTIONS.filter(a => a.key !== "Commands" && (a.key !== "ToggleFullscreen" || this.canFullscreen())).map(a => ({
            label:a.label, key:viewerActionKeyLabel(a.key), disabled:a.enabled && !a.enabled(this),
            run:() => runViewerAction(a,this),
        }));
        const add = (group,entries) => {
            for (const e of entries || []) {
                if (!e?.label || e.label === "Search commands…") continue;
                const label = group + " › " + e.label.replace(/^✓\s*/,"");
                if (typeof e.sub === "function") add(label,e.sub());
                else if (Array.isArray(e.sub)) add(label,e.sub);
                else if (e.run) commands.push({...e,label});
            }
        };
        for (const b of this._spaceBar.querySelectorAll("[data-menu]")) {
            try { add(b.textContent,b._entries(this,b)); }
            catch (err) { console.warn("Spaces menu unavailable", b.dataset.menu,err); }
        }
        for (const b of this._spacePicker.querySelectorAll("button")) {
            commands.push({label:"New tab › "+b.textContent,run:() => this.newSpaceTab(b.dataset.space)});
        }
        let index = 0, items = [];
        const select = n => {
            if (!items.length) return;
            items[index]?.classList.remove("current");
            index = (n + items.length) % items.length;
            items[index].classList.add("current");
            items[index].scrollIntoView({block:"nearest"});
        };
        search.oninput = () => {
            list.replaceChildren();
            const terms = search.value.toLowerCase().trim().split(/\s+/);
            items = [];
            for (const cmd of commands) {
                if (!terms.every(t => cmd.label.toLowerCase().includes(t))) continue;
                const b = el(list,"button","",cmd.label);
                if (cmd.key) el(b,"kbd","",cmd.key);
                b.disabled = !!cmd.disabled;
                if (cmd.title) b.title = cmd.title;
                b.onclick = () => {
                    dialog.close();
                    Promise.resolve().then(cmd.run).catch(err => notice("error","Command failed",err.message));
                };
                if (!b.disabled) items.push(b);
            }
            if (!list.children.length) el(list,"p","","No matching commands");
            select(0);
        };
        search.onkeydown = e => {
            if (e.key === "Enter") items[index]?.click();
            else if (e.key === "ArrowUp") select(index-1);
            else if (e.key === "ArrowDown") select(index+1);
            else return;
            e.preventDefault();
        };
        dialog.onclose = () => dialog.remove();
        dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
        dialog.showModal();
        search.focus();
        search.oninput();
    },
};
