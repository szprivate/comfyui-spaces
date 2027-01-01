// Comp and Automation use the same graph-space transform: screen = position * s + (x, y).
// Pointer capture during node drags can retarget the subsequent double-click
// to the graph. Hit-test inside the viewer's shadow root before treating it as blank.
export function graphTarget(e) {
    const graph = e.currentTarget;
    if (e.target !== graph) return e.target;
    const hit = graph.getRootNode().elementFromPoint?.(e.clientX,e.clientY);
    return hit && graph.contains(hit) ? hit : graph;
}

export function frameNodes(graph, nodes, sizeOf) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const n of nodes) {
        const [w,h] = sizeOf(n);
        left = Math.min(left,n.x-30);
        top = Math.min(top,n.y-40);
        right = Math.max(right,n.x+w+30);
        bottom = Math.max(bottom,n.y+h+40);
    }
    const width = graph.clientWidth || 400, height = graph.clientHeight || 300;
    const s = Math.max(0.2,Math.min(1.5,width/(right-left),height/(bottom-top)));
    return {s, x:(width-(right-left)*s)/2-left*s, y:(height-(bottom-top)*s)/2-top*s};
}

export function zoomGraph(e, view) {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX-r.left, y = e.clientY-r.top;
    const s = Math.max(0.15,Math.min(3,view.s*Math.exp(-e.deltaY*0.0015)));
    const ratio = s/view.s;
    view.x = x-(x-view.x)*ratio;
    view.y = y-(y-view.y)*ratio;
    view.s = s;
}

// A plain click may clear selection. Panning, including middle-button panning,
// preserves it, even when the pointer leaves the graph before button-up.
export function panGraph(e, view, render, click) {
    const graph = e.currentTarget;
    e.preventDefault();
    e.stopPropagation();
    graph.setPointerCapture(e.pointerId);
    const {x,y} = view;
    let moved = false;
    graph.onpointermove = ev => {
        if (ev.pointerId !== e.pointerId) return;
        const dx = ev.clientX-e.clientX, dy = ev.clientY-e.clientY;
        if (!moved && Math.abs(dx)+Math.abs(dy) <= 3) return;
        moved = true;
        view.x = x+dx;
        view.y = y+dy;
        render();
    };
    graph.onpointerup = graph.onpointercancel = graph.onlostpointercapture = ev => {
        if (ev.pointerId !== e.pointerId) return;
        graph.onpointermove = graph.onpointerup = graph.onpointercancel = graph.onlostpointercapture = null;
        if (!moved && ev.type === "pointerup") click?.();
    };
}
