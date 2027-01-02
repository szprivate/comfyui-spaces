import {clipboardControls} from "./imageViewer_automationClipboard.js";
import {libraryDivider,savedDialog} from "./imageViewer_automationSidebar.js";
import {wireGestures,swapInputs} from "./imageViewer_automationEdges.js";
import {socketDrag,wireBetween,connectionChoices,editWires} from "./imageViewer_automationConnect.js";
import {graphHistory} from "./imageViewer_automationHistory.js";
import {inputCanvas,isDraft,placeholders} from "./imageViewer_automationWorkflow.js";
import {palette,paletteEntry,modesByKind,changeMode} from "./imageViewer_automationPalette.js";
import {specFor,itemTypes} from "./imageViewer_automationRegistry.js";
import {groupControls,taskControls} from "./imageViewer_automationInspector.js";
import {collapse,expand,published,upgradeClips,compile} from "./imageViewer_automationGroups.js";
import {cameraGroup,environmentGroup,reviewGroup,backgroundGroup,storyboardGroup,starter} from "./imageViewer_automationTemplates.js";
import { comboChoices, defaultOp, operations, scalarTypes, valueKinds } from "./imageViewer_automationValues.js";
// Automation is a document tab. The editor never mutates the source graph or
// the open Comp, Motion or 3D tab. A saved run also owns its pending decisions.
import { api } from "../../scripts/api.js";
import { openFilePicker, notice } from "./imageViewer_exportUI.js";
import { takesClips, syncClipInputs, branchTests, typedLogic, blank, make, copy, uid, ports, describe, builtins, connect, invalidate, order,
    isBatchStage, loopCount, batchLines, mediaSource, isMediaSource } from "./imageViewer_automationModel.js";
import { loopOverlay } from "./imageViewer_automationLoops.js";
import { cachedRuns, execute, planRun, approve, retry, repairTargets, providers, roles, modelStages,
    resolveProvider, externalJobs, clientPrompt } from "./imageViewer_automationRun.js";
import * as H from "./imageViewer_automationHost.js";
import { workflowLibrary } from "./imageViewer_automationLibrary.js";
import { showNodeMenu } from "./imageViewer_automationMenu.js";
import { frameNodes, panGraph, zoomGraph } from "./imageViewer_graphNavigation.js";
import { newComp, makeNode, addNode } from "./imageViewer_compModel.js";

const mediaLabel = n => {
    const count = batchLines(n.values.files).length;
    return count ? count+(count === 1 ? " file" : " files") : "Media source";
};
const stageLabel = n => isDraft(n) ? "Double-click to build" : n.kind==="workflow" ? "ComfyUI · "+Object.keys(n.data.graph).length+" nodes" : n.kind==="group" ? "Subgraph · "+n.data.nodes.length+" nodes · v"+n.data.version : n.kind === "files" ? mediaLabel(n) : valueKinds.has(n.kind)
    ? (Object.hasOwn(operations,n.kind) ? operations[n.kind][n.data.operator ?? defaultOp(n.kind)]+" · " : "") +
        scalarTypes[builtins[n.kind][2][0].type]
    : modelStages.has(n.kind)
    ? "LLM · "+(roles[n.provider] || providers[n.provider || "spaces"] || "Unassigned")
    : ({
    for:"Counted loop", each:"For each item", if:"Condition", merge:"Combine branches",
    approval:"Manual review", edit:"OTIO", variants:"Value list",
    image:"Media", text:"Text", scene:"3D",
})[n.kind] || specFor(n)?.category || n.kind;

async function store(method, arg, bucket = "graphs") {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open("Spaces.Automation." + (api.user || "default"), 3);
        open.onupgradeneeded = () => {
            for (const name of ["graphs","approved","subgraphs"]) {
                if (!open.result.objectStoreNames.contains(name)) open.result.createObjectStore(name,{keyPath:"id"});
            }
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction(bucket, method === "getAll" || method === "get" ? "readonly" : "readwrite");
            const table = tx.objectStore(bucket);
            const req = method === "getAll" ? table.getAll() : table[method](arg);
            tx.oncomplete = () => { db.close(); resolve(req.result); };
            tx.onabort = () => { db.close(); reject(tx.error); };
        };
    });
}

export const AutomationMixin = {
    automationOpen(graph = blank()) {
        return this.vtOpen("automation", "automation:" + graph.id, graph.name, {graph}).rec;
    },
    automationFromDocument() {
        const d = H.openDocuments(this).find(d => d.key === this.activeTab);
        if (!d) return;
        const g = blank();
        g.name = d.name + " automation";
        g.nodes.push(d.get());
        this.automationOpen(g);
    },
    automationShots(files) {
        const g = blank();
        g.nodes.push(mediaSource(files));
        this.automationOpen(g);
    },
    _automationTabKind() {
        return {
            build: rec => { rec.ui = editor(this,rec); },
            shown: rec => { this._automationContext?.(rec,true); rec.ui.shown(); },
            hidden: rec => { this._automationContext?.(rec,false); rec.ui?.hidden(); },
            isDirty: rec => !!(rec.busy || rec.dirty),
            dirtyText: rec => rec.busy ? "Stop after the current job and close this automation?" : "Close without saving the latest changes?",
            dispose: rec => { this._automationContext?.(rec,false); rec.ui?.dispose(); rec.stop = true; rec.closed = true; },
        };
    },
};

