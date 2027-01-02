import {placeholderPort,bindPlaceholders,isDraft,blankCanvas} from "./imageViewer_automationWorkflow.js";
import {registry,specFor,contract,itemTypes,presetData,clipPort} from "./imageViewer_automationRegistry.js";
import {groupPorts,compile} from "./imageViewer_automationGroups.js";
import { scalarTypes, valueSpecs, workflowTypes } from "./imageViewer_automationValues.js";
// A stage owns a snapshot. Ports are derived from that snapshot, never arbitrary
// property paths supplied by an automation file. Edges address stable port keys.
export const copy = value => JSON.parse(JSON.stringify(value));
export const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
export const blank = () => ({ automation: 1, id: uid(), name: "Untitled automation", nodes: [], wires: [], runs: {} });
const input = (id, name, type, value = "", show = true) => ({ id, name, type, value, show });
const out = (id, name, type = "media") => ({ id, name, type });
const result = out("result", "Result");
const source = input("file", "Media", "media");
const brief = input("brief", "Brief", "text");
const reference = input("reference", "Reference", "media");
const report = out("report", "Report", "text");
export const branchTests = {
    equals:"Equals", differs:"Does not equal", contains:"Contains", starts:"Starts with", ends:"Ends with",
    greater:"Greater than", less:"Less than", empty:"Is empty",
};
export const typedLogic = new Set(["each","if","merge"]);
export const isLoop = n => n.kind === "whileLoop" || n.kind === "for" || n.kind === "each";
export const maxLoopRows = 10000;
export function loopCount(n) {
    if (n.kind !== "whileLoop") return n.data.count ?? (n.kind === "for" ? 3 : 1);
    const {start=0,limit=10,step=1,max=100}=n.values;
    if (!(step>0) || !Number.isInteger(+max) || max<1 || max>maxLoopRows) throw Error("While needs a positive step and a whole iteration limit");
    const count=Math.max(0,Math.ceil((limit-start)/step));
    if (count>max) throw Error("While exceeds its iteration limit");
    return count;
}
export const isBatchStage = n => specFor(n)?.batch || (n.kind==="structured" && n.data.batch) || n.kind === "sequence" || n.kind === "edit" || n.kind === "matchmove";
export const batchLines = s => String(s ?? "").split(/\r?\n/).map(x => x.trim()).filter(Boolean);
export const isMediaSource = n => n.kind === "files" || n.kind === "image";
export function mediaSource(paths, name) {
    const n = make("files",{},name);
    n.values.files = paths.join("\n");
    return n;
}
export const builtins = {
    ...valueSpecs(input,out),
    ...Object.fromEntries(Object.values(registry).map(s=>[s.id,[s.name,s.inputs,s.outputs]])),
    group:["Subgraph",[],[]],
    for: ["For", [], [out("result","Value","int"),out("index","Iteration","int")]],
    each: ["For Each", [input("item","Item","media")], [out("result","Item"),out("index","Item number","int"),out("repeat","Iteration","int")]],
    if: ["If / Else", [input("item","Item","media"),input("test","Test instead of item","text")],
        [out("then","Then"),out("else","Else")]],
    merge: ["Merge", [input("then","Then","media"),input("else","Else","media")], [result]],

    files: ["Media", [input("files", "Paths · one per line", "text")], [out("result", "Media")]],
    // Older graphs can have a Reference with an incoming media wire.
    image: ["Reference", [source], [result]],
    // Legacy text sockets keep their original IDs for saved graphs and subgraphs.
    text: ["String", [input("text", "Text", "text")], [out("result", "Text", "text")]],
    variants: ["Variations", [input("lines", "Values · one per line", "text")], [out("result", "Value", "text")]],
    concept: ["Generate concept", [brief, reference], [out("result","Image")]],
    matchmove: ["Matchmove plates", [input("file","Plates","media"),
        input("brief","Brief","text","Build one environment from these plates. Match the cameras using shared landmarks and ground level.")],
        [out("result","3D scene","scene")]],
    buildScene: ["Build 3D scene", [input("file","Concept image","media"),brief], [out("result","3D scene","scene")]],
    agent: ["Agent task", [brief, reference], [out("result", "Reply", "text")]],
    qa: ["Shot QA", [source, brief, reference], [out("result", "Reviewed"), report]],
    sequence: ["Sequence QA", [source, brief, reference], [out("result", "Reviewed"), report]],
    approval: ["Artist approval", [source, input("note", "Review notes", "text")], [out("result", "Approved")]],
    edit: ["Assemble cut", [source, input("seconds", "Seconds per clip", "number", 3), input("fps", "FPS", "number", 24)], [out("result", "Edit", "cut")]],
};
const secret = /password|(?:api|auth)[_-]?(?:key|token)|secret|access_token/i;
const scalar = v => ["string", "boolean", "number"].includes(typeof v);
function appInput([id, name, config]) {
    const parts = String(id).split(":");
    if (parts.length === 3) {
        id = decodeURIComponent(parts[1]);
        name = decodeURIComponent(parts[2]);
    }
    return { id: String(id), name, label: config?.label || config?.title };
}

