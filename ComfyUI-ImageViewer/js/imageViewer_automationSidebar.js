import {builtins,copy,uid} from "./imageViewer_automationModel.js";

// The controls live outside the scrolling list so rebuilding it cannot
// interrupt a resize or hide the restore button.
export function libraryDivider({main,el,library,user}) {
    const rail=el("div","rail"), grip=el("div","grip"), toggle=el("button","library-toggle");
    const key="Spaces.Automation.libraryWidth."+user;
    const min=132, max=480;
    grip.tabIndex=0;
    grip.setAttribute("role","separator");
    grip.setAttribute("aria-label","Resize node library");
    grip.setAttribute("aria-orientation","vertical");
    grip.setAttribute("aria-valuemin",min);
    grip.setAttribute("aria-valuemax",max);
    function size(width,save=false) {
        width=Math.max(min,Math.min(max,Math.round(width)));
        main.style.setProperty("--au-library-width",width+"px");
        grip.setAttribute("aria-valuenow",width);
        if (save) {
            try { localStorage.setItem(key,String(width)); } catch {}
        }
    }
    let initial=172;
    try { initial=Number(localStorage.getItem(key)) || initial; } catch {}
    size(initial);
    grip.onpointerdown=e=>{
        if (!e.isPrimary || e.button!==0) return;
        e.preventDefault();
        const width=library.getBoundingClientRect().width;
        grip.setPointerCapture(e.pointerId);
        grip.onpointermove=ev=>{
            if (ev.pointerId===e.pointerId) size(width+ev.clientX-e.clientX);
        };
        grip.onlostpointercapture=()=>{
            grip.onpointermove=grip.onlostpointercapture=null;
            size(library.getBoundingClientRect().width,true);
        };
    };
    grip.onkeydown=e=>{
        if (e.key!=="ArrowLeft" && e.key!=="ArrowRight") return;
        e.stopPropagation();
        e.preventDefault();
        size(library.getBoundingClientRect().width+(e.key==="ArrowLeft"?-12:12),true);
    };
    function collapse(hidden) {
        main.classList.toggle("au-minimized",hidden);
        library.hidden=grip.hidden=hidden;
        toggle.textContent=hidden?"›":"‹";
        toggle.title=hidden?"Show node library":"Minimize node library";
        toggle.setAttribute("aria-label",toggle.title);
        toggle.setAttribute("aria-expanded",String(!hidden));
    }
    toggle.type="button";
    toggle.onclick=()=>collapse(!library.hidden);
    collapse(false);
    rail.append(grip,toggle);
    return rail;
}

// Load the saved graphs only on demand. The normal node picker never
// needs to read a potentially large collection of checkpoints.
export function savedDialog({root,el,button,graphs,open,add}) {
    const dialog=el("dialog","open"), header=el("div","manage-header");
    dialog.classList.add("ws-dialog");
    dialog.setAttribute("aria-label","Open automation");
    const filter=el("input","library-search"), list=el("div","saved-list");
    filter.type="search";
    filter.placeholder="Search automations";
    filter.setAttribute("aria-label",filter.placeholder);
    header.append(el("strong",null,"Open automation"),button("Cancel",()=>dialog.close()));
    dialog.append(header,filter,list);
    graphs.sort((a,b)=>(b.savedAt || 0)-(a.savedAt || 0) || a.name.localeCompare(b.name));
    function render() {
        list.replaceChildren();
        const query=filter.value.trim().toLowerCase();
        for (const graph of graphs) {
            if (!graph.name.toLowerCase().includes(query)) continue;
            const row=el("div","saved-row");
            const choose=button("",()=>{
                dialog.close();
                open(graph);
            },"saved-file");
            const count=graph.nodes.length;
            const date=graph.savedAt?" · "+new Date(graph.savedAt).toLocaleString():"";
            choose.append(el("span",null,graph.name),el("small",null,count+(count===1?" node":" nodes")+date));
            row.append(choose);
            // Preserve the old library's individual document shortcuts.
            const docs=graph.nodes.filter(n=>n.kind!=="workflow" && !Object.hasOwn(builtins,n.kind));
            if (add && docs.length) {
                const reuse=el("details","reuse");
                reuse.append(el("summary",null,"Reuse a document"));
                for (const n of docs) reuse.append(button(n.name,()=>{
                    dialog.close();
                    add({...copy(n),id:uid()});
                },"item"));
                row.append(reuse);
            }
            list.append(row);
        }
        if (!list.childElementCount) list.append(el("div","muted",graphs.length?
            "No matching automations":"No automations saved in this browser yet."));
        list.scrollTop=0;
    }
    filter.oninput=render;
    filter.onkeydown=e=>{
        if (!e.isComposing && e.key==="Enter") list.querySelector(".au-saved-file")?.click();
    };
    dialog.onkeydown=e=>e.stopPropagation();
    dialog.onclose=()=>dialog.remove();
    render();
    root.append(dialog);
    dialog.showModal();
    filter.focus();
}
