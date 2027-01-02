import {copy,uid,order} from "./imageViewer_automationModel.js";
import {checkTree} from "./imageViewer_automationGroups.js";

// Graph snapshots only. Run rows, approvals and live workflow editors belong
// to the originals. The clipboard is shared by Automation tabs like Comp's.
let clipboard;
export function copyNodes(g,nodes) {
    const ids=new Set(nodes.map(n=>n.id));
    return copy({source:g.id,nodes,wires:g.wires.filter(w=>ids.has(w.to))});
}

export function pasteNodes(g,fragment,dx,dy,outer=false) {
    const {source,nodes,wires}=copy(fragment);
    const ids=new Map(nodes.map(n=>[n.id,uid()]));
    for (const n of nodes) {
        n.id=ids.get(n.id);
        n.x+=dx; n.y+=dy;
    }
    const added=wires.filter(w=>ids.has(w.from) ||
        (outer && source===g.id && g.nodes.some(n=>n.id===w.from)))
        .map(w=>({...w,from:ids.get(w.from) || w.from,to:ids.get(w.to)}));
    const next={nodes:g.nodes.concat(nodes),wires:g.wires.concat(added)};
    checkTree(next.nodes);
    order(next,false);
    Object.assign(g,next);
    return nodes;
}

export function clipboardControls({stage,world,paths,cards,view,graph,editable,selection,pointer,commit,remove,say}) {
    const fragment=()=>copyNodes(graph(),selection());
    function paste(f,dx,dy,outer) {
        try { commit(pasteNodes(graph(),f,dx,dy,outer)); }
        catch (e) { say(e.message); }
    }
    function run(action) {
        if (!editable()) return;
        if (action==="paste" || action==="inputs") {
            if (!clipboard) return say("Copy nodes in Automation first");
            const {data,cx,cy}=clipboard;
            const pt=pointer();
            const dx=pt ? (pt[0]-view.x)/view.s-cx : 36;
            const dy=pt ? (pt[1]-view.y)/view.s-cy : 36;
            // Keep repeated pastes at one pointer position individually reachable.
            let step=0;
            const occupied=new Set(graph().nodes.map(n=>Math.round(n.x)+","+Math.round(n.y)));
            while (step<36*occupied.size && data.nodes.some(n=>occupied.has(Math.round(n.x+dx+step)+","+Math.round(n.y+dy+step)))) step+=36;
            return paste(data,dx+step,dy+step,action==="inputs");
        }
        const data=fragment();
        if (!data.nodes.length) return say("Select nodes first");
        if (action==="duplicate") return paste(data,36,36);
        const {nodes}=data;
        const cx=(Math.min(...nodes.map(n=>n.x))+Math.max(...nodes.map(n=>n.x+cards.get(n.id).offsetWidth)))/2;
        const cy=(Math.min(...nodes.map(n=>n.y))+Math.max(...nodes.map(n=>n.y+cards.get(n.id).offsetHeight)))/2;
        clipboard={data,cx,cy};
        if (action==="cut") return remove();
        say("Copied "+nodes.length+(nodes.length===1?" node":" nodes"));
    }
    const actions={copy:"Copy",cut:"Cut",paste:"Paste",inputs:"Paste with inputs",duplicate:"Duplicate"};
    function menu() {
        return Object.entries(actions).map(([action,label])=>({label,run:()=>run(action),
            disabled:!editable() || (action==="paste" || action==="inputs" ? !clipboard : !selection().length)}));
    }
    function key(e) {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || !editable() ||
            e.target.closest("input,textarea,select,[contenteditable=true],.au-node-menu")) return;
        const k=e.key.toLowerCase();
        const action=e.shiftKey ? (k==="v" && "inputs") : {c:"copy",v:"paste",d:"duplicate",x:"cut"}[k];
        if (!action) return;
        e.preventDefault(); e.stopPropagation();
        if (!e.repeat) run(action);
    }

    // Preview the fragment in graph coordinates. Commit once on release so
    // a click, Escape or cancelled pointer never creates an undo entry.
    let cancel;
    function drag(e) {
        e.preventDefault(); // Keep native text and image dragging out of this gesture.
        const id=e.pointerId, data=fragment(), layer=world.ownerDocument.createElement("div");
        const ids=new Set(data.nodes.map(n=>n.id));
        layer.className="au-copy-preview";
        const lines=paths.cloneNode(false);
        graph().wires.forEach((w,i)=>{
            if (ids.has(w.from) && ids.has(w.to)) lines.append(paths.children[i].cloneNode(true));
        });
        layer.append(lines);
        for (const n of data.nodes) layer.append(cards.get(n.id).cloneNode(true));
        stage.setPointerCapture(id);
        const move=ev=>{
            if (ev.pointerId!==id) return;
            const dx=ev.clientX-e.clientX, dy=ev.clientY-e.clientY;
            if (!layer.isConnected && Math.hypot(dx,dy)<3) return;
            if (!layer.isConnected) world.append(layer);
            layer.style.transform="translate("+dx/view.s+"px,"+dy/view.s+"px)";
        };
        const escape=ev=>{
            if (ev.key!=="Escape") return;
            ev.preventDefault(); ev.stopPropagation(); finish();
        };
        function finish(ev) {
            if (ev && ev.pointerId!==id) return;
            const apply=ev?.type==="pointerup" && layer.isConnected && editable();
            stage.onpointermove=stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=null;
            stage.ownerDocument.removeEventListener("keydown",escape,true);
            cancel=null;
            layer.remove();
            if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
            if (apply) paste(data,(ev.clientX-e.clientX)/view.s,(ev.clientY-e.clientY)/view.s);
        }
        cancel=finish;
        stage.onpointermove=move;
        stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=finish;
        stage.ownerDocument.addEventListener("keydown",escape,true);
    }
    return {key,menu,run,drag,cancel:()=>cancel?.()};
}
