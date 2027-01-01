// Production adapters. Use the same host, auth and document formats as each editor.
import {viewerOperations} from "./imageViewer_automationViewer.js";
import { trackSet, addCameras, cameraPreviews } from "./imageViewer_automationMatchmove.js";
import { api } from "../../scripts/api.js";
import { makeScene, makePrimitiveItem, makeCameraItem, lookRotation, newId } from "./imageViewer_scene3d.js";
import { makeLightItem } from "./imageViewer_worldData.js";
import { app } from "../../scripts/app.js";
import { queueWithAuth } from "./imageViewer_comfyAuth.js";
import { asPrompt } from "./imageViewer_compAiWorkflow.js";
import { outputRefs } from "./imageViewer_compExtra.js";
import { HISTORY_FILES_TYPE } from "./imageViewer_historyData.js";
import { HISTORY_TYPE, uploadPicture } from "./imageViewer_atlasDrops.js";
import { placeholders } from "./imageViewer_automationWorkflow.js";
import { copy, make, materialize, ports, wrapBlueprint, uid } from "./imageViewer_automationModel.js";

async function request(path, data) {
    const res = await api.fetchApi(path, data === undefined ? {cache:"no-store"} : {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data),
    });
    const text = await res.text();
    let value;
    try { value = JSON.parse(text); } catch { throw Error(text.slice(0,240) || "HTTP " + res.status); }
    if (!res.ok) throw Error(value.error || "HTTP " + res.status);
    return value;
}
const post = (name, data) => request("/imageviewer/" + name, data);
const file = (action, source) => post("automation", {action,source});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function agent(action, body) {
    const send = window.agentYViewerBridge?.automation;
    if (!send) throw Error("Start the Spaces Agent and reload its extension.");
    return send(action, body);
}

export async function savedWorkflows(viewer) {
    return viewer._cpWfSaved();
}

// ComfyUI serves its own official catalogue as static assets outside /api.
// Stay on one catalogue for both the index and individual workflows.
async function templateAsset(name) {
    const path = "/templates/" + encodeURIComponent(name) + ".json";
    const response = await fetch(api.fileURL ? api.fileURL(path) : path);
    if (!response.ok) throw Error("ComfyUI template unavailable · " + name);
    return response.json();
}

export async function officialTemplates() {
    let index, load = templateAsset;
    try {
        index = await templateAsset("index");
        if (!Array.isArray(index) || !index.length) throw Error("No template index");
    } catch {
        // A standalone Spaces install also ships a copy of the official library.
        index = await post("automation",{action:"templates"});
        load = name => post("automation",{action:"template",name});
    }
    const groups = [];
    for (const group of index) {
        if (!Array.isArray(group.templates) || (group.moduleName && group.moduleName !== "default")) continue;
        const items = [];
        for (const t of group.templates) {
            if (typeof t.name !== "string" || !/^[\w.-]+$/.test(t.name)) continue;
            const title = t.title || t.name;
            items.push({title, name:t.name, search:[title,t.name,t.tags,t.models,group.title].join(" ").toLowerCase(),
                get:async () => importNode(await load(t.name),title)});
        }
        if (items.length) groups.push({title:group.title || group.category || "Workflows", items});
    }
    if (!groups.length) throw Error("No official ComfyUI templates found.");
    return groups;
}

export async function workflow(path) {
    const ui = path ? await request("/userdata/" + encodeURIComponent("workflows/" + path)) : null;
    if (path) return importNode(ui, path.split("/").pop().replace(/\.json$/i,""));
    const prompt = await app.graphToPrompt();
    if (prompt.workflow?.nodes?.length === 1 && prompt.workflow.definitions?.subgraphs?.length)
        return importNode(prompt.workflow, "Canvas subgraph");
    if (!Object.keys(prompt.output || {}).length) throw Error("Empty workflow");
    return make("workflow", { graph:prompt.output, ui:prompt.workflow?.nodes ? prompt.workflow : null },
        "Canvas workflow");
}
export async function importNode(json, name) {
    if (json.comp === 1) return make("comp", json, name);
    if (json.mgscene === 1) return make("motion", json, name);
    if (Array.isArray(json.items)) return make("scene", json, name);
    json = wrapBlueprint(json);
    return make("workflow", { graph:await asPrompt(copy(json)), ui:json.nodes ? json : null }, name);
}

