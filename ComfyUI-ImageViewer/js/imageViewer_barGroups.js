// Space launchers and the shared File, Edit and Window menus.
import { MENUS } from "./imageViewer_previzMenuBar.js";
import { notice } from "./imageViewer_exportUI.js";
import { recentDocs } from "./imageViewer_recentDocs.js";
import { makeScene } from "./imageViewer_scene3d.js";
import { spaceIconSvg, spaceColor } from "./imageViewer_spaceIcons.js";
import { HISTORY_VIEW_TAB, VIEWER_TAB_LABEL } from "./imageViewer_mixinHistory.js";

// The spaces' own icons (imageViewer_spaceIcons.js): the same ones their tabs show.
const ICONS = {
    viewer: spaceIconSvg("viewer"),
    box: spaceIconSvg("3d"),
    motion: spaceIconSvg("motion"),
    comp: spaceIconSvg("comp"),
    paint: spaceIconSvg("paint"),
    timeline: spaceIconSvg("edit"),
    automation: spaceIconSvg("automation"),
    farm: spaceIconSvg("farm"),
    matchmove: spaceIconSvg("matchmove"),
};
// The space each icon stands for, for its accent colour (SPACE_COLORS).
const ICON_SPACE = { viewer: "viewer", box: "3d", motion: "motion", comp: "comp", paint: "paint", timeline: "edit", automation: "automation", farm: "farm", matchmove: "3d" };
const GROUPS = [
    { id: "comfy", title: "Viewer", icon: "viewer", items: [] },
    { id: "3d", title: "3D", icon: "box", items: [
        { label: "Outliner", id: "previz" },
        { label: "Inspector", id: "params" },
        { label: "Anim Layers", id: "animLayers" },
        { label: "Curve Editor", id: "curves" },
        { label: "Layers", id: "layers3d" },
        { label: "Character Picker", id: "picker" },
        { label: "Dope Sheet", id: "dopeSheet" },
        { label: "Render", id: "render3d" },
        { label: "Virtual Camera", id: "vcam" },
        { label: "AI Render Stack", id: "renderStack" },
        { label: "Clip Sequencer", id: "clips" },
    ] },
    { id: "matchmove", title: "Matchmove", icon: "matchmove", items: [
        { label: "Matchmove guide", id: "mmGuide" },
        { label: "Plate", id: "mmPlate" },
    ] },
    { id: "motion", title: "Motion", icon: "motion", items: [
        { label: "Properties", id: "motionProps" },
        { label: "Timeline", id: "motionTimeline" },
    ] },
    { id: "comp", title: "Comp", icon: "comp", items: [
        { label: "Node Graph", id: "compGraph" },
        { label: "Inspector", id: "params" },
        { label: "Layers", id: "compLayers" },
        { label: "Curve Editor", id: "compCurves" },
        { label: "Dope Sheet", id: "compDope" },
    ] },
    { id: "paint", title: "Paint", icon: "paint", items: [
        { label: "Layers", id: "paintLayers" },
        { label: "Properties", id: "paintProps" },
        { label: "Tool options", id: "paintTool" },
        { label: "Effects", id: "paintEffects" },
        { label: "Generate", id: "paintGenerate" },
        { label: "History", id: "paintHistory" },
    ] },
    { id: "timeline", title: "Timeline", icon: "timeline", items: [
        { label: "Edit", id: "editTimeline" },
        { label: "Effects", id: "editEffects" },
        { label: "Inspector", id: "params" },
        { label: "Mixer", id: "editMixer" },
    ] },
    { id: "automation", title: "Automation", icon: "automation", items: [] },
    { id: "farm", title: "Farm", icon: "farm", items: [] },
];

