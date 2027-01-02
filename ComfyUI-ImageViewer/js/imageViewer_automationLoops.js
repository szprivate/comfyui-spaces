// A loop owns the work reached by its output rows. Trace the wires directly:
// the artist can see a loop while it is still incomplete and cannot run yet.
import { isLoop, isBatchStage, loopCount, maxLoopRows } from "./imageViewer_automationModel.js";

export function loopScopes({nodes,wires}) {
    const roots = nodes.filter(isLoop);
    if (!roots.length) return [];
    const next = new Map(nodes.map(n => [n.id,[]]));
    const barriers = new Set(nodes.filter(isBatchStage).map(n => n.id));
    for (const {from,to} of wires) {
        if (next.has(to) && !barriers.has(to)) next.get(from)?.push(to);
    }
    // Keep colors tied to loop order even when rewiring changes the draw order.
    const scopes = roots.map((root,index) => {
        const members = new Set([root.id]);
        // Set iterators visit newly added entries, once even at a branch join.
        for (const id of members) for (const child of next.get(id)) members.add(child);
        return {root,members,index};
    });

    // Inner loops hug the nodes. Leave another lane at a shared edge when
    // loops nest or two independent streams feed the same downstream node.
    const lanes = new Map();
    scopes.sort((a,b) => a.members.size-b.members.size);
    for (const scope of scopes) {
        let lane = 0;
        for (const id of scope.members) lane = Math.max(lane,lanes.get(id) || 0);
        scope.pad = 16 + 10*lane;
        for (const id of scope.members) lanes.set(id,lane+1);
    }
    return scopes.reverse();
}

// Two monotone chains around the padded corners. Both chains start on the
// left edge and end on the right, so the end brackets follow slanted runs.
function chain(points) {
    const edge = [];
    for (const p of points) {
        while (edge.length >= 2) {
            const a = edge.at(-2), b = edge.at(-1);
            if ((b[0]-a[0])*(p[1]-a[1]) > (b[1]-a[1])*(p[0]-a[0])) break;
            edge.pop();
        }
        edge.push(p);
    }
    return edge;
}

function cap(a,b) {
    const dx = b[0]-a[0], dy = b[1]-a[1];
    const t = Math.min(1,20/Math.hypot(dx,dy));
    return [a[0]+t*dx,a[1]+t*dy];
}

// Shared by the loop caption, bracket and card marks, including after a skin change.
const colors = ["#df8520","#368ded","#a35aee","#21b077","#ee6658"]
    .map(tone => `color-mix(in srgb,${tone} 55%,var(--sp-text))`);
function padded({x,y,w,h}, pad) {
    const top = pad+16;
    return {x:x-pad, y:y-top, w:w+2*pad, h:h+pad+top};
}

export function loopOverlay(svg,div,cards) {
    const layer = svg("svg");
    layer.setAttribute("class","au-loops");
    layer.setAttribute("aria-hidden","true");
    let scopes = [];
    const membership = new Map();

    function build(graph) {
        layer.replaceChildren();
        membership.clear();
        scopes = loopScopes(graph);
        if (!scopes.length) return;
        const nodes = new Map(graph.nodes.map(n => [n.id,n]));
        for (const scope of scopes) {
            const group = svg("g");
            group.dataset.loop = scope.root.id;
            group.style.color = colors[scope.index % colors.length];
            const area = svg("polygon"), left = svg("polyline"), right = svg("polyline"), label = svg("text");
            group.append(area,left,right,label);
            layer.append(group);
            Object.assign(scope,{group,area,left,right,label});
            for (const id of scope.members) {
                if (!membership.has(id)) {
                    const marks = div("loop-marks");
                    cards.get(id).append(marks);
                    membership.set(id,{node:nodes.get(id),marks,loops:[]});
                }
                const {marks,loops} = membership.get(id);
                const mark = div("loop-mark");
                mark.style.backgroundColor = group.style.color;
                marks.append(mark);
                loops.push(scope);
            }
        }
        captions();
    }
    function captions() {
        for (const {root,label} of scopes) {
            let count;
            try { count=Number(loopCount(root)); } catch { count=NaN; }
            const unit = root.kind === "each" ? "per item" : count === 1 ? "iteration" : "iterations";
            label.textContent = "↻  " + (Number.isInteger(count) && count >= (root.kind==="whileLoop"?0:1) && count <= maxLoopRows ?
                count+" "+unit : "Check count");
        }
        for (const [id,{loops}] of membership) {
            cards.get(id).firstChild.title = "Loop membership · "+loops.map(s => s.root.name).join(" / ");
        }
    }
    function box(n) {
        const card = cards.get(n.id);
        return {x:n.x,y:n.y,w:card.offsetWidth,h:card.offsetHeight};
    }
    function bounds(n) {
        const outer = membership.get(n.id)?.loops[0];
        return outer ? padded(box(n),outer.pad) : box(n);
    }
    function layout() {
        if (!scopes.length) return;
        const boxes = new Map();
        for (const [id,{node}] of membership) boxes.set(id,box(node));
        for (const {root,members,pad,area,left,right,label} of scopes) {
            const points = [];
            for (const id of members) {
                const {x,y,w,h} = padded(boxes.get(id),pad);
                points.push([x,y],[x+w,y],[x+w,y+h],[x,y+h]);
            }
            points.sort((a,b) => a[0]-b[0] || a[1]-b[1]);
            const top = chain(points).slice(0,-1);
            const bottom = chain(points.reverse()).slice(0,-1).reverse();
            left.setAttribute("points",[cap(top[0],top[1]),top[0],bottom[0],cap(bottom[0],bottom[1])].join(" "));
            right.setAttribute("points",[cap(top.at(-1),top.at(-2)),top.at(-1),bottom.at(-1),
                cap(bottom.at(-1),bottom.at(-2))].join(" "));
            area.setAttribute("points",top.concat(bottom.reverse()).join(" "));
            label.setAttribute("x",root.x);
            label.setAttribute("y",root.y-11);
        }
    }
    function highlight(id) {
        const active = scopes.find(s => s.root.id === id);
        for (const s of scopes) s.group.classList.toggle("muted",!!active && s !== active);
    }
    return {layer,build,captions,bounds,layout,highlight,members:id => scopes.find(s => s.root.id === id)?.members};
}