function editor(v, rec) {
    const doc = rec.el.ownerDocument;
    const el = (tag, cls, text) => {
        const a = doc.createElement(tag);
        if (cls) a.className = "au-" + cls;
        if (text != null) a.textContent = text;
        return a;
    };
    const div = (cls,text) => el("div",cls,text);
    const root = div("root"), bar = div("bar"), main = div("main"), library = div("lib"), inspector = div("inspector");
    const status = div("status"), stage = div("stage"), world = div("world"), runs = div("runs");
    const title = el("input","title");
    title.setAttribute("aria-label","Automation name");
    status.setAttribute("role","status");
    stage.tabIndex = 0;
    stage.setAttribute("aria-label","Automation canvas");
    stage.setAttribute("aria-keyshortcuts","Tab Delete Backspace F Control+C Control+V Control+Shift+V Control+D Control+X");
    const focusCanvas = () => stage.focus({preventScroll:true});
    stage.append(world);
    main.append(library,libraryDivider({main,el,library,user:api.user || "default"}),stage,runs,inspector);
    root.append(bar,main,status);
    rec.el.append(root);
    let g = rec.graph, current, picked, mode = "Build", groups = [], team = [];
    const selected = new Set();
    const view = {x:28,y:42,s:1,manual:false};
    // Move the existing controls so fields, review actions and unsaved edits
    // have one owner. A closed Inspector leaves the inline editor available.
    let panelTitle = "Automation";
    function seatInspector() {
        const panel = v.paramsPanel;
        if (!panel) return;
        const dock = v.isPanelFront("params") && !panel.classList.contains("dock-collapsed");
        const parent = dock ? panel : main;
        if (inspector.parentNode !== parent) parent.append(inspector);
        main.classList.toggle("au-docked",dock);
        panel.classList.toggle("au-mode",dock);
        if (dock) v.paramsTitle.textContent = panelTitle;
    }
    function hidden() {
        resize.disconnect();
        cancelDrag();
        if (v._auParams !== seatInspector) return;
        v.workspaceTools("automation");
        v._auParams = null;
        main.append(inspector);
        main.classList.remove("au-docked");
        v.paramsPanel?.classList.remove("au-mode");
        if (v.paramsTitle) v.paramsTitle.textContent = "No Node Selected";
        v.updateParamsPanel?.(true);
    }
    function inspectorTitle(name) {
        panelTitle = name || "Automation";
        if (v._auParams === seatInspector && v.paramsTitle) v.paramsTitle.textContent = panelTitle;
    }
    let history;
    const canStep=redo=>editable() && history?.can(redo);
    function historyStep(redo=false) {
        if (!canStep(redo) || !history.step(redo)) return;
        current=g.nodes.find(n=>n.id===current?.id);
        picked=null; selected.clear();
        v.vtRelabel(rec.key,g.name);
        changed(); focusCanvas();
        say(redo?"Redid graph edit":"Undid graph edit");
    }
    function syncHistory() {
        for (const b of bar.querySelectorAll("[data-history]")) b.disabled=!canStep(b.dataset.history==="redo");
    }
    function historyKey(e) {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || e.target.closest("input,textarea,select,[contenteditable=true]")) return;
        const key=e.key.toLowerCase();
        if (!editable() || (key!=="z" && key!=="y")) return;
        e.preventDefault(); e.stopPropagation();
        historyStep(e.shiftKey || key==="y");
    }
    root.addEventListener("keydown",historyKey);
    inspector.addEventListener("keydown",historyKey);
    let writes = Promise.resolve(), revision = 0;
    const roleKey = "Spaces.Automation.roles." + (api.user || "default");
    const roleMap = () => JSON.parse(localStorage.getItem(roleKey) || "{}");
    let activeIds = new Set();
    const say = s => status.textContent = s;
    const safe = fn => async (...args) => {
        try { await fn(...args); }
        catch(e) { say(e.message || String(e)); }
    };
    function button(text, fn, cls) {
        const b = el("button",cls,text);
        b.type = "button";
        b.onclick = safe(fn);
        return b;
    }
    function action(icon, label, fn, tip = label, cls = "") {
        const b = button(label,fn,cls);
        b.title = tip;
        b.setAttribute("aria-label",label);
        v._setIcon(b,"icon-" + icon);
        if (b.firstElementChild) {
            b.firstElementChild.setAttribute("aria-hidden","true");
            b.append(el("span","label",label));
        }
        return b;
    }
    const field = (label,value,update,area=false) => {
        const wrap = el("label","field",label), control = el(area?"textarea":"input");
        control.value = value;
        control.disabled = rec.busy;
        control.onchange = safe(() => update(control.value));
        wrap.append(control);
        return wrap;
    };
    function persist(rename) {
        if (!rec.busy && mode==="Build") {
            history?.record(rename);
            syncHistory();
        }
        // Keep shared track and camera arrays shared through the IndexedDB save.
        const rev = ++revision, snapshot = structuredClone(g);
        snapshot.savedAt = Date.now();
        rec.dirty = true;
        writes = writes.catch(() => {}).then(async () => {
            await store("put",snapshot);
            // Resetting or rewiring invalidates outstanding review requests.
            // A completed job remains available to a restored checkpoint.
            const ids = new Set(externalJobs(snapshot).map(r => r.attempt));
            const dropped = [...activeIds].filter(id => !ids.has(id));
            const retained = new Set(Object.values(snapshot.runs).flatMap(rows => Object.values(rows).map(r => r.attempt)));
            const cancel = dropped.filter(id => !retained.has(id));
            activeIds = ids;
            if (rev === revision) rec.dirty = false;
            if (cancel.length) await H.host.cancel(cancel).catch(e => say("Could not withdraw stale tasks · "+e.message));
        });
        return writes;
    }
    function changed(n,rename) {
        syncClipInputs(g);
        if (n) invalidate(g,n.id);
        draw();
        persist(rename).catch(e => say("Could not save · " + e.message));
    }
    function transform() {
        const {x,y,s} = view;
        world.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
        world.style.setProperty("--au-selection-width",2/s+"px");
        stage.style.backgroundPosition = `${x}px ${y}px`;
        stage.style.backgroundSize = `${22*s}px ${22*s}px`;
    }
    function fit() {
        if (!g?.nodes.length || !stage.clientWidth) return;
        view.manual = false;
        Object.assign(view,frameNodes(stage,g.nodes.map(loops.bounds),b => [b.w,b.h]));
        transform();
    }
    // A fitted graph follows the space left by the library and Inspector.
    // Preserve the artist's framing once they pan or zoom.
    const resize=new ResizeObserver(()=>{
        if (!view.manual && mode==="Build" && !rec.closed) fit();
    });
    function moveView() {
        view.manual = true;
        transform();
    }
    function add(n, x, y, keepView = view.manual) {
        if (!n || rec.busy || rec.closed) return;
        mode = "Build";
        n.x = x ?? (g.nodes.length ? Math.max(...g.nodes.map(a => a.x))+290 : 0);
        n.y = y ?? 0;
        g.nodes.push(n);
        selected.clear(); current = n;
        picked = null;
        changed();
        if (keepView) {
            // Pan only as far as needed to see the new node. A tall workflow
            // still needs its header in reach even if its ports don't all fit.
            const box = loops.bounds(n);
            const reveal = (pos, size, viewport) =>
                Math.max(12,Math.min(pos,viewport-size*view.s-12))-pos;
            view.x += reveal(box.x*view.s+view.x,box.w,stage.clientWidth);
            view.y += reveal(box.y*view.s+view.y,box.h,stage.clientHeight);
            transform();
        } else fit();
        focusCanvas();
    }
    function removeNode(n) {
        if (!n || rec.busy || rec.closed || mode !== "Build") return;
        const ids = selected.has(n.id) ? selected : new Set([n.id]);
        const label = ids.size === 1 ? n.name : ids.size+" nodes";
        for (const id of ids) invalidate(g,id);
        g.nodes = g.nodes.filter(a => !ids.has(a.id));
        g.wires = g.wires.filter(w => !ids.has(w.from) && !ids.has(w.to));
        selected.clear();
        current = picked = null;
        changed();
        focusCanvas();
        say("Removed " + label);
    }
    function wire(from, to, input, output = "result") {
        connect(g,{from:from.id,out:output,to:to.id,in:input});
    }
    function matchmoveTemplate() {
        const plates = mediaSource([],"Plates"), scene = cameraGroup();
        g.name = scene.name;
        v.vtRelabel(rec.key,g.name);
        scene.x = 360;
        g.nodes.push(plates,scene);
        wire(plates,scene,scene.exposed[0]);
        current = plates;
        changed(); fit(); focusCanvas();
        say("Drop the plates from History onto Plates · Set the brief and camera motion in Matchmove plates");
    }
    function environmentTemplate() {
        const brief = make("string",{},"Environment brief"), concept = make("concept"), scene = environmentGroup();
        g.name = "Environment to 3D";
        v.vtRelabel(rec.key,g.name);
        brief.x = 0; brief.y = 220;
        concept.x = 300; concept.y = 0;
        scene.x = 600; scene.y = 120;
        g.nodes.push(brief,concept,scene);
        wire(brief,concept,"brief");
        wire(concept,scene,scene.exposed[0]);
        wire(brief,scene,scene.exposed[1]);
        current = brief;
        changed(); fit(); focusCanvas();
        say("Enter the environment brief in the Inspector · Choose the 3D agent in Build 3D scene");
    }
    function template(grade) {
        const shots = mediaSource([],"Plates"), ref = mediaSource([],"Look frame"), qa = make("sequence"), human = make("approval");
        g.name = grade ? "Match a look" : "Review a sequence";
        v.vtRelabel(rec.key,g.name);
        shots.x = ref.x = 0; shots.y = 0; ref.y = grade ? 280 : 175;
        g.nodes.push(shots,ref);
        let source = shots;
        if (grade) {
            const c = newComp({frames:1});
            const read = (name, x) => addNode(c,makeNode(c,"read",{name,x,y:0,missing:"error"}));
            const a = read("Plate",0), b = read("Look",300);
            const match = addNode(c,makeNode(c,"colormatch",{x:140,y:190,inputs:[a.id,b.id]}));
            c.nodes.find(o => o.id === c.output).inputs = [match.id];
            c.nodes = c.nodes.filter(o => o.type !== "constant");
            c.nodes.find(o => o.id === c.output).y = 400;
            source = make("comp",c,"ColorMatch · stills");
            source.x = 280; source.y = 0;
            source.exposed = describe("comp",c).inputs.filter(p => p.type === "media" || p.path.at(-1) === "amount").map(p => p.id);
            g.nodes.push(source);
            const paths = ports(source).inputs.filter(p => p.type === "media");
            wire(shots,source,paths[0].id);
            wire(ref,source,paths[1].id);
        }
        qa.x = source.x+280; human.x = qa.x+280;
        qa.y = grade ? 175 : 40; human.y = qa.y+50;
        qa.values.brief = grade ? "Compare the grade across shots against the reference. Flag inconsistent colour casts." :
            "Check lighting, geography, eyelines and screen direction across consecutive shots. Name each problem cut.";
        g.nodes.push(qa,human);
        wire(source,qa,"file");
        wire(ref,qa,"reference");
        wire(qa,human,"file");
        wire(qa,human,"note","report");
        current = shots;
        changed(); fit(); focusCanvas();
    }
    function loadStarter(kind) {
        const {name,nodes,wires}=starter(kind);
        Object.assign(g,{name,nodes,wires});
        v.vtRelabel(rec.key,name);
        current=nodes[0]; changed(); fit(); focusCanvas();
        say(kind==="boards"?"Enter a screenplay · Expand the group to edit the generation and editorial stages":
            "Drop the background, plates and foreground mattes on their Media nodes");
    }
    function createGroup() {
        if (!editable()) return;
        const ids=selected.size ? selected : new Set([current.id]);
        current=collapse(g,ids);
        selected.clear(); picked=null;
        changed(null,current.data.nodes.map(c=>[c.id,current.id+"~"+c.id]));
        fit(); focusCanvas(); say("Choose which parameters to expose in the Inspector");
    }
    function openGroup(n) {
        if (!editable()) return;
        const members=expand(g,n);
        selected.clear(); members.forEach(m=>selected.add(m.id));
        current=members[0]; picked=null;
        changed(null,members.map((member,i)=>[n.id+"~"+n.data.nodes[i].id,member.id]));
        fit(); focusCanvas();
        say("Expanded "+n.name+" · Select the edited nodes and choose Create subgraph to regroup");
    }
    async function saveGroup(n,shared) {
        if (!editable()) return;
        if (shared && !doc.defaultView.confirm("Publish this snapshot to everyone on this viewer host? It includes paths, prompts, and workflow settings. Check for private information first.")) return;
        if (shared) team=(await H.teamLibrary("team")).items;
        const list=shared ? team : await store("getAll",undefined,"subgraphs");
        const version=1+Math.max(0,...list.filter(a=>a.name===n.name).map(a=>a.version));
        const entry=published(n,version);
        if (shared) {
            const {id}=await H.teamLibrary("publish",entry);
            team.push({id,name:n.name,version});
        } else await store("put",entry,"subgraphs");
        n.data.version=version;
        await persist(); await refresh(); draw();
        say((shared?"Published to team":"Saved to library")+" · "+n.name+" v"+version);
    }
    const groupCopy=n=>{
        if (n?.kind!=="group") throw Error("Expected an Automation subgraph");
        const node={...copy(n),id:uid()};
        const graph={nodes:[node],wires:[]};
        upgradeClips(graph);
        compile(graph);
        return node;
    };
    async function openSaved() {
        await writes.catch(()=>{});
        const graphs=await store("getAll");
        if (rec.closed || rec.key!==v.activeTab) return;
        savedDialog({root,el,button,graphs,add:editable()?add:null,open:graph=>{
            delete graph.savedAt;
            v.automationOpen(graph);
        }});
    }
    function exportFile() {
        const a = el("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify({...g,runId:undefined,runs:{}},null,2)],{type:"application/json"}));
        a.download = g.name + ".automation.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href),3000);
    }
    async function browseNode() {
        const file = await v._cpWfBrowse();
        if (!file || rec.busy) return;
        const data = file.json;
        if (data.automation !== 1) return H.importNode(data,file.name);
        const graph = {...data,id:uid(),runId:undefined,runs:{}};
        upgradeClips(graph);
        compile(graph);
        order(graph,false);
        v.automationOpen(graph);
    }
    const workflows = workflowLibrary({v, rec, el, div, button, say, inspector, inspect, drawLibrary,
        store:(method,arg) => store(method,arg,"approved")});
    let nodeChoices = [];
    function drawLibrary() {
        const top=library.scrollTop;
        const expanded=new Set(Array.from(library.querySelectorAll(".au-section[open]"),d=>d.firstChild.textContent));
        library.replaceChildren();
        nodeChoices = [];
        let group,category;
        const section = name => {
            group=name;
            category=el("details","section");
            category.append(el("summary",null,name));
            category.open=expanded.has(name);
            library.append(category);
        };
        const item = (name,fn) => {
            const b = button(name,fn,"item");
            b.disabled = rec.busy;
            b.title = name;
            category.append(b);
        };
        function entry(name,get,parent = category,draggable = true,preview=get,variants) {
            // Only node factories belong in the picker. Keep management actions,
            // whole automations and the separately loaded template catalogue out.
            if (parent === category) nodeChoices.push({name,group,get,preview,variants});
            const b = button(name, async () => add(await get()),"item");
            b.title = name;
            b.disabled = rec.busy;
            if (draggable && !rec.busy) enableNodeDrag(b,name,get);
            parent.append(b);
            return b;
        }
        function paletteSection(label) {
            section(label);
            for (const row of palette[label]) {
                const {name,get,variants}=paletteEntry(row,label);
                const b=entry(name,get,category,true,get,variants);
                if (variants.length>1) {
                    b.classList.add("au-has-modes");
                    b.title="Choose in Inspector · "+variants.map(v=>v.name).join(", ");
                }
            }
        }
        paletteSection("Sources");
        entry("Use selection",async () => {
            const list = (await H.selected(v)).filter(Boolean);
            if (!list.length) throw Error("Select media in History or Edit first.");
            return mediaSource(list);
        },category,true,()=>mediaSource([]));
        section("ComfyUI Workflows / Apps");
        entry("ComfyUI Workflow",()=>make("workflow"));
        entry("Current canvas",() => H.workflow(),category,true,null);
        entry("Import JSON…",browseNode,category,false,null);
        item("Manage workflows…",workflows.manage);
        workflows.draw(category,entry);
        section("Subgraphs");
        for (const [label,get] of [["Matchmove plates",cameraGroup],["Build 3D scene",environmentGroup],
            ["Continuity review",()=>reviewGroup()],["Grade and review",()=>reviewGroup(true)],
            ["Storyboard to edit",storyboardGroup],["DMP composite and review",backgroundGroup]]) entry(label,get);
        for (const a of groups) entry(a.name+" · v"+a.version,()=>groupCopy(a.node));
        if (groups.length) item("Manage subgraphs…",()=>{
            inspector.replaceChildren(div("heading","My subgraphs"),button("Done",inspect));
            for (const a of groups) inspector.append(button("Remove "+a.name+" · v"+a.version,async()=>{
                await store("delete",a.id,"subgraphs");
                await refresh(); inspect();
            }));
        });
        item("Load team library…",async()=>{
            team=(await H.teamLibrary("team")).items;
            drawLibrary(); say(team.length+" shared subgraphs · inspect trusted copies before running");
        });
        for (const a of team) entry("Team · "+a.name+" · v"+a.version,async()=>groupCopy((await H.teamLibrary("fetch",a.id)).node),category,true,null);
        section("Open documents");
        for (const d of H.openDocuments(v)) entry(d.name,d.get);
        item("Refresh library",refresh);
        for (const label of Object.keys(palette)) if (label!=="Sources") paletteSection(label);
        library.scrollTop=top;
    }
    let dragSource, pointer;
    const editable = () => g && mode === "Build" && !rec.busy && !rec.closed;
    function enableNodeDrag(b,name,get) {
        b.draggable = true;
        b.ondragstart = e => { dragSource = get; e.dataTransfer.setData("text/plain",name); };
        b.ondragend = () => { dragSource = null; };
    }
    // Each tab owns its creation buttons. A background run must never replace
    // the active tab's tools when it finishes or redraws its checkpoints.
    const tools = doc.createElement("div");
    tools.className = "ws-create";
    for (const [kind,icon,label] of [
        ["files","media","Media"], ["workflow","workflow","ComfyUI Workflow"],
        ["agent","task","Agent task"], ["if","branch","If / Else"], ["approval","approval","Artist approval"],
    ]) {
        const get = () => make(kind);
        const b = v._workspaceButton(tools,icon,"Add " + label + " node",safe(() => {
            if (editable()) add(get());
        }));
        b.dataset.railLabel = icon[0].toUpperCase() + icon.slice(1);
        enableNodeDrag(b,label,get);
    }
    function syncTools() {
        if (v._auParams !== seatInspector) return;
        if (editable()) v.workspaceTools("automation",tools);
        else v.workspaceTools("automation");
    }
    function stagePoint(e) {
        const r = stage.getBoundingClientRect();
        return [e.clientX-r.left,e.clientY-r.top];
    }
    function insertAt([x,y],source) {
        // Capture the graph coordinates before waiting for a file or workflow.
        const left = (x-view.x)/view.s - (source && !source.output ? 224 : 0), top = (y-view.y)/view.s;
        return safe(async (get,port) => {
            const n = await get();
            if (!n || !editable()) return;
            // Repeated keyboard additions at one spot stack below the previous card.
            let y = top;
            for (const card of [...g.nodes].sort((a,b) => a.y-b.y)) {
                const el = cards.get(card.id);
                if (left >= card.x && left < card.x+el.offsetWidth &&
                    y >= card.y && y < card.y+el.offsetHeight) y = card.y+el.offsetHeight+24;
            }
            if (source) {
                if (!g.nodes.includes(source.node)) return;
                const wire=wireBetween(source,{node:n,port,output:!source.output});
                const next={...g,nodes:[...g.nodes,n]};
                connect(next,wire);
                g.wires=next.wires;
            }
            add(n,left,y,true);
            if (source) say(isDraft(n) ? "Connected "+port.name+" · Double-click to build the workflow" :
                "Connected "+n.name+" · "+port.name);
        });
    }
    function openMenu(point,source) {
        if (!editable()) return;
        const [x,y] = point || [stage.clientWidth/2,stage.clientHeight/2];
        const entries=source ? connectionChoices(nodeChoices,source) : nodeChoices;
        if (source?.output && ["media","mask"].includes(source.port.type)) {
            const workflows=Object.entries(placeholders).map(([type,[label]])=>{
                const node=make("workflow",inputCanvas(type));
                return {group:"ComfyUI Workflows / Apps",name:"ComfyUI Workflow · "+label,get:()=>node,port:ports(node).inputs[0]};
            });
            entries.push(...workflows);
        }
        showNodeMenu({stage,el,x,y,entries,choose:insertAt([x,y],source),source});
    }
    stage.addEventListener("pointermove",e => { pointer = stagePoint(e); });
    stage.onpointerleave = () => { pointer = null; };
    stage.ondblclick = e => {
        if (e.target === stage && !e.shiftKey) openMenu(stagePoint(e));
    };
    stage.onkeydown = e => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
        if (e.shiftKey) {
            if (e.key.toLowerCase()==="x" && current && editable() && !e.target.closest(".au-node-menu")) {
                e.preventDefault(); e.stopPropagation();
                if (!e.repeat) try {
                    swapInputs(g,g.nodes.filter(n=>n===current || selected.has(n.id)));
                    picked=null; changed(); say("Inputs swapped");
                }
                catch (err) { say(err.message); }
            }
            return;
        }
        if (e.target !== stage && !e.target.closest(".au-node")) return;
        if (!["Tab","Delete","Backspace","f","F"].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key.toLowerCase() === "f") return fit();
        if (e.repeat || !editable()) return;
        if (e.key === "Tab") openMenu(pointer);
        else removeNode(current);
    };
    let landing;
    function showDrop(target) {
        const card = target?.closest(".au-media-source");
        stage.classList.toggle("dropping",!!target);
        if (landing !== card) {
            landing?.classList.remove("dropping");
            landing = card;
            landing?.classList.add("dropping");
        }
    }
    stage.ondragenter = e => {
        if (editable() && v._dragHasHistoryPayload(e)) {
            e.preventDefault(); e.stopPropagation();
        }
    };
    stage.ondragover = e => {
        if (!editable()) return;
        if (v._dragHasHistoryPayload(e)) {
            e.preventDefault(); e.stopPropagation();
            e.dataTransfer.dropEffect = "copy";
            showDrop(e.target);
        } else if (dragSource) e.preventDefault();
    };
    stage.ondragleave = e => { if (!stage.contains(e.relatedTarget)) showDrop(); };
    stage.ondrop = safe(async e => {
        showDrop();
        if (!editable()) return;
        if (!v._dragHasHistoryPayload(e)) {
            if (dragSource) { e.preventDefault(); insertAt(stagePoint(e))(dragSource); }
            return;
        }
        e.preventDefault(); e.stopPropagation();
        const card = e.target.closest(".au-media-source");
        const source = card && g.nodes.find(n => cards.get(n.id) === card);
        if (!source) return insertAt(stagePoint(e))(async () => mediaSource(await H.droppedMedia(v,e.dataTransfer)));
        const key = source.kind === "files" ? "files" : "file";
        if (source.locked.includes(key) || g.wires.some(w => w.to === source.id))
            throw Error("Unlock or disconnect this input before replacing its media.");
        const previous = source.values[key];
        const paths = await H.droppedMedia(v,e.dataTransfer);
        // A late resolution must never overwrite edits or a running graph.
        if (!editable() || cards.get(source.id) !== card || source.values[key] !== previous) return;
        const shared = g.wires.some(w => w.from === source.id && w.in === "reference" &&
            g.nodes.some(n => n.id === w.to && n.kind === "sequence"));
        if (paths.length > 1 && (key === "file" || shared))
            throw Error("This reference takes one file. Drop a batch on empty space.");
        selected.clear(); current = source; picked = null;
        source.values[key] = paths.join("\n");
        changed(source); focusCanvas();
        say("Replaced media · "+paths.length+(paths.length === 1 ? " file" : " files"));
    });
    function selectNodes(ids,primary) {
        selected.clear();
        for (const id of ids) selected.add(id);
        current=selected.has(primary?.id) ? primary : g.nodes.find(n=>selected.has(n.id));
        picked=null;
        highlight(); inspect();
    }
    function toggleNode(n) {
        const ids=new Set(selected);
        if (current) ids.add(current.id);
        if (ids.delete(n.id)) selectNodes(ids,current);
        else selectNodes(ids.add(n.id),n);
    }
    function dragNode(e, n, onClick) {
        if (e.button !== 0 || rec.busy) return;
        e.preventDefault();
        const moving = g.nodes.filter(a => a === n || selected.has(a.id)).map(a => [a,a.x,a.y]);
        const target = e.target;
        let insertion,hot,moved=false;
        target.setPointerCapture(e.pointerId);
        target.onpointermove = a => {
            if (a.pointerId!==e.pointerId) return;
            const x = a.clientX-e.clientX, y = a.clientY-e.clientY;
            if (!moved && Math.hypot(x,y)<3) return;
            moved=true;
            for (const [node,left,top] of moving) {
                node.x = left+x/view.s; node.y = top+y/view.s;
                place(node);
            }
            links();
            if (moving.length===1 && (x || y)) {
                insertion ??= edges.insertion(n);
                const card=cards.get(n.id);
                hot=insertion([n.x+card.offsetWidth/2,n.y+card.offsetHeight/2]);
            } else hot=null;
        };
        target.onpointerup = target.onpointercancel = target.onlostpointercapture = a => {
            if (a.pointerId!==e.pointerId) return;
            target.onpointermove = target.onpointerup = target.onpointercancel = target.onlostpointercapture = null;
            if (!moved) {
                if (a.type==="pointerup") onClick?.();
                return;
            }
            if (hot && a.type==="pointerup" && editable()) {
                try { commitWires([hot.wire],hot.add); return; }
                catch (err) { say(err.message); links(); }
            }
            persist().catch(e => say(e.message));
        };
    }
    let cancelMarquee;
    function marquee(e) {
        e.preventDefault(); e.stopPropagation();
        const box=div("marquee"), id=e.pointerId;
        const initial=new Set();
        if (e.ctrlKey || e.metaKey) {
            for (const key of selected) initial.add(key);
            if (current) initial.add(current.id);
        }
        // Compare viewport coordinates throughout. Include sockets beyond the
        // card edges and a small screen-pixel tolerance at every zoom level.
        let targets,origin;
        function hits(a) {
            const left=Math.min(e.clientX,a.clientX), top=Math.min(e.clientY,a.clientY);
            const right=Math.max(e.clientX,a.clientX), bottom=Math.max(e.clientY,a.clientY);
            const stageRect=stage.getBoundingClientRect();
            // The nodes stay still during selection. Measure once unless the
            // viewport moves or zooms, even on graphs with many sockets.
            const {x,y}=world.getBoundingClientRect();
            if (!origin || origin.x!==x || origin.y!==y || origin.s!==view.s) {
                origin={x,y,s:view.s};
                targets=Array.from(cards,([key,card])=>[key,
                    [card,...card.querySelectorAll(".au-socket")].map(el=>el.getBoundingClientRect())]);
            }
            const touches=r=>r.right>=left-3 && r.left<=right+3 && r.bottom>=top-3 && r.top<=bottom+3;
            const ids=new Set(initial);
            for (const [key,parts] of targets) if (parts.some(touches)) ids.add(key);
            if (box.isConnected) Object.assign(box.style,{left:left-stageRect.left+stage.scrollLeft+"px",top:top-stageRect.top+stage.scrollTop+"px",
                width:right-left+"px",height:bottom-top+"px"});
            return ids;
        }
        const escape=a=>{
            if (a.key!=="Escape") return;
            a.preventDefault(); a.stopPropagation(); finish();
        };
        function finish(a) {
            if (a && a.pointerId!==id) return;
            stage.onpointermove=stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=null;
            stage.ownerDocument.removeEventListener("keydown",escape,true);
            cancelMarquee=null;
            box.remove();
            if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
            if (a?.type==="pointerup") {
                const moved=Math.hypot(a.clientX-e.clientX,a.clientY-e.clientY)>=3;
                selectNodes(moved ? hits(a) : initial,current);
            }
            else highlight();
        }
        cancelMarquee=finish;
        stage.ownerDocument.addEventListener("keydown",escape,true);
        stage.setPointerCapture(id);
        stage.append(box);
        stage.onpointermove=a=>{
            if (a.pointerId!==id) return;
            const ids=hits(a);
            for (const [key,card] of cards) card.classList.toggle("selected",ids.has(key));
        };
        stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=finish;
    }
    stage.onpointerdown = e => {
        if (e.target.closest(".au-node-menu")) return;
        if (e.button === 1 || (e.button === 0 && e.altKey && e.target === stage)) {
            focusCanvas();
            return panGraph(e,view,moveView);
        }
        if (e.button !== 0 || e.target !== stage) return;
        focusCanvas();
        if (e.shiftKey) return marquee(e);
        panGraph(e,view,moveView,() => {
            selected.clear();
            picked = current = null;
            highlight(); inspect();
        });
    };
    stage.addEventListener("wheel",e => {
        zoomGraph(e,view);
        moveView();
    },{passive:false});
    const cards = new Map(), sockets = new Map();
    const svg = tag => doc.createElementNS("http://www.w3.org/2000/svg",tag);
    const paths = svg("svg");
    const loops = loopOverlay(svg,div,cards);
    const clipboard=clipboardControls({stage,world,paths,cards,view,graph:()=>g,editable,say,
        selection:()=>g.nodes.filter(n=>n===current || selected.has(n.id)),
        pointer:()=>pointer,remove:()=>removeNode(current),
        commit:nodes=>{
            selected.clear();
            if (nodes.length>1) for (const n of nodes) selected.add(n.id);
            current=nodes[0]; picked=null;
            changed(); focusCanvas();
        }});
    stage.addEventListener("keydown",clipboard.key);
    function commitWires(remove,add) {
        editWires(g,remove,add);
        picked=null; changed(); focusCanvas();
        say(add.length ? "Connected" : "Disconnected "+remove.length+(remove.length===1?" wire":" wires"));
    }
    const edges=wireGestures({stage,world,paths,svg,view,editable,graph:()=>g,commit:commitWires});
    const dragWire=socketDrag({stage,world,svg,view,editable,say,
        start:()=>{ picked=null; highlight(); },
        carry:({node,port})=>{
            const wire=g.wires.find(w=>w.to===node.id && w.in===port.id);
            return wire && {wire,button:sockets.get(JSON.stringify([wire.from,wire.out,true])),
                path:paths.children[g.wires.indexOf(wire)]};
        },
        drop:(wire,old)=>commitWires(old?[old]:[],wire?[wire]:[]),
        pick:(ev,source)=>openMenu(stagePoint(ev),source),
    });
    function cancelDrag() { cancelMarquee?.(); dragWire.cancel(); edges.cancel(); clipboard.cancel(); }
    function links() {
        loops.layout();
        paths.replaceChildren();
        const origin = world.getBoundingClientRect();
        function point(node,id,output) {
            const b = sockets.get(JSON.stringify([node,id,output])).getBoundingClientRect();
            return [(b.left+b.width/2-origin.left)/view.s,(b.top+b.height/2-origin.top)/view.s];
        }
        for (const w of g.wires) {
            const [x,y] = point(w.from,w.out,true), [u,t] = point(w.to,w.in,false);
            const curve = svg("path"), dx = Math.max(50,Math.abs(u-x)*.47);
            const from=cards.get(w.from).getBoundingClientRect(),to=cards.get(w.to).getBoundingClientRect();
            const down=to.top>from.bottom+32*view.s;
            if (u<x && (down || from.top>to.bottom+32*view.s)) {
                // Return to the next row through the gutter between cards.
                const mid=((down ? from.bottom+to.top : from.top+to.bottom)/2-origin.top)/view.s;
                const d=down?14:-14;
                curve.setAttribute("d",`M${x} ${y} q30 0 30 ${d} V${mid-d} q0 ${d} -14 ${d} H${u-16} q-14 0 -14 ${d} V${t-d} q0 ${d} 30 ${d}`);
            } else if (down && u-x>300) {
                const mid=((from.bottom+to.top)/2-origin.top)/view.s;
                curve.setAttribute("d",`M${x} ${y} q30 0 30 14 V${mid-14} q0 14 14 14 H${u-52} q14 0 14 14 V${t-14} q0 14 38 14`);
            } else curve.setAttribute("d","M"+x+" "+y+" C"+(x+dx)+" "+y+" "+(u-dx)+" "+t+" "+u+" "+t);
            paths.append(curve);
        }
    }
    function place(n) {
        cards.get(n.id).style.transform = "translate("+n.x+"px,"+n.y+"px)";
    }
    function highlight() {
        loops.highlight(current?.id);
        for (const [id,b] of cards) b.classList.toggle("selected",id === current?.id || selected.has(id));
        for (const b of sockets.values()) b.classList.toggle("picked",b === picked?.b);
    }
    function showMedia(n,box) {
        const paths = batchLines(n.kind === "files" ? n.values.files : n.values.file);
        box.replaceChildren();
        box.classList.toggle("empty",!paths.length);
        if (!paths.length) {
            box.textContent = "Drop from History";
            return;
        }
        const path = paths[0], filename = path.split(/[\\/]/).pop();
        const pic = el("img","media-thumb");
        pic.alt = ""; pic.draggable = false;
        pic.onerror = () => pic.remove();
        pic.src = v.thumbUrl({path,filename});
        const label = div("media-label",filename);
        label.title = path;
        box.append(pic,label);
    }
    async function editSource(n) {
        if (!editable()) return;
        if (await H.editSource(v,n) && editable() && g.nodes.includes(n)) {
            current=n; selected.clear(); highlight(); inspect();
            say("Editing "+n.name+" · Add inputs and a Save node in ComfyUI, then choose Apply workflow");
        }
    }
    function graph() {
        cancelMarquee?.();
        dragWire.cancel();
        if (world.querySelector(":focus")) focusCanvas();
        world.replaceChildren(loops.layer,paths);
        cards.clear(); sockets.clear();
        stage.querySelector(".au-empty")?.remove();
        if (!g.nodes.length) {
            const empty = div("empty");
            empty.append(el("h2",null,"Build an automation"),div("muted","Drag media from History, press Tab or double-click to add a node."),
                button("Review a sequence",() => template(false)),button("Match a look",() => template(true)),
                button("Environment to 3D",environmentTemplate),button("Matchmove plates",matchmoveTemplate),
                button("Storyboard from script",()=>loadStarter("boards")),button("Replace background",()=>loadStarter("dmp")));
            stage.append(empty);
        }
        for (const n of g.nodes) {
            const card = div("node");
            const header = div("head",n.name);
            card.dataset.kind = n.kind;

            card.onpointerdown = e => {
                if (e.button !== 0) return;
                focusCanvas();
                const socket=e.target.closest("button");
                if (!socket && e.shiftKey && !e.altKey) {
                    // Keeping Shift down after a marquee must still let the
                    // artist drag the selection. Only a click removes a node.
                    const wasSelected=current===n || selected.has(n.id);
                    if (!wasSelected) toggleNode(n);
                    dragNode(e,n,()=>{ if (wasSelected) toggleNode(n); });
                    return;
                }
                // A body click inspects one node, but dragging anywhere on a
                // selected node should carry the whole marquee selection.
                if (socket || !selected.has(n.id)) selected.clear();
                current = n; highlight(); inspect();
                if (!socket) {
                    if (e.altKey && editable()) clipboard.drag(e);
                    else dragNode(e,n,()=>{
                        if (selected.size>1 && e.target!==header) selectNodes([n.id],n);
                    });
                }
            };
            card.ondblclick = safe(e => {
                if (e.shiftKey || e.target.closest("button")) return;
                if (n.kind==="group") openGroup(n);
                else if (!builtins[n.kind]) return editSource(n);
            });
            const done = Object.values(g.runs[n.id] || {}).filter(r => r.state === "done").length;
            card.append(header,div("sub",stageLabel(n) + (g.runs[n.id] ? "   ·   "+done+" done" : "")));
            if (isMediaSource(n) && !g.wires.some(w => w.to === n.id)) {
                card.classList.add("au-media-source");
                const box = div("media");
                showMedia(n,box);
                card.append(box);
            }
            cards.set(n.id,card);
            world.append(card); place(n);
            const {inputs,outputs} = ports(n);
            function port(p,output) {
                const connected = g.wires.some(w => output ? w.from === n.id && w.out === p.id : w.to === n.id && w.in === p.id);
                const row = div(output ? "out" : "in");
                const b = button("",() => {
                    if (output) {
                        picked = picked?.b === b ? null : {from:n.id,out:p.id,b};
                        say(picked ? "Choose an input socket" : "Connection cancelled");
                    } else if (picked) {
                        editWires(g,[],[{from:picked.from,out:picked.out,to:n.id,in:p.id}]);
                        picked = null; changed(); say("Connected"); return;
                    } else if (connected) {
                        g.wires = g.wires.filter(w => w.to !== n.id || w.in !== p.id);
                        changed(n); say("Disconnected"); return;
                    } else say("Choose an output socket first");
                    highlight();
                },"socket");
                b.disabled = rec.busy || (!output && (p.parameterOnly || n.locked.includes(p.id)));
                b.dataset.type = scalarTypes[p.type] || p.type;
                b.title = (output ? "Output" : "Input") + " · " + p.name + " · " + (scalarTypes[p.type] || p.type);
                b.setAttribute("aria-label",b.title);
                b.classList.toggle("wired",connected);
                sockets.set(JSON.stringify([n.id,p.id,output]),b);
                dragWire.attach(b,{node:n,port:p,output});
                const label = el("span",null,p.name);
                label.title = b.title;
                row.append(b,label);
                card.append(row);
            }
            if (!["files","variants","whileLoop"].includes(n.kind)) inputs.forEach(p => port(p,false));
            outputs.forEach(p => port(p,true));
        }
        loops.build(g);
        highlight(); transform(); links();
    }


    function choice(label, options, value, update) {
        const wrap = el("label","field",label), select = el("select");
        for (const [id,text] of Object.entries(options)) select.append(new Option(text,id));
        select.value = value;
        select.disabled = rec.busy;
        select.onchange = safe(() => update(select.value));
        wrap.append(select);
        return wrap;
    }
    function configureRoles() {
        inspectorTitle("Automation roles");
        const mapping = roleMap();
        inspector.replaceChildren(div("heading","Automation roles"),
            div("muted","Saved for this user in this browser. Exports keep the role name. Existing jobs keep their assignment."));
        for (const [id,label] of Object.entries(roles)) {
            inspector.append(choice(label,{"":"Unassigned",...providers},mapping[id] || "",value => {
                localStorage.setItem(roleKey,JSON.stringify({...roleMap(),[id]:value}));
                say(label+" · "+(providers[value] || "Unassigned"));
            }));
        }
        inspector.append(button("Done",inspect,"go"));
    }
    function inspect() {
        inspectorTitle(selected.size > 1 ? selected.size+" nodes" : current?.name);
        inspector.replaceChildren();
        const n = current;
        if (!n) {
            inspector.append(div("heading","Inspector"),div("muted","Drag between sockets to connect. Drag a free socket into empty space to add a node. Pull a wired input away to disconnect, or hold Y and drag across wires to cut them."));
            return;
        }
        if (selected.size > 1) {
            inspector.append(div("heading",selected.size+" nodes selected"),
                div("muted","Drag a selected node to move the group. Shift-click to add or remove a node. Click a node body to edit it or empty space to clear."));
            if (!rec.busy) inspector.append(button("Create subgraph",createGroup,"go"),button("Remove selected",() => removeNode(n)));
            return;
        }
        const { inputs,outputs } = describe(n.kind,n.data);
        inspector.append(div("heading",stageLabel(n)),field("Node name",n.name,value => {
            n.name = value || n.kind;
            inspectorTitle(n.name);
            cards.get(n.id).firstChild.textContent = n.name;
            loops.captions();
            return persist();
        }));
        function toggle(label,checked,fn) {
            const l = el("label","toggle"), c = el("input");
            c.type = "checkbox"; c.checked = checked;
            c.disabled = rec.busy;
            c.onchange = safe(() => fn(c.checked));
            l.append(c,doc.createTextNode(label)); return l;
        }
        const updateValue = (values,key,value) => {
            values[key] = value;
            if (n.kind==="group" && values===n.values) {
                let id=n.id,child=n;
                while (child.kind==="group") {
                    const [childId,port]=JSON.parse(key);
                    id+="~"+childId;
                    child=child.data.nodes.find(c=>c.id===childId);
                    key=port;
                }
                invalidate(g,id);
            } else invalidate(g,n.id);
            // Preserve focus and the next socket click when a field loses focus.
            for (const a of g.nodes) if (!g.runs[a.id])
                cards.get(a.id).querySelector(".au-sub").textContent = stageLabel(a);
            const box = cards.get(n.id).querySelector(".au-media");
            if (box) showMedia(n,box);
            loops.captions();
            links();
            return persist();
        };
        const setting = (key,label,fallback) => field(label,n.data[key] ?? fallback,
            value => updateValue(n.data,key,value));
        const family=modesByKind.get(n.kind);
        if (family) {
            const selector=choice("Mode",family.options,n.kind,kind=>{
                selector.lastChild.value=n.kind;
                const next=changeMode(g,n,kind,message=>doc.defaultView.confirm(message));
                if (!next) return;
                current=next;
                picked=null;
                changed(next);
                if (!view.manual) fit();
            });
            selector.title=family.label;
            inspector.append(selector);
        }
        if (takesClips(n)) inspector.append(div("muted","Connect clips from top to bottom in edit order. Each batch stays together. The last socket adds another input."));
        if (n.kind==="gate") inspector.append(div("muted","Pauses only when Pass is false. Use Artist approval to always pause."));
        if (n.kind==="checkpoint") inspector.append(div("muted","Runs save progress automatically. Choose Cache to reuse upstream results across runs."));
        if (Object.hasOwn(operations,n.kind)) {
            inspector.append(choice("Operation",operations[n.kind],n.data.operator ?? defaultOp(n.kind),value => {
                n.data.operator = value;
                changed(n);
            }));
        }
        if (n.kind==="group") {
            const agents=n.data.nodes.filter(a=>modelStages.has(a.kind) && a.kind!=="concept");
            groupControls(n,g,{inspector,div,button,field,toggle,choice,changed,inputs,outputs,agents,providers,roles,
                open:()=>openGroup(n),save:shared=>saveGroup(n,shared)});
        }
        if (n.kind==="structured") taskControls(n,g,{inspector,div,button,field,toggle,choice,changed,updateValue,
            confirm:message=>doc.defaultView.confirm(message)});
        if (typedLogic.has(n.kind) || specFor(n)?.typed) {
            const type = choice("Item type",itemTypes,n.data.type || "media",value => {
                n.data.type = value;
                n.values={}; changed(n);
            });
            if (g.wires.some(w => w.to === n.id || w.from === n.id)) {
                type.lastChild.disabled = true;
                type.title = "Disconnect this node to change item type";
            }
            inspector.append(type);
        }
        if (n.kind==="cache") inspector.append(div("muted","Reuse cache keeps completed upstream work when files are unchanged. New run clears it."));
        if (n.kind==="retry") inspector.append(div("muted","Connect two outputs of a dedicated typed task. A false Pass requests another model response, then waits for review at the limit."));
        if (n.kind==="whileLoop") inspector.append(div("muted","Repeat while the counter is below the limit. Set a positive step and a maximum iteration count."));
        if (n.kind === "for") inspector.append(setting("start","Start",1),setting("count","Count",loopCount(n)),
            setting("step","Step",1),div("muted","Each value runs the connected nodes once."));
        if (n.kind === "each") inspector.append(setting("count","Repeats per item",loopCount(n)),
            div("muted","Connect a batch or enter one item per line."));
        const members = loops.members(n.id);
        if (members?.size > 1) inspector.append(button("Select loop · "+members.size+" nodes",() => {
            selected.clear();
            for (const id of members) selected.add(id);
            picked = null;
            highlight(); inspect(); focusCanvas();
        }));
        if (n.kind === "if") inspector.append(choice("Condition",branchTests,n.data.operator || "equals",value => {
            n.data.operator = value; changed(n);
        }),setting("target","Compare with",""),div("muted","Tests the item unless a separate test value is supplied."));
        if (n.kind === "merge") inspector.append(div("muted","Combine two branches in original order. One must be active per item."));
        if (n.kind === "concept") inspector.append(div("muted",
            "The Spaces Agent generates one still from your brief and optional reference. Connect Image to a media input."));
        else if (modelStages.has(n.kind)) {
            const roleOptions = Object.fromEntries(Object.entries(roles).map(([id,name]) => [id,"Role · "+name]));
            const building = ["draftScene","reconstruct","buildScene","matchmove"].includes(n.kind);
            const options = {...providers,...roleOptions};
            if (n.kind==="structured") delete options["codex-cli"];
            if (building) {
                delete options.spaces;
                delete options["codex-cli"];
                if (n.kind === "matchmove") {
                    inspector.append(div("muted","Track each moving plate locally. The agent aligns the cameras and builds one editable 3D environment. Stills get a static camera."),
                        choice("Camera motion",{auto:"Auto",free:"Free camera",tripod:"Tripod · rotation only"},
                            n.data.motion || "auto",value => { n.data.motion = value; changed(n); }),
                        choice("Numbered images",{sequence:"Group as sequences",single:"Separate stills"},
                            n.data.images || "sequence",value => { n.data.images = value; changed(n); }));
                } else if (n.kind==="reconstruct") inspector.append(div("muted","Share camera data and first and last views to estimate one environment and the camera placements."));
                else inspector.append(div("muted","Build an editable layout with shapes, lights and a camera from the concept image and brief."));
            }
            inspector.append(choice(["agent","structured"].includes(n.kind) || building ? "Agent" : "Reviewer",
                options,n.provider || "spaces",value => {
                    n.provider = value;
                    changed(n);
                }));
            const role = Object.hasOwn(roles,n.provider);
            const provider = role ? roleMap()[n.provider] : n.provider || "spaces";
            if (role) inspector.append(div("muted",providers[provider] || "Assign this role before running."));
            if (building && ["spaces","codex-cli"].includes(provider)) inspector.append(div("muted",
                "Assign a connected MCP client to this role before running."));
            else if (provider === "spaces") inspector.append(div("muted",n.kind === "agent" ?
                "Uses the Agent’s configured orchestrator." : "Uses the Agent’s QA judge."));
            else if (provider === "codex-cli") inspector.append(div("muted",
                "Automatic · needs local ChatGPT sign-in and AGENTY_AUTOMATION_CODEX=1 on the Agent host."));
            else if (provider) inspector.append(div("muted",building ?
                "Choose a vision model in your MCP client. Copy the prompt from Run when the request is ready." :
                "Copy the prompt from Run when the request is ready. Choose the model in your MCP client. No API fallback."));
            inspector.append(button("Configure roles…",configureRoles));
        }
        if (!builtins[n.kind]) {
            inspector.append(button(n.kind==="workflow"?"Open ComfyUI ↗":"Open source copy ↗",() => editSource(n)));
            if (n.kind==="workflow" && !isDraft(n)) inspector.append(button("Approve for library",() => workflows.approve(n)));
            const replace = async get => {
                const replacement = await get();
                if (!editable() || !g.nodes.includes(n)) return;
                replacement.id = n.id;
                replacement.name = n.name;
                replacement.x = n.x;
                replacement.y = n.y;
                // Keep bindings only when they still identify the same field.
                const fresh = describe(n.kind,replacement.data);
                const same = p => inputs.some(a => a.id === p.id && a.type===p.type && a.placeholder===p.placeholder && (p.placeholder || a.name===p.name));
                const kept = fresh.inputs.filter(same).map(p => p.id);
                if (g.wires.some(w => w.to === n.id && !kept.includes(w.in)))
                    throw Error("A connected control changed. Disconnect it before replacing the source.");
                replacement.exposed = [...new Set([...replacement.exposed,...n.exposed.filter(id => kept.includes(id))])];
                replacement.locked = n.locked.filter(id => kept.includes(id));
                for (const id of kept) if (Object.hasOwn(n.values,id)) replacement.values[id] = n.values[id];
                const nodes = g.nodes.map(a => a === n ? replacement : a);
                order({...g,nodes},false);
                if (!isDraft(n) && !doc.defaultView.confirm("Replace this snapshot and reset dependent results?")) return;
                g.nodes = nodes; current = replacement; picked = null;
                changed(current);
                if (n.kind==="workflow") {
                    if (!view.manual) fit();
                    say("Workflow applied · Connect Media or For Each to its input sockets");
                }
            };
            if (n.kind === "workflow") {
                if (H.hasEditor(n)) {
                    inspector.append(div("heading","Workflow inputs"),div("muted",
                        "Add a placeholder, name it in ComfyUI and connect it to your graph. Finish with a Save or Preview node."));
                    for (const [type,[label]] of Object.entries(placeholders))
                        inspector.append(button("+ "+label,()=>H.addPlaceholder(n,type)));
                    inspector.append(button("Apply workflow",()=>replace(()=>H.editedWorkflow(n)),"go"));
                } else {
                    if (isDraft(n)) inspector.append(div("muted","Double-click to build a new workflow, or use the current ComfyUI canvas."));
                    inspector.append(button(isDraft(n)?"Use current canvas":"Update from canvas",() => replace(() => H.workflow())));
                }
            } else for (const d of H.openDocuments(v)) {
                if (d.kind === n.kind) inspector.append(button("Update from " + d.name,() => replace(d.get)));
            }
            const details = el("details");
            details.append(el("summary",null,"Expose inputs & outputs"));
            const expose = (p,output) => {
                if (p.placeholder) {
                    details.append(div("muted",p.name+" · Automation input"));
                    return;
                }
                const list = output ? n.outputs : n.exposed;
                details.append(toggle((output ? "Out · " : "")+p.name,list.includes(p.id),on => {
                    if (on) list.push(p.id);
                    else {
                        list.splice(list.indexOf(p.id),1);
                        delete n.values[p.id];
                        g.wires = g.wires.filter(w => {
                            if (output && w.from === n.id && w.out === p.id) { invalidate(g,w.to); return false; }
                            return output || w.to !== n.id || w.in !== p.id;
                        });
                    }
                    picked = null; changed(n);
                    inspector.querySelector("details").open = true;
                }));
            };
            inputs.forEach(p => expose(p,false));
            if (n.kind === "workflow") for (const [id,node] of Object.entries(n.data.graph))
                if (!Object.hasOwn(placeholders,node.class_type) && !outputs.some(o => o.id === id)) outputs.push({id,name:node.class_type+" #"+id});
            outputs.forEach(p => expose(p,true));
            inspector.append(details);
        }
        for (const p of ports(n).inputs) {
            const w = g.wires.find(w => w.to === n.id && w.in === p.id);
            if (w) {
                inspector.append(div("muted",p.name+" ← "+g.nodes.find(x => x.id === w.from).name));
                continue;
            }
            if (takesClips(n) && p.type==="clip" && !n.values[p.id]) continue;
            if (n.kind === "merge") {
                inspector.append(div("muted","Connect the "+p.name+" input."));
                continue;
            }
            const locked = n.locked.includes(p.id);
            const update = value => {
                if (rec.busy || locked) return;
                updateValue(n.values,p.id,value).catch(e => say(e.message));
            };
            const value = n.values[p.id] ?? p.value;
            const options = p.choices?.slice() || comboChoices(n,p,globalThis.LiteGraph?.registered_node_types);
            let input;
            if (options.length) {
                if (!options.includes(value)) options.unshift(value);
                const labels=p.name==="Camera motion" ? {auto:"Auto",free:"Free camera",tripod:"Tripod · rotation only"} :
                    p.name==="Numbered images" ? {sequence:"Group as sequences",single:"Separate stills"} : {};
                input = choice(p.name,Object.fromEntries(options.map(x => [x,labels[x] || x])),value,update);
            } else if (p.type === "boolean" && n.kind !== "each") {
                input = choice(p.name,{true:"True",false:"False"},String(value),x => update(x === "true"));
            } else {
                input = field(p.name,value,update,p.type === "text" || n.kind === "each");
            }
            if (n.kind !== "each" && (p.type === "int" || p.type === "float")) {
                input.lastChild.type = "number";
                input.lastChild.step = p.type === "int" ? "1" : "any";
            }
            if (locked) input.lastChild.disabled = true;
            inspector.append(input);
            if (!locked && (p.type === "media" || p.id === "files")) {
                inspector.append(button("Browse…",() => openFilePicker(v.container,{
                    id:"automation-media",title:"Choose media",kind:"image",multiple:p.id === "files" || n.kind === "each",
                    onPick:async files => { update(files.map(f => f.path).join("\n")); inspect(); return {ok:true}; },
                })));
            }
            if (!builtins[n.kind]) inspector.append(toggle("Lock value",locked,on => {
                n.locked = on ? [...n.locked,p.id] : n.locked.filter(id => id !== p.id);
                changed();
            }));
        }
        if (n.kind === "qa") {
            const targets = repairTargets(g,n);
            if (targets.length || n.repair) {
                const label = el("label","field","Retry once on failure · adjust prompt");
                const select = el("select");
                select.append(new Option("Off", ""));
                for (const p of targets) select.append(new Option(p.name,p.id));
                if (n.repair && !targets.some(p => p.id === n.repair))
                    select.append(new Option("Unavailable · choose Off",n.repair));
                select.value = n.repair || "";
                select.disabled = rec.busy;
                select.onchange = () => { n.repair = select.value; changed(n); };
                label.append(select);
                inspector.append(label);
            }
        }
        const actions = div("actions");
        actions.append(button("Duplicate",()=>clipboard.run("duplicate")),
            button("Remove",() => removeNode(n)));
        if (n.kind!=="group") actions.append(button("Create subgraph",createGroup));
        inspector.append(actions);
        if (rec.busy) for (const b of inspector.querySelectorAll("button")) b.disabled = true;
    }
    function runList() {
        const pos = runs.scrollTop;
        runs.replaceChildren();
        let plan;
        try { plan = planRun(g); } catch (e) { runs.append(div("muted",e.message)); return; }
        const pending = externalJobs(g).filter(r => r.job.queued && r.job.external!=="spaces");
        if (pending.length) {
            const job = pending[0].job;
            const box = div("handoff");
            box.append(div("heading","Waiting for "+providers[job.external]),
                div("muted",pending.length+(pending.length===1 ? " request" : " requests")+" · "+
                    (rec.busy ? "Checking for results" : "Resume to collect results")));
            if (!["codex-cli","spaces"].includes(job.external)) {
                const prompt = el("textarea");
                prompt.readOnly = true;
                prompt.setAttribute("aria-label","MCP prompt");
                prompt.value = clientPrompt(job);
                const client = {codex:"Codex",claude:"Claude",mcp:"MCP"}[job.external];
                box.append(prompt,button("Copy "+client+" prompt",async () => {
                    try {
                        await doc.defaultView.navigator.clipboard.writeText(prompt.value);
                        say("Paste the prompt into "+client+" · the run will wait for results");
                    } catch {
                        prompt.focus(); prompt.select(); say("Prompt selected · copy it to your client");
                    }
                },"go"));
            }
            runs.append(box);
        }
        const table = el("table");
        const head = el("tr");
        head.append(el("th",null,"Shot"));
        const mediaPorts = new Map();
        for (const {n} of plan) {
            head.append(el("th",null,n.name));
            mediaPorts.set(n.id,ports(n).outputs.find(o => o.type === "media" || o.type === "scene")?.id);
        }
        table.append(head);
        for (let i=0; i<Math.max(...plan.map(p => p.count)); i++) {
            const tr = el("tr");
            tr.append(el("td",null,String(i+1).padStart(3,"0")));
            for (const {n,sizes} of plan) {
                const cell = el("td"), r = g.runs[n.id]?.[i];
                if (r) {
                    const state = r.state !== "running" ? r.state : r.job?.queued ?
                        "Waiting for "+providers[r.job.external] : r.job?.progress || r.state;
                    const b = button(r.decision ? "Approved" : r.branch || state,() => { current = n; detail(n,i); },"state");
                    b.dataset.state = r.state;
                    cell.append(b);
                    if (valueKinds.has(n.kind) && r.out) {
                        const text = div("filename",String(r.out.result));
                        text.title = String(r.out.result);
                        cell.append(text);
                    }
                    const path = r.out?.[n.kind === "if" && mediaPorts.get(n.id) ? r.branch : mediaPorts.get(n.id)];
                    if (path) {
                        const name = div("filename",path.split(/[\\/]/).pop());
                        name.title = path; cell.append(name);
                    }
                } else cell.textContent = sizes.get(n.id) > i ? "Pending" : "—";
                tr.append(cell);
            }
            table.append(tr);
        }
        runs.append(table);
        runs.scrollTop = pos;
    }
    function detail(n,i) {
        inspectorTitle(n.name);
        const r = g.runs[n.id]?.[i];
        inspector.replaceChildren(div("heading",n.name+" · "+(i+1)));
        if (!r) return;
        const assignment = r.job || (n.kind === "sequence" && g.runs[n.id][0]?.job);
        if (assignment?.external) inspector.append(div("muted",providers[assignment.external]+" · "+assignment.role));
        const preview = (type,path,label) => {
            if (type === "media" && /\.(png|jpe?g|webp|gif|bmp)$/i.test(path)) {
                const pic = el("img","preview");
                pic.src = api.apiURL("/imageviewer/thumb?path="+encodeURIComponent(path));
                pic.alt = label; inspector.append(pic);
            }
            inspector.append(button(label+" ↗",() => H.openResult(v,type,path)));
            inspector.append(div("muted",path));
        };
        for (const p of ports(n).outputs) {
            const value = r.out?.[p.id];
            if (value == null || (p.id === "report" && (r.review || value?.summary===r.note))) continue;
            if (Object.hasOwn(scalarTypes,p.type)) {
                inspector.append(div("note",String(value)));
                if (n.kind === "agent" && !rec.busy) inspector.append(button("Use lines as variations",() => {
                    const lines = make("variants");
                    lines.values.lines = value;
                    add(lines);
                    say("Check one line per shot before connecting the variations");
                }));
            }
            else if (typeof value==="object") {
                inspector.append(div("heading",p.name),div("note",JSON.stringify(value,null,2).slice(0,4000)));
            } else preview(p.type==="mask"?"media":p.type,value,p.name);
        }
        if (r.repair) {
            inspector.append(div("note","Retried once · "+r.repair.review.summary));
            for (const [name,path] of Object.entries(r.repair.original.out)) preview("media",path,"Original #"+name);
        }
        if (r.note) inspector.append(div("note",r.note));
        const review = n.kind === "sequence" ? g.runs[n.id][0].review : r.review;
        if (review) for (const w of review.windows) {
            inspector.append(div("heading","Shots "+w.first+"–"+w.last+" · "+w.state));
            if (w.summary && w.summary !== r.note) inspector.append(div("note",w.summary));
            for (const c of w.checks) inspector.append(div("note",(c.shot ? "Shot "+c.shot+" · " : "")+c.result+" · "+c.criterion+" "+(c.note || "")));
        }
        if (rec.busy || r.state === "skipped") return;
        if (r.state === "running") inspector.append(div("note", r.job
            ? "Choose Resume to check the saved job."
            : "Submission unconfirmed. Check the original queue before resetting to avoid duplicate charges."));
        if (["waiting","failed","unavailable"].includes(r.state) && r.out) {
            const label = r.state === "waiting" ? "Approve" : "Accept exception";
            inspector.append(button(label + (n.kind === "sequence" ? " · entire sequence" : ""),() => {
                approve(g,n,i); changed(); say("Decision saved · Resume to continue");
            },"go"));
        }
        inspector.append(button("Reset this stage",() => {
            invalidate(g,n.id,n.kind === "sequence" ? undefined : i);
            changed(); say("Reset · Resume to run again");
        }));
        if (n.kind === "qa" || n.kind === "approval") inspector.append(button("Reset source for this shot",() => {
            retry(compile(g),n,i); changed(); say("Source reset · Resume to run again");
        }));
    }
    async function run(test) {
        if (rec.busy) return;
        const plan = planRun(g,test);
        const mappings = roleMap();
        const summary = [];
        for (const {n,count,grouped} of plan) {
            if (test && grouped) continue;
            const jobs = isBatchStage(n) ? 1 : count;
            let pending = 0, checking = 0;
            for (let i=0; i<jobs; i++) {
                const row = g.runs[n.id]?.[i];
                if (!row || row.state === "pending") pending++;
                if (row?.state === "running" && row.job) checking++;
            }
            const model = modelStages.has(n.kind) ? " · "+providers[resolveProvider(n,mappings)]+
                (n.kind === "sequence" ? " · overlapping groups" : ["matchmove","reconstruct"].includes(n.kind) ?
                    " · track locally, share previews and solve data"+(n.data.images === "single" ? "" :
                        " · numbered images include the full sequence on disk") : "") : "";
            if (pending && n.kind==="retry") summary.push(n.name+" · up to "+(n.values.max ?? 1)+" additional model calls per rejected item");
            if (pending) summary.push(n.name+" × "+pending+model+(n.repair ? " · up to one extra generation per failed shot" : ""));
            if (checking) summary.push(n.name+" · check "+checking+" saved jobs");
        }
        if (plan.some(({n})=>n.kind==="spread" && !g.runs[n.id])) summary.unshift("List lengths are determined during the run. Confirm any additional per-item agent or workflow calls after unpacking.");
        if (summary.length && plan.some(({n}) => n.kind === "if")) summary.unshift("Upper limits shown. Inactive branches are skipped.");
        if (summary.length && !doc.defaultView.confirm("Run pending work? Workflows and agent calls can incur charges. Use only trusted documents.\n\n"+summary.join("\n"))) return;
        rec.stop = false;
        rec.busy = true;
        mode = "Run";
        draw();
        say("Running · checkpoints saved in this browser");
        try {
            const msg = await execute(g,{...H.host,notify:message=>notice("info","Automation",message),confirmBatch:stages=>
                doc.defaultView.confirm("Unpacked list. Continue with these per-item calls?\n\n"+stages.join("\n"))},{test,mappings,stop:() => rec.stop,save:async () => {
                await persist();
                if (mode === "Run" && !rec.closed) runList();
            }});
            say(msg);
        } finally { rec.busy = false; if (!rec.closed) draw(); }
    }
    function setMode(name) {
        mode = name;
        selected.clear();
        picked = null;
        draw();
        if (mode === "Build") focusCanvas();
    }
    async function saveGraph() {
        await persist();
        await refresh();
        say("Saved in this browser");
    }
    function viewMenu() {
        return [
            ...["Build","Run"].map(name => ({
                label:(mode === name ? "✓ " : "") + (name === "Build" ? "Graph" : "Run history"),
                run:() => setMode(name),
            })),
            ...(mode === "Build" ? ["-",
                {label:"Fit graph", keys:"F", disabled:!g.nodes.length, run:() => { fit(); focusCanvas(); }},
                {label:library.hidden ? "Show node library" : "Hide node library",
                    run:() => main.querySelector(".au-library-toggle").click()},
            ] : []),
        ];
    }
    function draw() {
        if (!g) return;
        title.value = g.name; title.disabled = rec.busy;
        title.onchange = safe(() => {
            g.name = title.value = title.value.trim() || "Automation";
            v.vtRelabel(rec.key,g.name);
            return persist();
        });
        syncTools();
        const modes = div("modes");
        for (const [name,icon,tip] of [["Build","build","Edit the automation graph"],["Run","runs","View run history"]]) {
            const b = action(icon,name,() => setMode(name),tip);
            b.setAttribute("aria-pressed",mode === name);
            modes.append(b);
        }
        bar.replaceChildren(title,modes);
        if (editable()) {
            for (const [name,redo] of [["Undo",false],["Redo",true]]) {
                const b = action(name.toLowerCase(),name,() => historyStep(redo),
                    name+" · Ctrl/Cmd+"+(redo?"Shift+":"")+"Z","icon");
                b.dataset.history = name.toLowerCase();
                bar.append(b);
            }
            syncHistory();
            bar.append(action("circle-plus","Add node",() => openMenu(),"Add node (Tab)","add-node"));
        }
        if (mode === "Build") {
            bar.append(action("fit","Fit",() => { fit(); focusCanvas(); },"Frame all nodes (F)","icon"));
            if (editable()) bar.append(action("roles","Roles",configureRoles,"Configure agent roles","icon"));
        }
        bar.append(div("spacer"));
        const resume = Object.keys(g.runs).length > 0;
        if (!rec.busy && resume && compile(g).nodes.some(n=>n.kind==="cache"))
            bar.append(action("cache","Reuse cache",()=>{
                const keep=cachedRuns(g);
                if (!Object.keys(keep).length) throw Error("No completed cache available");
                if (!doc.defaultView.confirm("Keep completed stages leading to Cache nodes and clear the remaining results? Reset the sources instead if files have changed.")) return;
                g.runs=keep; delete g.runId;
                changed(); say("Cached work kept · Resume to run the remaining stages");
            },"Keep completed work up to cache nodes","reset"));
        if (!rec.busy && resume) bar.append(action("restart","New run",() => {
            if (!doc.defaultView.confirm("Clear all checkpoints and decisions for this graph? Output files stay on disk.")) return;
            g.runs = {};
            delete g.runId;
            changed(); say("Ready for a new run");
        },"Clear checkpoints and decisions for a new run","reset"));
        if (rec.busy) {
            bar.append(action("pause","Pause",() => { rec.stop = true; say("Pausing after the current job"); },
                "Pause after the current job","go"));
        } else {
            bar.append(action("save","Save",saveGraph,"Save in this browser","icon"),
                action("export","Export",exportFile,"Export automation as JSON","icon"),
                action("test","Test one",() => run(true),"Test one item without group stages","test"),
                action("play",resume ? "Resume" : "Run all",() => run(false),
                    resume ? "Resume pending work" : "Run all items","go"));
        }
        main.dataset.mode = mode;
        if (mode!=="Build") cancelDrag();
        if (mode === "Build") { if (current && !g.nodes.includes(current)) current=null; drawLibrary(); graph(); inspect(); }
        else {
            runList();
            inspectorTitle("Automation review");
            inspector.replaceChildren(div("heading","Review"),div("muted","Select a stage result to view its files, check findings or approve."));
        }
    }
    async function refresh() {
        if (!g) return;
        groups = await store("getAll",undefined,"subgraphs");
        await workflows.refresh();
        if (mode === "Build" && !rec.closed) {
            drawLibrary(); links();
            if (current && !inspector.matches(":focus-within") && !inspector.querySelector(".au-manage")) inspect();
        }
    }
    safe(async () => {
        if (!g) g = rec.graph = await store("get",rec.key.slice(11));
        if (!g) { say("This document is unavailable in this browser. Open a new automation to import a copy."); return; }
        upgradeClips(g);
        syncClipInputs(g);
        history=graphHistory(g);
        current = g.nodes[0];
        draw();
        if (g.nodes.length) fit();
        say("Autosaved locally · Tab to add · Delete to remove · Drag to pan · Wheel to zoom · F to frame all");
        if (g.nodes.length) await persist();
        await refresh();
    })();
    return {
        hidden,
        shown: safe(async () => {
            v._auParams = seatInspector;
            resize.observe(stage);
            seatInspector();
            syncTools();
            if (mode === "Build") focusCanvas();
            await refresh();
        }),
        dispose() { resize.disconnect(); cancelDrag(); },
        viewMenu, inRunMode:() => mode === "Run", showGraph:() => setMode("Build"), editable, save:safe(saveGraph), addNode:() => openMenu(), configureRoles:safe(configureRoles),
        historyStep,canStep,clipboardMenu:clipboard.menu,openSaved:safe(openSaved),refresh:safe(refresh),fit,importFile:safe(async () => add(await browseNode())),exportFile:safe(exportFile),
    };
}