export function describe(kind, data = {}) {
    if (kind==="group") return groupPorts(data);
    if (kind==="structured") return {name:registry.structured.name,...contract(data)};
    if (Object.hasOwn(builtins, kind)) {
        const [name, inputs, outputs] = builtins[kind];
        const spec = {name, inputs:copy(inputs), outputs:copy(outputs)};
        if (["files","variants","whileLoop"].includes(kind))
            for (const p of spec.inputs) p.parameterOnly=true;
        if ((typedLogic.has(kind) || registry[kind]?.typed) && Object.hasOwn(itemTypes,data.type)) {
            for (const p of [...spec.inputs,...spec.outputs]) {
                if (p.type === "media") p.type = data.type;
                else if (p.type === "list:media") p.type="list:"+data.type;
            }
        }
        return spec;
    }
    const inputs = [], outputs = [];
    function fields(obj, prefix, label, keys, media = [], visible = [], tracks = {}) {
        for (const k of keys) {
            const v = obj[k];
            if (!scalar(v) || secret.test(k) || tracks?.[k]?.length) continue;
            const type = media.includes(k) ? "media" : typeof v === "string" ? "text" : typeof v;
            inputs.push({ ...input(JSON.stringify([...prefix, k]), label + " · " + k, type, v,
                visible.includes(k) || type === "media"), path: [...prefix, k] });
        }
    }
    if (kind === "workflow") {
        const linear = data.ui?.extra?.linearData;
        const chosen = (linear?.inputs || []).map(appInput);
        const shown = (linear?.outputs || []).map(String);
        for (const [id, node] of Object.entries(data.graph)) {
            const name = node._meta?.title || node.class_type;
            if (!node.class_type || !node.inputs) throw Error("Invalid ComfyUI node " + id);
            const marker=placeholderPort(node,id);
            if (marker) {
                inputs.push(marker);
                continue;
            }
            for (const [k,v] of Object.entries(node.inputs)) {
                if (!scalar(v)) continue;
                if (secret.test(k) && v) throw Error("Remove embedded credentials before importing " + name);
                if (secret.test(k)) continue;
                const pick = chosen.find(p => p.name === k && (p.id === id ||
                    (!Object.hasOwn(data.graph,p.id) && id.endsWith(":" + p.id) &&
                    Object.keys(data.graph).filter(key => key.endsWith(":" + p.id)).length === 1)));
                const media = /^(image|video|audio|mask|file|path)$/i.test(k) && /load/i.test(node.class_type);
                const declared = data.types?.[JSON.stringify([id,k])];
                const type = media ? "media" : Object.hasOwn(scalarTypes,declared) ? declared :
                    typeof v === "string" ? "text" : typeof v;
                const show = chosen.length ? !!pick : media || /^(text|prompt|seed|denoise|strength)$/.test(k);
                inputs.push({ ...input(JSON.stringify([id, k]), pick?.label || name + " · " + k, type, v, show),
                    path: ["graph", id, "inputs", k] });
            }
            if (shown.length ? shown.includes(id) : /SaveImage|PreviewImage|SaveVideo|VideoCombine|ImageViewerSend|SaveAudio/i.test(node.class_type))
                outputs.push(out(id, name + " #" + id));
        }
    } else if (kind === "comp") {
        data.nodes.forEach((n, i) => {
            fields(n, ["nodes", i], n.name || n.id, Object.keys(n).filter(k =>
                !["type","id","x","y","name","disable","label","filename","path","format"].includes(k) && n.type !== "write"),
                ["file"], ["gain","gamma","multiply","mix","exposure"], n.tracks);
            if (n.type === "scenefile3d") {
                const file = inputs.find(p => p.path[1] === i && p.path[2] === "file");
                if (file) file.type = "scene";
            }
            if (n.type === "write" && n.inputs?.[0]) outputs.push(out("write:"+n.id, n.name || n.id));
        });
        if (data.output) outputs.unshift(result);
        outputs.push(out("document", "Comp", "comp"));
    } else if (kind === "motion") {
        for (const [key, a] of Object.entries(data.assets || {}))
            if (a.type !== "font") fields(a, ["assets", key], key, ["src"], ["src"]);
        data.layers.forEach((n,i) => fields(n, ["layers", i], n.name || n.id,
            ["text","color","fill","fontSize","opacity","rotation","hidden"], [], ["text"], n.tracks));
        fields(data.comp, ["comp"], "Scene", ["background","duration","fps"]);
        outputs.push(out("result", "Movie"), out("document", "Motion", "motion"));
    } else if (kind === "scene") {
        fields(data, [], "Scene", ["activeCamera","length","fps"], [], ["activeCamera"]);
        data.items.forEach((n,i) => {
            const name = n.name || n.id;
            fields(n, ["items",i], name, ["fov","intensity","color","visible","power","temperature","roughness","metalness"],
                [], ["fov","intensity"], n.tracks);
            for (const key of ["material","light"]) if (n[key] && typeof n[key] === "object")
                fields(n[key], ["items",i,key], name, Object.keys(n[key]));
            for (const key of ["position","rotation","scale","color"]) if (Array.isArray(n[key]) && !n.tracks?.[key]?.length)
                fields(n[key], ["items",i,key], name + " · " + key, Object.keys(n[key]));
        });
        outputs.push(out("result", "Scene", "scene"));
    } else throw Error("Unknown automation node " + kind);
    return { name: kind, inputs, outputs };
}