// Capture open documents without changing the artist's tab, including unsaved edits.
export function openDocuments(v) {
    const docs = [];
    for (const key of v.tabOrder) {
        const c = v._cpState().tabs[key], m = v._mgState().tabs[key];
        const kind = c ? "comp" : m ? "motion" : v.isPrevizTab(key) ? "scene" : null;
        if (!kind) continue;
        const data = c ? c.editor?.comp() || c.pending : m ? m.editor?.getScene() || m.pending : v.previzScene(key);
        if (!data) continue;
        const name = v.tabLabels[key] || kind;
        docs.push({name, key, kind, get() {
            const n = make(kind, data, name);
            const base = (c || m)?.path?.replace(/[^\\/]+$/,"");
            const absolute = s => !s || !base || /^(?:[a-z]+:|[\\/])/i.test(s) ? s : base+s;
            if (c) for (const obj of n.data.nodes) {
                if (obj.type !== "write" && obj.file) obj.file = absolute(obj.file);
            }
            if (m) for (const obj of Object.values(n.data.assets || {})) obj.src = absolute(obj.src);
            return n;
        }});
    }
    return docs;
}
// A drag normally carries one representative frame per tile. The open viewer
// also has the full snapshots, including every frame in a selected sequence.
export function droppedMedia(v, transfer) {
    let data;
    try { data = JSON.parse(transfer.getData(HISTORY_TYPE)); }
    catch { throw Error("Could not read the History selection."); }
    const items = data?.items ?? [data];
    if (!Array.isArray(items) || !items.length) throw Error("Drop media from History.");
    if (v._historyDragSnaps?.length === items.length) return historyPaths(v,v._historyDragSnaps.flat());
    if (items.some(i => i?.isSequence)) {
        const sets = JSON.parse(transfer.getData(HISTORY_FILES_TYPE) || "null")?.sets;
        if (!Array.isArray(sets) || sets.length !== items.length) throw Error("Drag the full sequence from the History panel.");
        return historyPaths(v,sets.flat().map(path => ({path})));
    }
    return historyPaths(v,items);
}

async function historyPaths(v,items) {
    if (!items.length) throw Error("Drop media from History.");
    const paths = [];
    for (const item of items) {
        const {subfolder,type,url,name} = item || {};
        const filename = item?.filename || name;
        let path = item?.path;
        if (item?.dropped || (!path && /^(blob:|data:)/i.test(url))) {
            // Only the viewer's own desktop drops can supply browser-local bytes.
            if (!url?.startsWith("blob:") || !v._droppedObjectUrls?.includes(url))
                throw Error("Save the media to disk before adding it to Automation.");
            const response = await fetch(url);
            if (!response.ok) throw Error("Could not read the local media.");
            const blob = await response.blob();
            path = (await uploadPicture(blob,name || filename)).path;
        } else if (type === "temp" || (!path && filename)) {
            // Resolve ComfyUI outputs by name and keep temporary previews.
            path = (await file("resolve",path || {filename,subfolder,type})).path;
        }
        if (typeof path !== "string" || !path.trim() || /[\r\n]/.test(path))
            throw Error("One or more History items have no usable file path.");
        paths.push(path);
    }
    return paths;
}

