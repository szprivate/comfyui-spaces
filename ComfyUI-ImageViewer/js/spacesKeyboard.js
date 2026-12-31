import {comboKey,comboLabel,eventKey} from "./imageViewer_keymap.js";
import {readBindings,conflicts,writeBinding} from "./spacesBindings.js";

const css = `
.hk {--blue:#94caff;--green:#73dbc3;display:grid;gap:12px}
.hk button,.hk input,.hk select {background:#23272e;color:#e3e7ed;border:1px solid #363d47;border-radius:7px;
 font:500 13px system-ui;padding:8px 12px;cursor:pointer;min-width:0}
.hk input {flex:1;background:#101216;cursor:text}
.hk button:hover:not(:disabled),.hk button[aria-pressed=true]{border-color:var(--blue);background:#243a52}
.hk button:disabled{opacity:.42;cursor:default}
.hk .hk-keys{background:#101216;padding:12px;border-radius:12px;display:grid;gap:5px}
.hk-row,.hk-tools {display:flex;gap:5px}
.hk-tools {gap:9px;align-items:center;flex-wrap:wrap}
.hk-row:first-child {margin-bottom:5px}
.hk-row button {position:relative;flex:var(--w) 1 0;padding:0 1px;height:clamp(28px,4.6vh,42px);font-size:clamp(10px,1.35vw,13px);
 box-shadow:inset 0 -2px #0003;overflow:hidden;text-overflow:ellipsis}
.hk-row button[data-used]::after{content:"";position:absolute;bottom:4px;left:40%;width:20%;height:2px;background:var(--blue)}
.hk-row button[data-used="comfy"]::after{background:var(--green)}
.hk-row button[data-used="both"]::after{background:linear-gradient(to right,var(--blue) 50%,var(--green) 50%)}
.hk .hk-row button[aria-pressed=true]{background:#365c80;color:white;border-color:#9bd1ff}
.hk-row:first-child button{height:27px;font-size:11px}
.hk-tools span,.hk small{font-size:12px;color:#aab5c5}
.hk .hk-spaces {color:var(--blue)}
.hk .hk-comfy {color:var(--green)}
.hk .hk-right {margin-left:auto}
.hk-actions {border:1px solid var(--sp-line);border-radius:8px;max-height:clamp(148px,calc(100vh - 516px),500px);overflow:auto}
.hk-actions button {display:flex;width:100%;text-align:left;gap:12px;align-items:center;padding:10px 12px;
 background:#1b1e23;border-radius:0;border:1px solid transparent;border-bottom-color:#2b3038}
.hk-actions small{min-width:64px}
.hk kbd{font:500 12px system-ui;background:#303742;border:1px solid #48515e;border-radius:5px;padding:3px 8px;white-space:nowrap;margin-left:auto}
.hk-actions p{margin:12px}
.hk .hk-save {background:var(--blue);color:#112030;font-weight:650}
.hk .hk-save:hover:not(:disabled){background:#b4d9ff}
.hk .hk-notice {margin:0;color:#afbdce;font-size:12px}
.hk .hk-error{color:#ffc081}
@media(max-width:680px){.hk-row{gap:2px}.hk .hk-keys{padding:4px}.hk-actions small{display:none}.hk-tools input{flex-basis:100%}}
`;

const digits = "1234567890", shifted = "!@#$%^&*()";
const letters = s=>[...s].map(k=>["Key"+k,k.toLowerCase(),k]);
const rows = [
    [["Escape","Escape","Esc",1.4],...Array.from({length:12},(_,i)=>["F"+(i+1)]),["Delete","Delete","Del",1.4]],
    [["Backquote","`","~"],...[...digits].map((k,i)=>["Digit"+k,k,shifted[i]]),["Minus","-","_"],["Equal","=","+"],["Backspace","Backspace","⌫",2]],
    [["Tab","Tab","Tab",1.5],...letters("QWERTYUIOP"),["BracketLeft","[","{"],["BracketRight","]","}"],["Backslash","\\","|",1.5]],
    [["CapsLock","CapsLock","Caps",1.85],...letters("ASDFGHJKL"),["Semicolon",";",":"],["Quote","'",'"'],["Enter","Enter","Enter",2.15]],
    [["shift","shift","Shift",2.3],...letters("ZXCVBNM"),["Comma",",","<"],["Period",".",">"],["Slash","/","?"],["shift","shift","Shift",1.7],["ArrowUp","ArrowUp","↑"]],
    [["ctrl","ctrl","Ctrl",1.5],["alt","alt","Alt",1.5],["Space"," ","Space",6],["Home"],["End"],["ArrowLeft","ArrowLeft","←"],["ArrowDown","ArrowDown","↓"],["ArrowRight","ArrowRight","→"]]
];
const modifier = key=>["ctrl","alt","shift"].includes(key);
const mac = () => /Mac/.test(navigator.platform);