export function make(kind, data = {}, name) {
    if (kind==="structured" && !data.inputs) data=presetData();
    if (kind==="workflow" && !data.graph) data={graph:{},ui:blankCanvas()};
    if (kind==="workflow" && !name) name="ComfyUI Workflow";
    if (kind === "workflow" && !data.types)
        data = {...data,types:workflowTypes(data.graph,data.ui,globalThis.LiteGraph?.registered_node_types)};
    const spec = describe(kind, data);
    return { id: uid(), kind, ...(["buildScene","matchmove"].includes(kind) || registry[kind]?.execution==="agent" ? {provider:"codex"} : {}), name: name || spec.name, data: copy(data), values: {}, locked: [], modes: {},
        exposed: spec.inputs.filter(p => p.show).map(p => p.id), outputs: spec.outputs.filter(p=>p.show!==false).map(p => p.id),
        x: 40, y: 40 };
}

export const takesClips=n=>n.kind==="timeline" || n.kind==="append";

// Keep socket IDs stable across disconnects and undo. Only trailing empty
// sockets can disappear. The first clip retains the original "clip" ID.
export function setClipInputs(n,count) {
    n.exposed=Array.from({length:count},(_,i)=>clipPort(i+1).id);
    if (n.kind==="timeline") n.exposed.push("fps");
    else n.exposed.unshift("timeline");
}
export function syncClipInputs(doc) {
    for (const n of doc.nodes.filter(takesClips)) {
        const used=new Set(doc.wires.filter(w=>w.to===n.id).map(w=>w.in));
        let last=0;
        for (let i=1;i<n.exposed.length;i++) {
            const id=clipPort(i).id;
            if (used.has(id) || n.locked.includes(id) || n.values[id]) last=i;
        }
        const count=Math.max(2,last+1);
        if (count!==n.exposed.length-1) setClipInputs(n,count);
    }
}

export function ports(node) {
    const spec = describe(node.kind, node.data);
    if (takesClips(node) && node.exposed.length>3) {
        const extra=Array.from({length:node.exposed.length-3},(_,i)=>clipPort(i+3));
        spec.inputs.splice(spec.inputs.findIndex(p=>p.id==="clip2")+1,0,...extra);
    }
    if (node.kind === "workflow") {
        for (const id of node.outputs) if (!spec.outputs.some(p => p.id === id) && Object.hasOwn(node.data.graph, id))
            spec.outputs.push(out(id, node.data.graph[id].class_type + " #" + id));
    }
    return { inputs: spec.inputs.filter(p => node.exposed.includes(p.id)), outputs: spec.outputs.filter(p => node.outputs.includes(p.id)) };
}