export async function selected(v) {
    const clips = v._agentEdit()?.selected;
    if (clips?.length) return clips.map(c => c.file);
    const selected = v.selectedHistorySnapshots();
    return historyPaths(v,selected.length ? selected.flatMap(s => s.snapshot) : v.agentHistorySelection().items);
}
export async function openResult(v, type, path) {
    if (type === "cut") return v.editTlOpenPath(path);
    if (type === "comp") return v.compOpenFile(path);
    if (type === "motion") return v.mgOpenFile(path);
    if (type === "scene") return v.previzOpenScenePath(path, {newTab:true});
    return v._depsShowFile(path);
}
async function documentPath(kind, data, name) {
    const r = kind === "scene" ? await post("scene", {name,format:"json",rule:true,scene:data})
        : await post("automation", {action:kind,data});
    if (!r.path) throw Error("No saved document");
    return r.path;
}
// A node owns a snapshot. ComfyUI owns the editing tab. Never load the
// runtime paths into the editor or capture an unrelated tab on Apply.
const editors = new WeakMap();
const activeTab = () => app.extensionManager?.workflow?.activeWorkflow ?? app.workflowManager?.activeWorkflow;
function checkEditor(n) {
    const session=editors.get(n);
    if (!session || (session.tab && activeTab()!==session.tab) ||
        (!session.tab && session.graph!==app.graph))
        throw Error("Switch back to the ComfyUI tab for "+n.name+" before applying edits");
}
export function hasEditor(n) { return editors.has(n); }
export async function editedWorkflow(n) {
    checkEditor(n);
    const fresh=await workflow();
    checkEditor(n);
    if (!fresh.outputs.length) throw Error("Add a Save Image, Save Video, Save Audio or Preview Image output to the workflow");
    return fresh;
}
export function addPlaceholder(n,type) {
    checkEditor(n);
    if (!Object.hasOwn(placeholders,type)) throw Error("Unknown placeholder");
    const node=globalThis.LiteGraph?.createNode?.(type);
    if (!node) throw Error("Restart ComfyUI to register the Spaces Automation inputs");
    const canvas=app.canvas, graph=canvas?.graph || app.graph;
    const [x,y,w,h]=canvas?.visible_area || [0,0,800,400];
    const pos=[x+w*.15,y+h*.35];
    const nodes=graph._nodes || [];
    const name=node.widgets?.find(w=>w.name==="name");
    if (name) {
        const base=placeholders[type][0];
        const used=new Set(nodes.filter(n=>Object.hasOwn(placeholders,n.type))
            .map(n=>n.widgets?.find(w=>w.name==="name")?.value));
        for (let i=2;used.has(name.value);i++) name.value=base+" "+i;
    }
    while (nodes.some(other=>other.pos && Math.abs(other.pos[0]-pos[0])<250 && Math.abs(other.pos[1]-pos[1])<120))
        pos[1]+=135;
    node.pos=pos;
    graph.beforeChange?.();
    try { graph.add(node); }
    finally { graph.afterChange?.(); }
    canvas?.selectNode?.(node);
    canvas?.centerOnNode?.(node);
    canvas?.setDirty?.(true,true);
}
function showCanvas(v) {
    if (v.comfyGraphPanel) {
        if (v._dockMaxId && v._dockMaxId!=="comfyGraph") v.dockToggleMaximized(v._dockMaxId,false);
        v.setPanelDocked("comfyGraph",true);
        if (v.isPanelCollapsed("comfyGraph")) v.dockToggleCollapsed("comfyGraph",false);
    } else if (!v.pageDockSide?.()) v.setPageDock?.("bottom",{save:false});
}
export async function editSource(v, n) {
    if (n.kind!=="workflow") return openResult(v,n.kind,await documentPath(n.kind,materialize(n,n.values),n.name));
    const previous=editors.get(n);
    if (previous && (previous.tab ? previous.tab===activeTab() : previous.graph===app.graph)) {
        showCanvas(v);
        return true;
    }
    if (!activeTab() && app.graph?._nodes?.length &&
        !window.confirm("This ComfyUI version may replace the current canvas. Save any edits first. Continue?")) return false;
    const data=copy(n.data);
    const title="Automation "+n.name.replace(/[\\/:*?"<>|]/g," ").slice(0,64)+" "+uid().slice(0,8);
    showCanvas(v);
    if (data.ui) {
        // A fresh tab must not be identified as the original saved workflow.
        delete data.ui.id;
        const loaded=await app.loadGraphData(data.ui,true,true,title);
        if (loaded===false) throw Error("ComfyUI could not open this workflow");
    } else await app.loadApiJson(data.graph,title);
    editors.set(n,{tab:activeTab(),graph:app.graph});
    return true;
}

async function runPrompt(n, data, job, checkpoint) {
    if (!job.prompt) {
        for (const p of ports(n).inputs.filter(p => p.type === "media")) {
            const inputs = data.graph[p.path[1]].inputs;
            const key = p.path.at(-1), src = inputs[key];
            if (/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(src)) inputs[key] = (await file("input",src)).name;
        }
        const queued = await queueWithAuth(api, 0, {output:data.graph,workflow:data.ui || {}});
        if (!queued.prompt_id) throw Error("Submission returned no prompt ID");
        job.prompt = queued.prompt_id;
        await checkpoint(job);
    }
    for (let k=0; k<21600; k++) {
        const history = await request("/history/" + encodeURIComponent(job.prompt));
        const entry = history[job.prompt];
        if (!entry) { await wait(1000); continue; }
        if (entry.status?.status_str === "error") throw Error("ComfyUI failed · " + job.prompt);
        const out = {};
        for (const id of n.outputs) {
            const value = entry.outputs?.[id];
            const refs = [...outputRefs(value), ...(value?.audio || [])];
            if (refs.length !== 1) throw Error("Output #" + id + " needs one saved media file per shot. Found " + refs.length);
            out[id] = (await file("resolve",refs[0])).path;
        }
        return out;
    }
    throw Error("Prompt still unconfirmed. Check the queue before retrying.");
}

async function render(kind, data, job, checkpoint, name) {
    const motion = kind === "motion", route = motion ? "mg_render" : "comp_render";
    if (!job.id) {
        const format = motion || data.format.frames > 1 ? "mp4" : "png";
        const r = await post(route, {path:job.path,format,name});
        job.id = motion ? r.id : r.job;
        if (!job.id) throw Error("Missing render job");
        await checkpoint();
    }
    for (let k=0; k<21600; k++) {
        const r = await post(route + (motion ? "?id=" : "?job=") + encodeURIComponent(job.id));
        if (r.state === "done") {
            const path = motion ? r.path : r.result?.path;
            if (!path) throw Error("No rendered file");
            return path;
        }
        if (["error","stopped","cancelled"].includes(r.state)) throw Error(r.error || "Render stopped");
        await wait(1000);
    }
    throw Error("Render status unknown. Check before retrying.");
}

// Use the same item constructors as the 3D editor. The MCP client supplies
// layout data only. It never targets an open scene or chooses the save path.
function environmentScene({camera,objects,lights},concept) {
    const scene = makeScene();
    if (camera) {
        const cam = makeCameraItem("Concept camera", {position:camera.position, fov:camera.fov,
            resolution:camera.resolution, rotation:lookRotation(camera.position,camera.target),
            ...(concept && {reference:{src:{path:concept},opacity:0,wipe:1}})});
        scene.items.push(cam);
        scene.activeCamera = cam.id;
    }
    for (const {shape,name,position,rotation,scale,color} of objects) {
        const item = makePrimitiveItem(shape,name);
        delete item.offset; // MCP specifies the centre, not the editor's ground pivot.
        scene.items.push(Object.assign(item,{position,rotation,scale,color}));
    }
    for (const {type,name,position,rotation,color,intensity} of lights) {
        const light = makeLightItem(newId("light"),type);
        Object.assign(light.light,{color,intensity});
        scene.items.push(Object.assign(light,{name,position,rotation}));
    }
    return scene;
}

async function conceptImage(turn,reference) {
    // A reply can name the final pick among several outputs, but cannot
    // nominate an arbitrary file on the artist's machine.
    const images = (turn.files || []).filter(f => f.kind === "image" && f.path && f.path !== reference);
    const picks = images.length === 1 ? images : images.filter(f => f.path === turn.reply?.trim());
    if (picks.length !== 1) throw Error("Expected one generated image. Check the Agent turn and choose a final output.");
    const {path} = await file("resolve",picks[0].path);
    if (!path) throw Error("The generated image could not be located");
    return path;
}

async function preview(url) {
    const res = await api.fetchApi(url,{cache:"no-store"});
    if (!res.ok) throw Error("Cannot read plate preview · "+res.status);
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = "";
    for (let i=0; i<bytes.length; i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(binary);
}

const operations=viewerOperations({request,post,wait,documentPath,environmentScene,render});
export const teamLibrary=(action,data)=>post("automation",{action,data});
export const host = {
    previews:(cameras,stop)=>cameraPreviews(cameras,stop,preview),
    operation:ctx=>operations[ctx.n.kind](ctx),
    matchmove: (...args) => trackSet(...args,{request,preview,wait}),
    async saveMatchmove(layout,attempt,solves) {
        const scene = environmentScene(layout);
        const report = addCameras(scene,solves,layout.placements);
        const path = await documentPath("scene",scene,"matchmove_"+attempt.slice(0,12));
        return {path,report};
    },
    saveScene: (layout,attempt,concept) => documentPath("scene",environmentScene(layout,concept),"environment_"+attempt.slice(0,12)),
    enqueue: data => agent("tasks", {action:"enqueue", ...data}),
    cancel: ids => agent("tasks", {action:"cancel", ids}),
    async collect(id, stop) {
        while (!stop()) {
            const reply = await agent("tasks", {action:"status",id});
            if (reply.result) return reply.result;
            if (!reply.pending) throw Error("Unexpected review status. Update the Agent host.");
            await wait(1400);
        }
    },
    review: (files, brief, reference) => agent("review", {files,brief,reference}),
    async run(n, values, row, checkpoint, i) {
        const job = row.job || {};
        const name = "auto_" + row.attempt.slice(0,8) + "_" + (i+1);
        if (n.kind === "agent" || n.kind === "concept") {
            if (!values.brief?.trim()) throw Error("Enter a brief before starting the Agent");
            if (!job.turn_id) {
                const message = n.kind === "concept" ?
                    (n.data.panel ? "Generate one storyboard panel for this shot. Do not add a border, captions or other panels. " :
                    "Generate one environment concept image for this brief. ")+ "Deliver a saved image output and "+
                    "reply with only its absolute path. Do not build the 3D scene.\n"+values.brief : values.brief;
                const r = await agent("start", {message, canvas:"none", title:n.name,
                    attachments:values.reference ? [values.reference] : []});
                job.turn_id = r.turn_id;
                await checkpoint(job);
            }
            for (;;) {
                const r = await agent("status",job);
                if (r.status === "done") return {result:n.kind === "concept" ? await conceptImage(r,values.reference) : r.reply};
                if (r.status === "error") throw Error(r.error || "Agent task failed");
                if (r.status === "waiting") row.note = "Respond in Agent · " + (r.waiting?.prompt || "");
                await wait(750);
            }
        }
        if (n.kind === "edit") {
            const clips = values.files.map(file => ({file, in:0, length:values.seconds}));
            const r = await post("timeline",{new:true,name,edit:{clips,settings:{fps:values.fps}}});
            return {result:r.otio};
        }
        const data = materialize(n, values);
        if (n.kind === "workflow") return runPrompt(n,data,job,checkpoint);
        if (!job.path) {
            job.path = await documentPath(n.kind,data,name);
            await checkpoint(job);
        }
        if (n.kind === "scene") return {result:job.path};
        const out = {document:job.path};
        for (const id of n.outputs) {
            if (id === "document") continue;
            if (id.startsWith("write:") && !job[id]) {
                // Render a tap at the Write's input into a fresh export. Never
                // run the template's Write against a possibly existing target.
                const branch = copy(data);
                const write = branch.nodes.find(x => x.id === id.slice(6));
                branch.nodes.push({id:"AutoOutput", type:"output", inputs:[write.inputs[0]]});
                branch.output = "AutoOutput";
                job[id] = {path:await documentPath("comp",branch,name)};
                await checkpoint(job);
            }
            const task = job[id] ??= {path:job.path};
            out[id] = task.result ??= await render(n.kind,data,task,() => checkpoint(job), name+"_"+Object.keys(out).length);
            await checkpoint(job);
        }
        return out;
    },
};
