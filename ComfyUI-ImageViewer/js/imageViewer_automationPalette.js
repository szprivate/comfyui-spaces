// The library groups operations by what the artist wants to do. Each mode
// still has its own port contract, scheduling and execution ID in the graph.
import {builtins,make,order,ports,takesClips,setClipInputs} from "./imageViewer_automationModel.js";
import {registry,presets,presetData} from "./imageViewer_automationRegistry.js";

export const palette = {
    Sources:["files","variants"],
    "Process & review":[["Quality review","qa","sequence"],["Approval","approval","gate"],
        ["Agent task","agent","structured"],"concept",["Plan environment","draftScene","reconstruct"]],
    Logic:["if","merge","switchValue","for","each","whileLoop"],
    Pipeline:[["Checkpoint","checkpoint","cache"],"retry","notify"],
    Values:["int","float","string","boolean","combo",["String tools","join","replace","case","stringLength"]],
    "Math & comparison":["math","round","compare",["Boolean Logic","logic","not"]],
    Data:[["List tools","listItem","filterList","sortList"],"collect","spread",
        ["Build data","parseJSON","table","dictionary"],["Read data","getField","asType","readBrief","readReport"],
        "formatData","makeBrief"],
    "Media tools":["metadata",["Extract frames","extract","sample"],"proxy","sheet","plateSet","saveCopy"],
    Matchmove:["trackFeatures",["Solve motion","solveCamera","solveObject"],"evaluateSolve",
        ["Camera placements","placeCamera","combinePlacements"],"alignCameras"],
    "3D":[["Scene","newScene","loadScene"],["Add to scene","addObject","insertObject","addCamera","addLight"],
        "transform",["Object motion","setTransform","setMotion"],"renderScene"],
    Comp:[["Comp document","loadComp","applyComp"],"renderComp","makeGrade",["Grade","colorMatch","applyGrade"],
        ["Composite","composite","applyLayer"],"difference"],
    Paint:["mask","inpaint","outpaint"],
    Edit:[["Clip","createClip","trim","clipFile"],["Timeline","timeline","append","arrange"],
        "edit","renderTimeline","exportTimeline"],
};

export const modesByKind=new Map();
for (const entry of Object.values(palette).flat()) {
    if (!Array.isArray(entry)) continue;
    const [label,...kinds]=entry;
    const options=Object.fromEntries(kinds.map(kind=>[kind,builtins[kind][0]]));
    for (const kind of kinds) modesByKind.set(kind,{label,options});
}

export function paletteEntry(entry,group) {
    const [label,...kinds]=Array.isArray(entry)?entry:[builtins[entry][0],entry];
    const variants=kinds.map(kind=>{
        const get=()=>make(kind);
        return {name:builtins[kind][0],group,get,preview:get};
    });
    if (kinds.includes("structured")) {
        for (const [key,[name]] of Object.entries(presets)) {
            const get=()=>make("structured",presetData(key),name);
            variants.push({name,group,get,preview:get});
        }
    }
    return {...variants[0],name:label,variants};
}

export function searchEntries(entries,query) {
    if (!query) return entries.flatMap(e=>e.defaults || [e]);
    const words=query.toLowerCase().split(/\s+/);
    const matches=({name,group})=>words.every(w=>(name+" "+group).toLowerCase().includes(w));
    return entries.flatMap(entry=>{
        const modes=entry.variants?.filter(matches);
        // Keep category searches compact, but allow direct insertion by mode.
        if (modes?.length && !words.every(w=>entry.group.toLowerCase().includes(w))) return modes;
        return matches(entry)?entry.defaults || [entry]:[];
    });
}

// Try a mode change without mutating the live graph. Never silently detach
// a wire or let a stale field carry over to a different socket type.
export function changeMode(g,n,kind,confirm) {
    const family=modesByKind.get(n.kind);
    if (!family || !Object.hasOwn(family.options,kind)) throw Error("Unknown node mode");
    const data=registry[kind]?.typed && n.data.type ? {type:n.data.type} : {};
    const next=make(kind,data);
    if (takesClips(n) && takesClips(next)) setClipInputs(next,n.exposed.length-1);
    Object.assign(next,{id:n.id,x:n.x,y:n.y});
    if (n.name!==builtins[n.kind][0] && !(n.kind==="structured" && n.name===n.data.role)) next.name=n.name;
    if (n.provider) {
        if (kind==="structured" && n.provider==="codex-cli") throw Error("Choose a supported provider before switching to a typed task");
        next.provider=n.provider;
    }
    const before=ports(n), after=ports(next);
    // Map equivalent primary sockets whose executor IDs differ.
    const primary={approval:"file",gate:"item",logic:"a",not:"value",join:"a",
        replace:"string",case:"string",stringLength:"string"};
    const inputId=id=>primary[n.kind]===id ? primary[kind] : id;
    const kept=new Set();
    for (const old of before.inputs) {
        const id=inputId(old.id);
        if (!after.inputs.some(p=>p.id===id && p.type===old.type)) continue;
        kept.add(old.id);
        if (Object.hasOwn(n.values,old.id)) next.values[id]=n.values[old.id];
        if (n.locked.includes(old.id)) next.locked.push(id);
    }
    const nodes=g.nodes.map(node=>node===n?next:node);
    const wires=g.wires.map(w=>w.to===n.id ? {...w,in:inputId(w.in)} : w);
    try { order({...g,nodes,wires},false); }
    catch { throw Error("Disconnect incompatible wires before changing mode"); }
    const lost=[...Object.keys(n.values),...n.locked].some(key=>!kept.has(key)) ||
        n.kind==="structured" || n.data.operator || n.repair;
    if (lost && !confirm("Changing mode will reset settings that don’t apply to the new mode. Continue?")) return;
    Object.assign(g,{nodes,wires});
    return next;
}
