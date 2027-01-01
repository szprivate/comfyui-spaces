// The menu lives outside the transformed graph. Keep keyboard focus in search
// while moving the active option, and dismiss on blur without global listeners.
import { searchEntries } from "./imageViewer_automationPalette.js";
import { uid } from "./imageViewer_automationModel.js";

export function showNodeMenu({stage, el, x, y, entries, choose, source}) {
    const menu = el("div","node-menu"), input = el("input"), list = el("div","node-list");
    const help = el("div","node-help","↑ ↓ Select     Enter Add     Esc Close");
    list.id = "au-list-" + uid();
    list.setAttribute("role","listbox");
    list.setAttribute("aria-label","Automation nodes");
    input.type = "search";
    input.placeholder = source ? (source.output?"Send ":"Receive ")+source.port.type+" · Search nodes…" : "Search nodes…";
    input.setAttribute("aria-label","Search nodes");
    input.setAttribute("role","combobox");
    input.setAttribute("aria-controls",list.id);
    input.setAttribute("aria-expanded","true");
    input.setAttribute("aria-autocomplete","list");
    menu.append(input,list,help);

    let active, options;
    function select(option) {
        if (option === active) return;
        active?.setAttribute("aria-selected","false");
        active = option;
        if (!active) return;
        active.setAttribute("aria-selected","true");
        input.setAttribute("aria-activedescendant",active.id);
    }
    function close() {
        input.onblur = null;
        menu.remove();
        stage.focus({preventScroll:true});
    }
    function render() {
        list.replaceChildren();
        input.removeAttribute("aria-activedescendant");
        let prev;
        active = null;
        options = [];
        for (const {group,name,get,port,variants} of searchEntries(entries,input.value.trim())) {
            if (group !== prev) list.append(el("div","heading",group));
            prev = group;
            const option = el("button","node-option",name);
            option.type = "button";
            option.tabIndex = -1;
            option.title = port ? name+" · "+port.name+" ("+port.type+")" : name;
            if (variants?.length>1) {
                option.classList.add("au-has-modes");
                option.title="Choose in Inspector · "+variants.map(v=>v.name).join(", ");
            }
            option.id = list.id+"-"+options.length;
            option.setAttribute("role","option");
            option.onpointermove = () => select(option);
            option.onclick = () => { close(); choose(get,port); };
            list.append(option);
            options.push(option);
        }
        if (!options.length) list.append(el("div","muted","No matching nodes"));
        select(options[0]);
        list.scrollTop = 0;
    }
    input.oninput = render;
    input.onblur = () => menu.remove();
    menu.onmousedown = e => { if (e.target !== input) e.preventDefault(); };
    menu.onwheel = e => e.stopPropagation();
    menu.onkeyup = e => e.stopPropagation();
    menu.onkeydown = e => {
        e.stopPropagation();
        if (e.isComposing) return;
        if (!["ArrowDown","ArrowUp","Enter","Escape","Tab"].includes(e.key)) return;
        e.preventDefault();
        if (e.key === "Escape" || e.key === "Tab") close();
        else if (e.key === "Enter") active?.click();
        else if (options.length) {
            const i = options.indexOf(active) + (e.key === "ArrowDown" ? 1 : -1);
            select(options[(i+options.length)%options.length]);
            active.scrollIntoView({block:"nearest"});
        }
    };
    render();
    stage.append(menu);
    menu.style.left = Math.max(6,Math.min(x,stage.clientWidth-menu.offsetWidth-6))+"px";
    menu.style.top = Math.max(6,Math.min(y,stage.clientHeight-menu.offsetHeight-6))+"px";
    input.focus({preventScroll:true});
}
