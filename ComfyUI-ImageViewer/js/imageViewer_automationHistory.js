import {invalidate} from "./imageViewer_automationModel.js";

// Per-tab graph history. Keep jobs, media and review decisions in the live
// document only. Unchanged workflow snapshots share their serialized data.
function snapshot(g,previous) {
    const nodes=new Map();
    for (const n of g.nodes) {
        const value=JSON.stringify(n), old=previous?.nodes.get(n.id);
        nodes.set(n.id,old===value ? old : value);
    }
    return {name:g.name,nodes,wires:JSON.stringify(g.wires)};
}
function same(a,b) {
    if (a.name!==b.name || a.wires!==b.wires || a.nodes.size!==b.nodes.size) return false;
    for (const [id,json] of a.nodes) if (b.nodes.get(id)!==json) return false;
    return true;
}
function restore(g,state,rename) {
    // Keep an open ComfyUI editor attached when only layout or other nodes change.
    const old=new Map(g.nodes.map(n=>[n.id,n]));
    const nodes=Array.from(state.nodes,([id,json])=>{
        const prior=old.get(id), node=JSON.parse(json);
        if (prior && JSON.stringify({...prior,x:node.x,y:node.y,name:node.name})===json) {
            Object.assign(prior,{x:node.x,y:node.y,name:node.name});
            return prior;
        }
        return node;
    });
    const wires=JSON.parse(state.wires);
    if (rename) {
        // Collapse/expand changes checkpoint addresses, not processing.
        for (const id of Object.keys(g.runs)) {
            const match=rename.find(([from])=>id===from || id.startsWith(from+"~"));
            if (match) {
                g.runs[match[1]+id.slice(match[0].length)]=g.runs[id];
                delete g.runs[id];
            }
        }
    } else {
        const signature=({x,y,name,...n},edges)=>JSON.stringify([n,edges.filter(w=>w.to===n.id)]);
        for (const id of old.keys()) if (!state.nodes.has(id)) invalidate(g,id);
        for (const n of nodes) {
            const prior=old.get(n.id);
            if (prior && signature(prior,g.wires)!==signature(n,wires)) invalidate(g,n.id);
        }
    }
    Object.assign(g,{nodes,wires,name:state.name});
}

export function graphHistory(g) {
    const past=[],future=[];
    let current=snapshot(g);
    function record(rename) {
        const next=snapshot(g,current);
        if (same(current,next)) return;
        past.push({state:current,rename:rename?.map(([a,b])=>[b,a])});
        if (past.length>80) past.shift();
        future.length=0;
        current=next;
    }
    function step(redo=false) {
        const entry=(redo?future:past).pop();
        if (!entry) return false;
        restore(g,entry.state,entry.rename);
        (redo?past:future).push({state:current,rename:entry.rename?.map(([a,b])=>[b,a])});
        current=entry.state;
        return true;
    }
    return {record,step,can:redo=>!!(redo?future:past).length};
}