export const BarGroupsMixin = {

    /**
     * "Open Paint…" / "Open Edit…" / "Open Motion…" / "Open 3D…": the open tab
     * of that kind (the one up, else the first in the bar), else the newest
     * recent file that is still there, else a new empty one.
     * "Open Viewer…" has no document to look for: its tab, and the panels that suit it.
     */
    async spaceOpen(kind) {
        if (this.requestPanelOpen) this.requestPanelOpen();
        if (kind === "automation") {
            const tab = this.vtTabsOf(kind)[0];
            return tab ? this.switchTab(tab.key) : this.automationOpen();
        }
        if (kind === "viewer") return this.viewerSpaceOpen();
        const is = { paint: "isPaintTab", edit: "isEditTab", motion: "isMotionTab", comp: "isCompTab", "3d": "isPrevizTab" }[kind];
        if (!is || !this[is]) return false;
        const ASK = ["paint:", "motion:", "comp:"];   // the tabs that only ask for a document
        const real = (k) => this[is](k) && !!this.allTabs[k] && !ASK.includes(k);
        if (kind === "edit" && this._editTlWant) this._editTlWant("editTimeline", true);
        if (real(this.activeTab)) return true;
        const open = (this.tabOrder || []).find(real);
        if (open) { this.switchTab(open); return true; }
        const last = await this._spaceLastFile(kind);
        if (last) {
            const ok = kind === "paint" ? await this.paintOpen(last, { quiet: true })
                : kind === "edit" ? await this.editTlOpenPath(last)
                : kind === "motion" ? await this.mgOpenFile(last)
                : kind === "comp" ? await this.compOpenFile(last) : false;
            if (ok) return true;
        }
        if (kind === "paint") return this.paintNewBlank();
        if (kind === "edit") return !!this.editTlNew();
        if (kind === "motion") { this.mgBarOpen(); return true; }
        if (kind === "comp") { this.compBarOpen(); return true; }
        return this.previzNewTab();
    },

    /** The newest recent file of `kind` that still exists, or "". */
    async _spaceLastFile(kind) {
        const list = kind === "edit" ? (this.editTlRecent ? this.editTlRecent() : [])
            : (kind === "paint" || kind === "motion" || kind === "comp") ? recentDocs(kind) : [];
        if (!list.length) return "";
        const gone = this._editTlRecentGone ? await this._editTlRecentGone(list.slice(0, 3)) : new Set();
        const n = (p) => String(p || "").replace(/\\/g, "/").toLowerCase();
        return list.slice(0, 3).find((p) => !gone.has(n(p))) || "";
    },

    /**
     * "Open Viewer…": the Viewer tab - made empty when there is none, as "Open 3D…" makes an empty scene - and
     * the space's own panel layout (mixinDock's dockViewerPreset): the picture in the middle, the History on the
     * left, the File browser and the Parameters panel on the right.
     */
    viewerSpaceOpen() {
        const tab = HISTORY_VIEW_TAB;
        if (!this.allTabs[tab]) {
            this.allTabs[tab] = [];
            this.tabLabels[tab] = VIEWER_TAB_LABEL;
            if (!(this.tabOrder || []).includes(tab)) this.tabOrder = [...(this.tabOrder || []), tab];
            this._rebuildTabBar(null);
        }
        if (this.activeTab !== tab) this.switchTab(tab);
        return this.dockViewerPreset ? this.dockViewerPreset() : true;
    },

    /** "Open in 3D" (the History's menu): a 3D asset or a splat in a new 3D scene of its own. */
    async previzOpenAsset(frame) {
        if (!frame || !this._frameIsModel || !this._frameIsModel(frame)) return false;
        if (this.requestPanelOpen) this.requestPanelOpen();
        const name = String(frame.name || frame.filename || frame.path || "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
        this.previzNewTab(name);
        return (await this.previzAddModels([frame])) > 0;
    },

    /** A new, empty 3D scene in a tab of its own (named `name` when given). */
    previzNewTab(name = "") {
        let n = 1;
        while (this.allTabs[`previz:new-${n}`]) n++;
        const key = `previz:new-${n}`;
        this.allTabs[key] = [];
        this.tabLabels[key] = "\u{1F9CA} " + (name || ("3D" + (n > 1 ? " " + n : "")));
        if (!this.tabOrder.includes(key)) this.tabOrder.push(key);
        if (this._setScene) this._setScene(key, makeScene());
        this._previzSelection = null;
        this._rebuildTabBar(null);
        this.switchTab(key);
        return true;
    },

    _initTransportTools() {
        const bar = this.container.querySelector(".transport");
        const doc = bar.ownerDocument;
        const arrow = doc.createElement("button");
        arrow.id = "overlays-more-btn";
        arrow.className = "audio-caret";
        arrow.title = "Overlay options";
        arrow.setAttribute("aria-label", arrow.title);
        this._setIcon(arrow, "icon-chevron-down");
        arrow.onclick = e => this._overlaysMenu(e);
        this.overlaysBtn.after(arrow);

        const trigger = doc.createElement("button");
        trigger.className = "transport-tools";
        trigger.title = "Viewer tools";
        trigger.setAttribute("aria-label", trigger.title);
        trigger.setAttribute("aria-haspopup", "menu");
        this._setIcon(trigger, "icon-more");
        trigger.onclick = () => this._openTransportTools(trigger);
        bar.append(trigger);
    },

    _openTransportTools(trigger) {
        if (this._previzAddMenu?.classList.contains("transport-menu")) {
            this._previzCloseAddMenu();
            return;
        }
        const action = (id, label) => {
            const button = this.container.querySelector("#" + id);
            const on = button.classList.contains("active") || button.classList.contains("on");
            return { label: (on ? "✓ " : "") + label, run: () => button.click(), disabled: button.disabled };
        };
        const picture = this.canFullscreen() || ["edit","3d","comp"].includes(this._tabSpaceKind(this.activeTab));
        const rows = [
            { label: "Panel layout…", run: () => this.selectMenuOpen(this.layoutSel, trigger) },
            ...(picture ? [
                ...(this.isEditTab() ? [] : [action("overlays-btn", "Toggle overlays"),
                { label: "Overlay options…", run: () => this._overlaysMenu(null, trigger) }]),
                action("frame-mask-btn", "Framing mask"),
                { label: "Framing mask options…", run: () => this._frameMaskMenu(null, trigger) },
                action("audio-btn", "Audio playback"),
                { label: "Sound options…", run: () => this._viewerAudioMenu(trigger) },
                "-",
            ] : []),
            ...(this.canFullscreen() ? [action("fullscreen-btn", "Full screen")] : []),
            { label:"File browser", run:() => this.workspaceOpenPanel("browser") },
            { label:"History", run:() => this.workspaceOpenPanel("history") },
            action("refresh", "Queue prompt"),
            action("clear-cache-btn", "Clear viewer temp files"),
        ];
        for (const [id,label] of [["speed-sel","Playback speed"],["loop-sel","Loop mode"]]) {
            const select = this.container.querySelector("#" + id);
            if (picture && !select.offsetWidth) rows.unshift({ label: label + "…", run: () => this.selectMenuOpen(select,trigger) });
        }
        const rect = trigger.getBoundingClientRect();
        this._previzOpenMenu(rows, rect.left, rect.top - 4, trigger, "transport-menu");
    },

    /** One launcher for all spaces. Keep the launcher ahead of the scrolling tabs. */
    _barGroupsBuild() {
        const bar = this.container?.querySelector(".transport");
        if (!bar || !this.tabBar || this._spaceTrigger?.parentElement === this.tabBar) return;
        const doc = bar.ownerDocument;
        this._spacePicker?.remove();
        const trigger = this._spaceTrigger = doc.createElement("button");
        trigger.className = "space-trigger";
        trigger.type = "button";
        trigger.title = "Open a space in a new tab";
        trigger.setAttribute("aria-label", "Spaces");
        trigger.setAttribute("aria-haspopup", "menu");
        trigger.setAttribute("aria-expanded", "false");
        trigger.innerHTML = '<span class="space-current">' + spaceIconSvg('spaces') + '</span><span class="space-label">Spaces</span><span aria-hidden="true">▾</span>';
        this.tabBar.prepend(trigger);

        const menu = this._spacePicker = doc.createElement("div");
        menu.className = "space-picker";
        menu.popover = "auto";
        menu.setAttribute("role", "menu");
        menu.setAttribute("aria-label", "Open a space in a new tab");
        trigger.popoverTargetElement = menu;
        this.container.append(menu);
        // Keep Motion documents and their panels available while creation is agent-only.
        this._barGroups = GROUPS.filter(group => group.id !== "motion").map((group) => {
            const b = doc.createElement("button");
            b.type = "button";
            b.className = "bar-group";
            b.id = "bar-group-" + group.id;
            b.setAttribute("role", "menuitem");
            b.tabIndex = -1;
            b.autofocus = group === GROUPS[0];
            const kind = group.id === "comfy" ? "viewer" : group.id === "timeline" ? "edit" : group.id;
            const title = kind === "edit" ? "Edit" : group.title;
            b.title = title + " — new tab";
            b.innerHTML = ICONS[group.icon];
            b.append(title);
            b.dataset.space = kind;
            b.style.setProperty("--space-color", spaceColor(kind));
            b.addEventListener("click", () => {
                menu.hidePopover();
                this.newSpaceTab(kind);
            });
            menu.append(b);
            return { group, button: b };
        });
        menu.addEventListener("beforetoggle", e => {
            const opening = e.newState === "open";
            trigger.setAttribute("aria-expanded", String(opening));
            if (!opening) return;
            const rect = trigger.getBoundingClientRect();
            const view = bar.ownerDocument.defaultView;
            const above = rect.top >= view.innerHeight - rect.bottom;
            menu.style.left = Math.max(8, Math.min(rect.left, view.innerWidth - 208)) + "px";
            menu.style.bottom = above ? (view.innerHeight - rect.top + 6) + "px" : "auto";
            menu.style.top = above ? "auto" : (rect.bottom + 6) + "px";
            menu.style.maxHeight = (above ? rect.top : view.innerHeight - rect.bottom) - 14 + "px";
        });
        const items = this._barGroups.map(g => g.button);
        trigger.addEventListener("keydown", e => {
            if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            menu.showPopover();
            items[e.key === "ArrowDown" ? 0 : items.length - 1].focus();
        });
        menu.addEventListener("keydown", e => {
            e.stopPropagation();
            const i = items.indexOf(e.target);
            const next = { ArrowDown: (i + 1) % items.length, ArrowUp: (i + items.length - 1) % items.length,
                Home: 0, End: items.length - 1 }[e.key];
            if (next !== undefined) {
                e.preventDefault();
                items[next].focus();
            } else if (e.key === "Escape" || e.key === "Tab") {
                menu.hidePopover();
                trigger.focus();
            }
        });
        const spacer = doc.createElement("div");
        spacer.className = "bar-spacer";
        bar.append(spacer);
        // The button this group stands in for stays where it is, out of
        // sight: its handler and its lit state are still what toggles. History
        // keeps its own button (beside the file browser's): every space uses it.
        if (this.paramsBtn) this.paramsBtn.style.display = "none";
        this.barGroupsSync();
    },

    /**
     * What a panel's switch (the button left of its name, mixinDock's _dockSwitchMenu) offers:
     * the panels that can be up now, by space - the viewer's own ones always, a space's only
     * on its tab. [{ title, items: [{ id, label }] }].
     */
    panelSwitchGroups() {
        const seen = new Set(), out = [];
        const has = (id) => !!(this._dockPanelEl && this._dockPanelEl(id));
        const add = (title, items) => {
            const list = items.filter((it) => has(it.id) && !seen.has(it.id));
            for (const it of list) seen.add(it.id);
            if (list.length) out.push({ title, items: list });
        };
        add("Viewer", [{ id: "comfyGraph", label: "ComfyUI Graph" }, { id: "history", label: "History" }, { id: "browser", label: "Files" },
                       { id: "params", label: "Inspector" }, { id: "agentChat", label: "Agent" }]);
        const kind = this._tabSpaceKind(this.activeTab);
        for (const g of GROUPS) {
            if (ICON_SPACE[g.icon] === kind) add(g.title, g.items);
        }
        return out;
    },

    newSpaceTab(kind) {
        this.requestPanelOpen?.();
        if (kind === "matchmove") {
            this.previzNewTab("Matchmove");
            return this.matchmoveOpen();
        }
        if (kind === "3d") return this.previzNewTab();
        if (kind === "paint") return this.paintNewBlank();
        if (kind === "comp") return this.compNew();
        if (kind === "automation") return this.automationOpen();
        if (kind === "farm") return this.farmOpen(null, true);
        if (kind === "edit") {
            this._editTlWant("editTimeline", true);
            return this.editTlNew();
        }
        const motion = kind === "motion";
        const prefix = motion ? "motion:" : "viewer:";
        let key = motion ? prefix : HISTORY_VIEW_TAB, n = 1;
        while (this.allTabs[key]) key = prefix + ++n;
        const label = (motion ? "Motion" : VIEWER_TAB_LABEL) + (n > 1 ? " " + n : "");
        if (motion) {
            this._mgState().tabs[key] = { path: "", el: null, editor: null };
            this._mgMakeTab(key, label);
        } else {
            this.allTabs[key] = [];
            this.tabLabels[key] = label;
            this.tabOrder.push(key);
            this._rebuildTabBar(null);
        }
        this.switchTab(key);
    },

    spaceRecentEntry(kind) {
        let sub;
        if (kind === "viewer") {
            sub = this.historyStack().slice(0, 10).map((snap, i) => ({
                label: snap[0]?.label || snap[0]?.name || snap[0]?.filename || snap[0]?.path || "Snapshot " + (i + 1),
                run: () => this.openHistorySnapshot(this.historyKey(), this.historyStack().indexOf(snap)),
            }));
        } else if (kind === "farm") {
            const rec = this._farmRec();
            sub = (rec?.data?.jobs || []).slice(0, 10).map(job => ({
                label: job.name + " · " + job.state, run: () => {
                    this._farmView(rec, "queue");
                    const row = [...rec.ui.queue.children].find(r => r.dataset.id === job.id);
                    row?.scrollIntoView({ block: "center" });
                    row?.animate([{ background: "#785635" }, { background: "transparent" }], 1500);
                },
            }));
        } else {
            const paths = recentDocs(kind);
            const open = { paint: "paintOpen", motion: "mgOpenFile",
                           comp: "compOpenFile", "3d": "previzOpenScenePath" }[kind];
            sub = paths.map(path => ({ label: path.split(/[\\/]/).pop(), title: path, run: async () => {
                const result = await this[open](path);
                if (result?.ok === false) notice("error", "Could not open scene", result.message);
            }}));
        }
        return { label: "Open recent…", sub: sub.length ? sub : [{ label: "Nothing recent", disabled: true }] };
    },

    _spaceFile(kind, anchor) {
        if (kind === "automation") {
            const rec = this._vtState().tabs[this.activeTab], ui = rec?.ui;
            return [
                { label: "New automation", run: () => this.automationOpen() },
                { label: "Open automation…", disabled:!ui, run: () => ui.openSaved() },
                { label: "Save automation", disabled:!ui || rec.busy, run: () => ui.save() },
                "-",
                { label: "Import automation or workflow…", disabled:!ui?.editable(), run: () => ui.importFile() },
                { label: "Export automation…", disabled:!ui, run: () => ui.exportFile() },
                "-", { label: "Close tab", run: () => this.closeTab(this.activeTab) },
            ];
        }
        const editor = this._spaceRecord(kind)?.editor;
        const entries = [];
        if (kind === "paint" && editor) entries.push(...editor._fileMenu());
        else if (kind === "comp" && editor) entries.push(...editor.fileMenu());
        else {
            if (kind === "edit") entries.push(...this.editFileMenu(anchor));
            else {
                const open = { paint: "paintPickOpen", comp: "compPickFile", motion: "mgPickScene" }[kind];
                if (open) entries.push({ label: "Open…", run: () => this[open]() });
                if (kind === "viewer") entries.push({ label: "Open file browser", run: () => this.setPanelDocked("browser", true) });
                entries.push(this.spaceRecentEntry(kind));
                if (kind === "viewer") entries.push(
                    { label:"Open in Paint…", run:() => this.paintPickOpen() },
                    { label:"Open cut…", run:() => this.editTlOpenDialog() },
                    "-", { label:"Export viewer state…", run:() => this.exportViewerStateDialog() });
                if (kind === "motion" && editor) entries.push("-", { label: "Save", run: () => editor.save() });
                if (kind === "farm") entries.push("-",
                    { label: "Add machines…", run: () => this._farmAddDlg(this._farmRec()) },
                    { label: "Render this workflow…", run: () => this.farmRenderDialog() });
            }
            entries.push("-", { label: "New tab", run: () => this.newSpaceTab(kind) });
        }
        if (editor && ["comp","motion"].includes(kind))
            entries.push("-", { label: "Create automation…", run: () => this.automationFromDocument() });
        entries.push("-", { label: "Close tab", disabled: !this.activeTab, run: () => this.closeTab(this.activeTab) });
        return entries;
    },

    _spaceRecord(kind) {
        return kind === "paint" ? this._paintActive() : kind === "motion" ? this._mgActive()
            : kind === "comp" ? this._cpActive() : null;
    },

    _spaceEdit(kind, anchor) {
        if (kind === "automation") {
            const ui = this._vtState().tabs[this.activeTab]?.ui;
            if (!ui?.editable()) return ui?.inRunMode()
                ? [{label:"Switch to graph editing", run:() => ui.showGraph()}]
                : [{label:ui ? "Editing paused during run" : "Loading graph…", disabled:true}];
            return [
                { label:"Undo", disabled:!ui.canStep(false), run:()=>ui.historyStep(false) },
                { label:"Redo", disabled:!ui.canStep(true), run:()=>ui.historyStep(true) },
                "-", ...ui.clipboardMenu(), "-",
                { label:"Add node…", keys:"Tab", run:()=>ui.addNode() },
                { label:"Configure roles…", run:()=>ui.configureRoles() },
            ];
        }
        if (kind === "viewer") return Object.entries({
            annotate:"Annotate", roto:"Roto", sam3:"SAM3 points", sam3box:"SAM3 boxes",
        }).map(([tool,label]) => ({
            label:(this._toolState?.active === tool ? "✓ " : "") + label,
            run:() => this._toolButtonPressed(tool),
        }));
        if (kind === "edit") {
            const history = this._editTlHistory();
            return [
                { label:"Undo", disabled:!history.past.length, run:() => this.editTlUndo() },
                { label:"Redo", disabled:!history.future.length, run:() => this.editTlRedo() },
                "-", { label:"Add clips…", run:() => this._editTlAddMenu(anchor) },
                { label:"Split at the playhead", disabled:!this._editTlHas, run:() => this.editTlSplitAtPlayhead() },
                { label:"Detect cuts", disabled:!this._editTlHas, run:() => this.editTlDetectSelected() },
            ];
        }
        const editor = this._spaceRecord(kind)?.editor;
        if (kind === "paint" && editor) return editor._editMenu();
        return [
            { label:"Undo", disabled:!editor?.canUndo(), run:() => editor.undo() },
            { label:"Redo", disabled:!editor?.canRedo(), run:() => editor.redo() },
            ...(kind === "comp" && editor ? ["-", {
                label:"Add node…", keys:"Tab", run:() => {
                    this.setPanelDocked("compGraph",true);
                    editor.openNodeMenu();
                },
            }] : []),
            ...(kind === "motion" && editor ? ["-", ...["text","rect","ellipse","group"].map((id,i) => ({
                label:"Add " + ["text","rectangle","ellipse","group"][i], run:() => editor.addLayer(id),
            }))] : []),
        ];
    },

    _spaceWindows(kind) {
        const entries = [];
        for (const { items } of this.panelSwitchGroups()) {
            for (const { label, id } of items) {
                entries.push({ label: (this.isPanelDocked(id) ? "✓ " : "") + label, run: () => {
                    if (["history","browser","params","agentChat"].includes(id)) this.workspaceOpenPanel(id);
                    else if (this.isPanelDocked(id) && !this.isPanelFront(id)) this.dockTabFront(id);
                    else if (id.startsWith("edit")) this.editTlPanelToggle(id);
                    else this.togglePanelDocked(id);
                }});
            }
        }
        entries.push("-", { label: "Agent code", run: () => this.codeBarOpen() },
            { label: "Dataset", run: () => this.loraBarOpen() },
            { label: "Reset layout", run: () => this.applyLayout("__space_reset__") });
        return entries;
    },

    _syncSpaceMenus() {
        if (!this.dockViewBody || !this.previzBuildMenuBar) return;
        const kind = this._tabSpaceKind(this.activeTab) || "viewer";
        if (!this._spaceBar) {
            this._spaceBar = this.dockViewBody.ownerDocument.createElement("div");
            this._spaceBar.className = "space-menubar model-mb-menus";
        }
        if (this._spaceBar.parentNode !== this.container) this.tabBar.after(this._spaceBar);
        const page = this.vtKindOf();
        const noDocument = ["paint","motion","comp"].includes(kind) && !this._spaceRecord(kind)?.editor;
        const fileOnly = noDocument || (kind === "viewer" && !!page);
        if (this._spaceBar.dataset.space === kind && this._spaceBar.dataset.page === page &&
            this._spaceBar.dataset.fileOnly === String(fileOnly)) return;
        this._spaceBar.dataset.fileOnly = String(fileOnly);
        this._spaceBar.dataset.page = page;
        this._spaceBar.dataset.space = kind;
        this.container.dataset.space = kind;
        if (this.fullscreenBtn) {
            this.fullscreenBtn.hidden = !this.canFullscreen();
            if (this.fullscreenBtn.hidden && this.isFullscreen()) this.toggleFullscreen(false);
        }
        this.syncWorkspaceTools?.();
        const menus = kind === "3d" ? MENUS : [
            ["File", "space-file", (p, anchor) => p._spaceFile(kind, anchor)],
            ...(kind === "farm" || fileOnly ? [] :
                [["Edit", "space-edit", (p, a) => p._spaceEdit(kind, a)]]),
            ...(kind === "paint" && !fileOnly ? ["Select", "Image", "Layer", "Filter", "View", "Generate"].map(label => {
                const name = label.toLowerCase();
                return [label, "space-" + name, p => p._paintActive()?.editor?.["_" + name + "Menu"]()
                    || [{ label: "No picture open", disabled: true }]];
            }) : []),
            ...(kind === "paint" || fileOnly ? [] : [["View", "space-view", (p, a) => p.workspaceView(a)]]),
            ["Window", "space-window", p => p._spaceWindows(kind)],
        ];
        this.previzBuildMenuBar(this._spaceBar, [
            ...menus,
            ["Tools", "space-tools", (p, a) => p.workspaceToolsMenu(a)],
            ["Help", "space-help", p => [
                { label: "Search commands…", run: () => p.openCommands() },
                ...(kind === "edit" || (kind === "viewer" && !page)
                    ? [{label:"Shortcut reference", run:() => p.toggleHelpOverlay(true)}] : []),
                {label:"Edit keyboard shortcuts…", run:() => p.openHotkeyEditor()},
            ]],
        ]);
        this.workspaceNavigation();

    },

    /** Light each group whose panel is up. Called whenever the dock layout is applied. */
    barGroupsSync() {
        if (!this._barGroups || !this.isPanelDocked) return;
        const open = new Set((this.tabOrder || []).map(k => this._tabSpaceKind(k)));
        const active = this._tabSpaceKind(this.activeTab) || "viewer";
        const trigger = this._spaceTrigger;
        for (const { button, group } of this._barGroups) {
            const kind = button.dataset.space;
            button.classList.toggle("has-tab", open.has(kind));
            button.classList.toggle("active", kind === active);
            if (kind === active && trigger.dataset.space !== kind) {
                trigger.dataset.space = kind;
                trigger.style.setProperty("--space-color", spaceColor(ICON_SPACE[group.icon]));
            }
        }
        this._syncSpaceMenus();
    },
};