export function cast(type, v) {
    if (["number","float","int"].includes(type)) {
        if (String(v).trim() === "" || !Number.isFinite(Number(v))) throw Error("Expected a number");
        if (type === "int" && !Number.isSafeInteger(Number(v))) throw Error("Expected a safe integer");
        return Number(v);
    }
    if (type === "boolean") {
        if (!["true","false"].includes(String(v))) throw Error("Expected true or false");
        return String(v) === "true";
    }
    if (type.startsWith("list:") || ["clip","camera","tracks","pointCloud","object","transform","grade","brief","report","json","layout","placements"].includes(type)) {
        const value = typeof v==="string" ? JSON.parse(v) : v;
        if (type.startsWith("list:")) {
            if (!Array.isArray(value) || value.length>maxLoopRows) throw Error("Expected a list of up to 10,000 values");
            return value.map(x=>cast(type.slice(5),x));
        }
        if (type==="placements" || type==="pointCloud") {
            if (!Array.isArray(value)) throw Error("Expected an array of "+type);
        } else if (type!=="json" && (!value || typeof value!=="object" || Array.isArray(value))) throw Error("Expected "+type+" data");
        return value;
    }
    return String(v ?? "");
}

export function materialize(node, values) {
    const data = copy(node.data);
    for (const p of ports(node).inputs) {
        if (!p.path || !Object.hasOwn(values, p.id)) continue;
        let obj = data;
        for (const k of p.path.slice(0, -1)) obj = obj[k];
        obj[p.path.at(-1)] = cast(p.type, values[p.id]);
    }
    if (node.kind==="workflow") bindPlaceholders(data.graph);
    return data;
}

export function compatibleTypes(from,to) {
    const numeric = ["number","float","int"];
    const scalar = type => type === "number" || Object.hasOwn(scalarTypes,type);
    return from===to || (from==="mask" && to==="media") ||
        (scalar(from) && ["text","combo"].includes(to)) ||
        (from==="text" && scalar(to)) ||
        (numeric.includes(from) && numeric.includes(to) && to!=="int");
}

export function order(doc, complete = true) {
    const index = new Map(doc.nodes.map(n => [n.id, n]));
    if (index.size !== doc.nodes.length || !index.size) throw Error("Add nodes with unique IDs");
    const seen = new Set(), visiting = new Set(), plan = [];
    function visit(n) {
        if (seen.has(n.id)) return;
        if (visiting.has(n.id)) throw Error("Circular connection at " + n.name);
        visiting.add(n.id);
        const { inputs, outputs } = ports(n);
        const incoming = doc.wires.filter(w => w.to === n.id);
        if (incoming.length && (n.kind === "files" || n.kind === "variants" || n.kind==="whileLoop"))
            throw Error(n.name+" requires a fixed list");
        const used = new Set();
        for (const w of incoming) {
            const prev = index.get(w.from);
            const a = prev && ports(prev).outputs.find(p => p.id === w.out);
            const b = inputs.find(p => p.id === w.in);
            if (!a || !b || b.parameterOnly || used.has(w.in) || n.locked.includes(w.in)) throw Error(n.name + " has an invalid or locked connection");
            if (!compatibleTypes(a.type,b.type)) throw Error("Cannot connect " + a.type + " to " + b.type +
                (b.type === "int" ? ". Use Round to Int for fractional values." : ""));
            used.add(w.in);
            visit(prev);
        }
        if (complete) {
            if (n.outputs.length !== outputs.length || n.exposed.length !== inputs.length)
                throw Error("Some controls on " + n.name + " no longer exist. Update the source.");
            if (takesClips(n) && !inputs.some(p=>p.type==="clip" && (used.has(p.id) || n.values[p.id])))
                throw Error(n.name+" needs at least one clip");
            if (n.kind === "merge" && (!used.has("then") || !used.has("else")))
                throw Error("Connect both branches to " + n.name);
            if (n.kind === "if" && !Object.hasOwn(branchTests,n.data.operator ?? "equals"))
                throw Error("Choose a comparison for " + n.name);
            if (isDraft(n)) throw Error("Double-click "+n.name+" to build it, then choose Apply workflow");
            if (n.kind==="workflow" && describe(n.kind,n.data).inputs.some(p=>p.placeholder && !n.exposed.includes(p.id)))
                throw Error("Expose all Automation placeholders on "+n.name);
            if (!outputs.length) throw Error(n.name + " needs an output");
            if (n.kind === "workflow" && Object.values(n.data.graph).some(a => /^AgentY(Hook|Review|Loop|Join|Condition)/.test(a.class_type)))
                throw Error("Run hooks in ComfyUI or import the baked processing graph. Hook execution would be skipped here.");
            for (const p of inputs) {
                if (used.has(p.id)) continue;
                const raw = n.values[p.id] ?? p.value;
                if (p.required && raw==="") throw Error(n.name+" needs "+p.name);
                if (p.choices && !p.choices.includes(raw)) throw Error("Choose "+p.name);
                if (p.required===false && raw==="") continue;
                const v = n.kind === "each" ? raw : cast(p.type,raw);
                if ((["brief","file","files","lines","item"].includes(p.id) || (p.type === "media" && n.kind === "workflow")) && !String(v).trim()) throw Error(n.name + " needs " + p.name);
                if (n.kind === "edit" && v <= 0) throw Error("Cut length and FPS must be positive");
            }
        }
        visiting.delete(n.id);
        seen.add(n.id);
        plan.push(n);
    }
    if (doc.wires.some(w => !index.has(w.to))) throw Error("Dangling connection");
    doc.nodes.forEach(visit);
    return plan;
}

