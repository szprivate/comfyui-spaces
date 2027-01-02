import {syncClipInputs,compatibleTypes,ports,typedLogic,order,invalidate} from "./imageViewer_automationModel.js";
import {itemTypes,specFor} from "./imageViewer_automationRegistry.js";

export function wireBetween(a,b) {
    if (a.output===b.output) throw Error("Connect an output to an input");
    const [from,to]=a.output?[a,b]:[b,a];
    return {from:from.node.id,out:from.port.id,to:to.node.id,in:to.port.id};
}
function matches(a,b) {
    return a.output!==b.output && a.node!==b.node && (a.output ?
        compatibleTypes(a.port.type,b.port.type) : compatibleTypes(b.port.type,a.port.type));
}

// Preview only pure factories. File pickers, the live canvas and remote
// library requests must never run as a side effect of a drag.
export function connectionChoices(entries,source) {
    const choices=[];
    for (const {group,name,get,preview,variants} of entries) {
        if (variants?.length>1) {
            // Show every port of the first compatible mode. Keep the others
            // searchable even when the family's default can't take this wire.
            const modes=variants.map(v=>connectionChoices([v],source)).filter(rows=>rows.length);
            if (modes.length) choices.push({group,name,defaults:modes[0],variants:modes.flat()});
            continue;
        }
        if (!preview) continue;
        let node,options;
        try {
            node=preview();
            const configurable=typedLogic.has(node.kind) || specFor(node)?.typed;
            if (configurable) {
                const type=source.port.type.replace(/^list:/,"");
                if (Object.hasOwn(itemTypes,type)) node.data.type=type;
            }
            const candidates=ports(node)[source.output?"inputs":"outputs"];
            options=candidates.filter(port=>!(source.output && (port.parameterOnly || node.locked.includes(port.id))) &&
                matches(source,{node,port,output:!source.output}));
        } catch { continue; } // A stale saved document can still be opened from the library.
        options.sort((a,b)=>Number(b.type===source.port.type)-Number(a.type===source.port.type));
        for (const port of options) {
            // Use this exact snapshot. In particular, group factories create
            // fresh child IDs each time and a second call would lose the port.
            choices.push({group,name:options.length>1 ? name+" · "+port.name : name,
                get:preview===get ? ()=>node : get, port});
        }
    }
    return choices;
}

// Validate the whole edit before removing the old end. Rejected moves
// (cycles, locked sockets, type mismatches) leave the original wire intact.
export function editWires(g,remove,add=[]) {
    const next=g.wires.filter(w=>!remove.includes(w) && !add.some(a=>a.to===w.to && a.in===w.in)).concat(add);
    const unchanged=next.length===g.wires.length && add.every(a=>g.wires.some(w=>
        a.to===w.to && a.in===w.in && a.from===w.from && a.out===w.out));
    if (unchanged) return;
    order({...g,wires:next},false);
    g.wires=next;
    syncClipInputs(g);
    for (const id of new Set([...remove,...add].map(w=>w.to))) invalidate(g,id);
}

// One gesture per pointer. Capture keeps the wire alive outside the card.
// Hit testing must use the viewer's shadow root, including in a detached dock.
export function socketDrag({stage,world,svg,view,editable,start,carry,drop,pick,say}) {
    const endpoints=new WeakMap();
    let cancel;
    function attach(button,originSocket) {
        endpoints.set(button,originSocket);
        let dragged=false;
        button.addEventListener("click",e=>{
            if (dragged && e.detail) { e.preventDefault(); e.stopImmediatePropagation(); }
        },true);
        button.onpointerdown=e=>{
            if (!editable() || e.button!==0 || !e.isPrimary || button.disabled) return;
            cancel?.();
            dragged=false;
            const carried=originSocket.output ? null : carry(originSocket);
            const anchor=carried?.button || button;
            const source=endpoints.get(anchor);
            const id=e.pointerId, root=stage.getRootNode();
            button.setPointerCapture(id);
            const layer=svg("svg"), path=svg("path");
            layer.classList.add("au-drag-wire");
            layer.append(path);
            function hit(ev) {
                return root.elementFromPoint(ev.clientX,ev.clientY);
            }
            function destination(el) {
                const exact=el?.closest(".au-socket");
                if (exact) return endpoints.has(exact) && !exact.disabled ? exact : null;
                const card=el?.closest(".au-node");
                if (!card || !stage.contains(card)) return null;
                return Array.from(card.querySelectorAll(".au-socket")).find(b=>{
                    const end=endpoints.get(b);
                    if (!end || b.disabled || !matches(source,end)) return false;
                    return end.output || (!b.classList.contains("wired") && end.port.id!=="mask");
                });
            }
            function move(ev) {
                if (ev.pointerId!==id) return;
                if (!dragged) {
                    if (Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<4) return;
                    dragged=true;
                    start();
                    world.append(layer);
                    anchor.classList.add("dragging");
                    carried?.path?.classList.add("moving-end");
                    for (const b of stage.querySelectorAll(".au-socket")) {
                        if (!b.disabled && matches(source,endpoints.get(b))) b.classList.add("compatible");
                    }
                }
                const origin=world.getBoundingClientRect(), box=anchor.getBoundingClientRect();
                const x=(box.left+box.width/2-origin.left)/view.s, y=(box.top+box.height/2-origin.top)/view.s;
                const u=(ev.clientX-origin.left)/view.s, t=(ev.clientY-origin.top)/view.s;
                const d=(source.output?1:-1)*Math.max(48,Math.abs(x-u)/2);
                path.setAttribute("d","M"+x+" "+y+" C"+(x+d)+" "+y+" "+(u-d)+" "+t+" "+u+" "+t);
                stage.querySelector(".au-socket.target")?.classList.remove("target");
                stage.querySelector(".au-node.wire-target")?.classList.remove("wire-target");
                const target=destination(hit(ev));
                if (target?.classList.contains("compatible")) {
                    target.classList.add("target");
                    target.closest(".au-node").classList.add("wire-target");
                }
            }
            function escape(ev) {
                if (ev.key!=="Escape") return;
                ev.preventDefault(); ev.stopPropagation(); finish();
            }
            function finish(ev) {
                if (ev && ev.pointerId!==id) return;
                button.onpointermove=button.onpointerup=button.onpointercancel=button.onlostpointercapture=null;
                stage.ownerDocument.removeEventListener("keydown",escape,true);
                cancel=null;
                layer.remove();
                carried?.path?.classList.remove("moving-end");
                stage.querySelector(".au-node.wire-target")?.classList.remove("wire-target");
                for (const b of stage.querySelectorAll(".au-socket:is(.compatible,.target,.dragging)"))
                    b.classList.remove("compatible","target","dragging");
                if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
                if (ev?.type!=="pointerup" || !dragged || !editable()) return;
                const el=hit(ev), target=destination(el);
                try {
                    if (target) {
                        const end=endpoints.get(target);
                        const from=carried && end.output ? originSocket : source;
                        drop(wireBetween(from,end),carried?.wire);
                    } else if (el===stage || el===world) {
                        if (carried) drop(null,carried.wire);
                        else pick(ev,source);
                    }
                } catch (error) { say(error.message); }
            }
            cancel=()=>finish();
            stage.ownerDocument.addEventListener("keydown",escape,true);
            button.onpointermove=move;
            button.onpointerup=button.onpointercancel=button.onlostpointercapture=finish;
        };
    }
    return {attach,cancel:()=>cancel?.()};
}