export function keyboardEditor(doc) {
    const make = (tag,text="",className="")=>Object.assign(doc.createElement(tag),{textContent:text,className});
    const button = (text,onclick,cls)=>Object.assign(make("button",text,cls),{onclick,type:"button"});
    const root = make("div","","hk");
    const legend = make("div","","hk-tools");
    legend.append(make("span","━  Spaces","hk-spaces"),make("span","━  ComfyUI","hk-comfy"),
        make("span","Select a key to see assignments or choose a command below.","hk-right"));
    const board = make("div","","hk-keys");
    const controls = make("div","","hk-tools");
    const scope = make("select");
    scope.setAttribute("aria-label","Command source");
    for (const [value,name] of [["all","All commands"],["spaces","Spaces"],["comfy","ComfyUI"]])
        scope.append(Object.assign(make("option",name),{value}));
    const find = Object.assign(make("input"),{type:"search",placeholder:"Search commands…"});
    find.setAttribute("aria-label","Search commands");
    const clear = button("Clear filter",()=>{scope.value="all";find.value="";choose(null);});
    controls.append(find,scope,clear);
    const list = make("div","","hk-actions");
    const edit = make("div","","hk-tools");
    const status = make("p","","hk-notice");
    status.setAttribute("role","status");
    root.append(make("style",css),legend,board,edit,status,controls,list);

    let data = readBindings(), selected, old, current = {}, recording = false, busy = false, layout;
    const label = combo=>mac() ? comboLabel(combo).replace(/^Ctrl\+/,"⌘+").replace("Alt+","⌥+") : comboLabel(combo);
    const mods = ()=>({ctrl:!!current.ctrl,alt:!!current.alt,shift:!!current.shift});
    function value([code,key=code,upper]) {
        if (key.length !== 1 || key === " ") return key;
        const local = layout?.get(code);
        if (local && local !== key) return current.shift ? local.toUpperCase() : local;
        return current.shift ? upper : key;
    }
    function notice(text,err=false) {
        status.textContent = text;
        status.classList.toggle("hk-error",err);
    }
    function choose(action,binding) {
        selected = action;
        old = binding;
        recording = false;
        current = {...binding?.combo};
        draw();
    }
    async function save(combo,reset=false) {
        if (busy) return;
        busy = true;
        root.inert = true;
        try {
            await writeBinding(selected.id,old,combo,reset);
            data = readBindings();
            choose(null);
            notice("Saved · "+(reset ? "Defaults restored" : combo ? label(combo) : "Shortcut removed"));
        } catch(e) { notice(e.message,true); }
        finally {root.inert = false;busy = false;}
    }
    function press(row) {
        const key = value(row);
        recording = false;
        if (modifier(key)) {
            current = {...mods(),[key]:!current[key]};
        } else {
            const next = {...mods(),key};
            current = !selected && comboKey(next) === comboKey(current) ? mods() : next;
            if (!selected) {find.value="";scope.value="all";}
        }
        draw();
    }
    const keys = [];
    for (const row of rows) {
        const line = make("div","","hk-row");
        for (const spec of row) {
            const b = button("",()=>press(spec));
            b.style.setProperty("--w",spec[3] || 1);
            b.dataset.code = spec[0];
            line.append(b);
            keys.push({b,spec});
        }
        board.append(line);
    }
    function draw() {
        const owners = new Map();
        for (const c of data.commands) for (const binding of c.bindings) {
            const k = comboKey(binding.combo);
            if (!owners.has(k)) owners.set(k,[]);
            owners.get(k).push(c);
        }
        for (const {b,spec} of keys) {
            const [code,,cap] = spec;
            const key = value(spec);
            const hits = owners.get(comboKey({...mods(),key})) || [];
            b.textContent = mac() && code === "ctrl" ? "⌘" : mac() && code === "alt" ? "⌥" :
                key.length === 1 && key !== " " ? key.toUpperCase() : cap || key;
            b.title = [key === " " ? "Space" : key,...hits.map(c=>c.label)].join("\n");
            b.setAttribute("aria-pressed",String(modifier(key) ? !!current[key] :
                comboKey(current) === comboKey({...mods(),key})));
            if (!hits.length) delete b.dataset.used;
            else b.dataset.used = hits.every(c=>c.spaces) ? "spaces" : hits.some(c=>c.spaces) ? "both" : "comfy";
        }
        edit.replaceChildren();
        edit.hidden = !selected;
        clear.disabled = !current.key && !find.value && scope.value === "all" && !selected && !Object.values(mods()).some(Boolean);
        if (selected) {
            const taken = conflicts(data,selected.id,current);
            const same = selected.bindings.some(b=>comboKey(b.combo)===comboKey(current));
            const assign = button("Assign",()=>save(current),"hk-save");
            assign.disabled = !current.key || same || !!taken.length || recording;
            const record = button(recording ? "Press shortcut…" : "Record",()=>{recording=!recording;draw();});
            const remove = button("Unbind",()=>save(null));
            remove.disabled = !old;
            edit.append(make("strong",selected.label),make("kbd",label(current)),record,assign,remove,
                button("Reset",()=>save(null,true)),button("Cancel",()=>choose(null)));
            if (recording) notice("Press the new shortcut. Escape cancels recording.");
            else if (taken.length) notice("Shared with " + taken.map(c=>c.label).join(", ") +
                (same ? " · context determines the action." : ". Choose a free key or unbind it first."),!same);
            else notice("Click modifiers and a key, or record the shortcut on your keyboard. Reset restores this command only.");
        }
        const query = find.value.toLowerCase().trim().split(/\s+/);
        list.replaceChildren();
        for (const c of data.commands) {
            if (scope.value !== "all" && (scope.value === "spaces") !== c.spaces) continue;
            const text = (c.label+" "+c.id).toLowerCase();
            if (!query.every(w=>text.includes(w))) continue;
            for (const binding of c.bindings.length ? c.bindings : [null]) {
                if (!selected && current.key && comboKey(binding?.combo)!==comboKey(current)) continue;
                const b = button("",()=>choose(c,binding));
                b.dataset.id = c.id;
                b.setAttribute("aria-pressed",String(c === selected && old === binding));
                b.append(make("small",c.spaces?"Spaces":"ComfyUI",c.spaces?"hk-spaces":"hk-comfy"),
                    make("span",c.label),make("kbd",binding ? label(binding.combo) : "Unbound"));
                list.append(b);
            }
        }
        if (!selected) notice((current.key ? label(current)+" · " : "")+list.childElementCount+" results");
        if (!list.childElementCount) list.append(make("p",current.key ? "No assignments for this key." : "No matching commands."));
    }
    find.oninput = scope.onchange = ()=>choose(null);
    doc.addEventListener("keydown",e=>{
        if (!recording || !root.getClientRects().length) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat || ["Shift","Control","Alt","Meta","Dead","Process","Unidentified","AltGraph"].includes(e.key)) return;
        if (e.key !== "Escape") current = {key:eventKey(e),ctrl:e.ctrlKey||e.metaKey,alt:e.altKey,shift:e.shiftKey};
        recording = false;
        draw();
    },true);
    root.addEventListener("refresh",()=>{data = readBindings();choose(null);});
    draw();
    navigator.keyboard?.getLayoutMap?.().then(map=>{layout=map;draw();}).catch(()=>{});
    return root;
}