export function connect(doc, wire) {
    const wires = doc.wires.filter(w => w.to !== wire.to || w.in !== wire.in).concat(wire);
    order({ ...doc, wires }, false);
    doc.wires = wires;
    syncClipInputs(doc);
    invalidate(doc, wire.to);
}

export function invalidate(doc, id, row) {
    if (typeof id==="string" && id.includes("~") && doc.nodes.some(n=>n.kind==="group")) {
        return invalidate(compile(doc),id,row);
    }
    // Crossing a collection barrier changes every downstream judgement.
    // A one-row upstream can likewise broadcast to any number of shots.
    const all = new Set();
    if (row === undefined || Object.keys(doc.runs[id] || {}).length <= 1) all.add(id);
    const todo = [id], seen = new Set();
    while (todo.length) {
        const key = todo.shift();
        if (seen.has(key)) continue;
        seen.add(key);
        const n = doc.nodes.find(n => n.id === key);
        // An upstream row can map to multiple iterations. Invalidate those
        // iterations only, retaining checkpoints for unrelated shots.
        if (key !== id && n?.kind === "each" && !all.has(key) && Number(n.data.count) > 1) {
            const count = Number(n.data.count);
            if (Number.isSafeInteger(count) && count <= maxLoopRows) {
                for (let i=0; i<count; i++) invalidate(doc,key,row*count+i);
                continue;
            }
            all.add(key);
        }
        if (n && (isBatchStage(n) || n.kind==="spread" || n.kind==="group")) all.add(key);
        if (n?.kind==="group") for (const id of Object.keys(doc.runs)) if (id.startsWith(key+"~")) delete doc.runs[id];
        if (all.has(key)) delete doc.runs[key];
        else if (doc.runs[key]) delete doc.runs[key][row];
        for (const w of doc.wires.filter(w => w.from === key)) {
            if (all.has(key) && !all.has(w.to)) { all.add(w.to); seen.delete(w.to); }
            todo.push(w.to);
        }
    }
}


// Turn a single native subgraph instance into an executable image workflow
// off canvas. Only create adapters for free IMAGE ports. Other data types
// remain internal to ComfyUI and can be adapted by the workflow author.
export function wrapBlueprint(raw) {
    const ui = copy(raw);
    if (ui.nodes?.length !== 1 || !Array.isArray(ui.links) || ui.links.length) return ui;
    const sub = ui.nodes[0];
    const def = ui.definitions?.subgraphs?.find(d => d.id === sub.type);
    if (!def) return ui;
    let id = Math.max(Number(sub.id) || 0,ui.last_node_id || 0);
    let link = ui.last_link_id || 0;
    const node = (type, title, x, y) => ({
        id:++id, type, title, pos:[x,y],size:[245,140],flags:{},order:ui.nodes.length,
        mode:0,properties:{},inputs:[],outputs:[],
    });
    sub.inputs ??= copy(def.inputs || []);
    sub.outputs ??= copy(def.outputs || []);
    sub.inputs.forEach((slot,i) => {
        if (slot.type !== "IMAGE" || slot.link != null) return;
        const loader = node("LoadImage",slot.label || slot.name,-280,180*i);
        loader.outputs.push({name:"IMAGE",type:"IMAGE",links:[++link]});
        loader.widgets_values = [""];
        slot.link = link;
        ui.nodes.push(loader);
        ui.links.push([link,loader.id,0,sub.id,i,"IMAGE"]);
    });
    sub.outputs.forEach((slot,i) => {
        if (slot.type !== "IMAGE" || slot.links?.length) return;
        const save = node("SaveImage",slot.label || slot.name,360,180*i);
        save.inputs.push({name:"images",type:"IMAGE",link:++link});
        save.widgets_values = ["automation/blueprint"];
        slot.links = [link];
        ui.nodes.push(save);
        ui.links.push([link,sub.id,i,save.id,0,"IMAGE"]);
    });
    ui.last_node_id = id;
    ui.last_link_id = link;
    return ui;
}
