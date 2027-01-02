import {segCross} from "./imageViewer_compModel.js";
import {compatibleTypes,ports,takesClips} from "./imageViewer_automationModel.js";
import {editWires} from "./imageViewer_automationConnect.js";

// Sample the actual SVG, including the return paths between rows. As in
// Comp, calculate intersections in graph coordinates, independently of zoom.
function sample(path) {
    const length=path.getTotalLength(), steps=Math.max(24,Math.min(256,Math.ceil(length/12)));
    return Array.from({length:steps+1},(_,i)=>{
        const p=path.getPointAtLength(i*length/steps);
        return [p.x,p.y];
    });
}

function distance([x,y],[a,b],[c,d]) {
    const dx=c-a,dy=d-b;
    const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy || 1)));
    return Math.hypot(x-a-dx*t,y-b-dy*t);
}

export function spliceCandidate(g,node,wire) {
    const spec=ports(node);
    const input=spec.inputs.find(p=>!p.parameterOnly && !node.locked.includes(p.id) && p.id!=="mask");
    if (!input || g.wires.some(w=>w.from===node.id || (w.to===node.id && w.in===input.id))) return;
    const from=g.nodes.find(n=>n.id===wire.from), to=g.nodes.find(n=>n.id===wire.to);
    const a=ports(from).outputs.find(p=>p.id===wire.out), b=ports(to).inputs.find(p=>p.id===wire.in);
    const output=spec.outputs.find(p=>compatibleTypes(p.type,b.type));
    if (output && compatibleTypes(a.type,input.type)) return [
        {...wire,to:node.id,in:input.id},{...wire,from:node.id,out:output.id},
    ];
}

export function swapInputs(g,nodes) {
    const remove=[],add=[];
    for (const node of nodes) {
        const [a,b]=ports(node).inputs.filter(p=>(!takesClips(node) || p.type==="clip") &&
            !p.parameterOnly && !node.locked.includes(p.id) && p.id!=="mask");
        if (!b) continue;
        for (const w of g.wires) {
            if (w.to!==node.id || (w.in!==a.id && w.in!==b.id)) continue;
            remove.push(w);
            add.push({...w,in:w.in===a.id ? b.id : a.id});
        }
    }
    if (!remove.length) throw Error("Select a node with two inputs and a connection");
    editWires(g,remove,add);
}

export function wireGestures({stage,world,paths,svg,view,graph,editable,commit}) {
    let release, cancelCut;
    function hold(e) {
        if (e.isComposing || e.target.closest(".au-node-menu,input,textarea,select,[contenteditable=true]")) return;
        if (e.key.toLowerCase()!=="y" || e.ctrlKey || e.metaKey || e.altKey || !editable()) return;
        e.preventDefault(); e.stopPropagation();
        if (release) return;
        const win=stage.ownerDocument.defaultView;
        const up=ev=>{ if (ev.key.toLowerCase()==="y") release?.(); };
        stage.classList.add("cutting");
        release=()=>{
            stage.classList.remove("cutting");
            win.removeEventListener("keyup",up,true);
            win.removeEventListener("blur",release);
            release=null;
        };
        win.addEventListener("keyup",up,true);
        win.addEventListener("blur",release);
    }
    function cut(e) {
        if (!release || e.button!==0 || e.altKey || !editable() || e.target.closest(".au-node-menu")) return;
        e.preventDefault(); e.stopPropagation();
        const g=graph(), id=e.pointerId, rect=world.getBoundingClientRect();
        const pt=ev=>[(ev.clientX-rect.left)/view.s,(ev.clientY-rect.top)/view.s];
        const pts=[pt(e)], crossed=new Set();
        const edges=g.wires.map((wire,i)=>({wire,path:paths.children[i],points:sample(paths.children[i])}));
        const line=svg("polyline");
        line.classList.add("au-cutline"); paths.append(line);
        stage.setPointerCapture(id);
        const stroke=ev=>{
            if (ev.pointerId!==id) return;
            const prev=pts.at(-1), next=pt(ev);
            pts.push(next);
            line.setAttribute("points",pts.join(" "));
            for (const {wire,path,points} of edges) {
                if (!crossed.has(wire) && points.some((p,i)=>i && segCross(prev,next,points[i-1],p))) {
                    crossed.add(wire); path.classList.add("cut");
                }
            }
        };
        const escape=ev=>{ if (ev.key==="Escape") finish(); };
        function finish(ev) {
            if (ev && ev.pointerId!==id) return;
            const apply=ev?.type==="pointerup" && editable();
            if (apply) stroke(ev);
            stage.onpointermove=stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=null;
            stage.ownerDocument.removeEventListener("keydown",escape,true);
            cancelCut=null;
            for (const {path} of edges) path.classList.remove("cut");
            line.remove();
            if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
            if (apply && crossed.size) commit([...crossed],[]);
        }
        cancelCut=()=>finish();
        stage.ownerDocument.addEventListener("keydown",escape,true);
        stage.onpointermove=stroke;
        stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=finish;
    }
    // A free node dragged across a compatible wire inserts on release.
    function insertion(node) {
        const g=graph(), candidates=[];
        g.wires.forEach((wire,i)=>{
            const add=spliceCandidate(g,node,wire);
            if (add) candidates.push({wire,i,add,points:sample(paths.children[i])});
        });
        return point=>{
            let best=null, reach=Math.max(8,12/view.s);
            for (const c of candidates) {
                for (let i=1;i<c.points.length;i++) {
                    const d=distance(point,c.points[i-1],c.points[i]);
                    if (d<reach) { best=c; reach=d; }
                }
            }
            if (best) paths.children[best.i].classList.add("hot");
            return best;
        };
    }
    stage.addEventListener("keydown",hold,true);
    stage.addEventListener("pointerdown",cut,true);
    return {insertion,cancel(){ release?.(); cancelCut?.(); }};
}
