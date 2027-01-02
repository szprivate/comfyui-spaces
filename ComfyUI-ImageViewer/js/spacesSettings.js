import {renderViewerSettingsPage} from "./imageViewer_settings.js";

const css = `
:root {color-scheme:dark;--sp-bg:#151619;--sp-panel:#202329;--sp-line:#353b45;--sp-accent:#86c5ff;
 --sp-muted:#a4aebf;--sp-text:#ebedef;--sp-button:#2a3039}
body {margin:0;color:var(--sp-text);background:var(--sp-bg);font:14px/1.5 system-ui,sans-serif}
* {box-sizing:border-box}
main {max-width:1180px;margin:auto;padding:20px 4.5%}
main [hidden],.sp-away {display:none!important}
main h1 {font-size:21px;margin:0 0 16px;letter-spacing:-.4px}
main nav {display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}
main nav button {font:600 13px system-ui;color:#b9c3cf;background:#242830;border:0;border-radius:7px;padding:8px 13px;cursor:pointer}
main nav button:hover {color:white}
main nav button[aria-pressed=true] {background:#263e56;color:#a7d6ff}
.sp-browser {padding:16px 0;border-bottom:1px solid var(--sp-line)}
.sp-split {display:grid;grid-template-columns:190px minmax(0,1fr);gap:24px;align-items:start}
.sp-split nav {position:sticky;top:14px;flex-direction:column;gap:4px}
.sp-split nav button {text-align:left;background:transparent;padding:9px 12px}
.sp-split nav button:hover {background:#222830}
.sp-split nav button[aria-pressed=true] {background:#263e56}
@media(max-width:740px) {.sp-split{display:block}.sp-split nav{position:static;flex-direction:row}}
.spaces-settings {
  --sp-surface:var(--sp-panel,#1e2128);
  box-sizing:border-box; width:100%; min-width:0; color:var(--sp-text,#e6e8ec); background:var(--sp-bg,#15171c);
  border-radius:12px; padding:0; font:13px/1.45 system-ui,sans-serif;
}
.spaces-settings [hidden] {display:none!important}
.spaces-settings .sp-action {color:inherit; background:var(--sp-surface); padding:7px 12px;
  border-radius:7px; border:1px solid var(--sp-line,#343a46); cursor:pointer; font:inherit}
.spaces-settings :focus-visible {outline:2px solid var(--sp-accent,#94b6ff); outline-offset:-2px}
.spaces-settings :is(.ivs-group,.ays-group) {background:var(--sp-surface); border-radius:8px; margin:6px 0}
.spaces-settings :is(.ivs-head,.ays-grouphead) {font:600 13px/1.5 system-ui,sans-serif; padding:9px 12px}
.spaces-settings :is(.ivs-help,.ays-note,.ivs-intro) {color:var(--sp-muted,#adb6c5); font:12px/1.5 system-ui,sans-serif}
.spaces-settings :is(.ivs-input,.ays-input) {border:1px solid var(--sp-line,#343a46); border-radius:6px; min-width:0}
.spaces-settings .ays-card {width:100%; max-height:none; box-shadow:none; border:none; overflow:visible}
.spaces-settings .ays-body {padding:12px 0 0; overflow:visible}
.spaces-settings .ays-hostline {max-width:100%; text-align:left}
.spaces-settings .ays-sec {margin:0}
.spaces-settings .ays-foot {position:sticky; bottom:0; z-index:2; flex-wrap:wrap; align-items:center; padding:10px}
.spaces-settings .ays-row {flex-wrap:wrap}
.spaces-settings .ays-grouphead {cursor:pointer}
.spaces-settings :is(.ivs-find,.sp-search) {
  display:block; flex:none; width:100%; min-width:0; margin:0 0 12px;
  padding:10px 12px; box-sizing:border-box; font:inherit; border-radius:7px;
}
`;

// The same controls and stores are used in a browser window and the embedded
// desktop pane. Keep forms mounted between tabs, including unsaved Agent edits.
const titles = {workspace:"Workspace", agent:"Agent", hotkeys:"Hotkeys"};
const workspaceTopics = {
    "Viewer":["view","layout","annotate"], "Files & access":["folders","browser"],
    "Canvas tools":["gestures"], "Appearance":["colours"], "3D & rendering":["3d"],
    "Paint & Comp":["paint","comp"], "Experimental":["experimental"]
};
const agentTopics = {
    "Models & pricing":["models"], "Connections":["connections"], "Tools & MCP":["integrations"],
    "Canvas & checks":["canvas","checks"], "Memory":["memory"], "Security & updates":["safety"]
};

function topics(doc, page, form) {
    const agent = page === "agent";
    const split = doc.createElement("div");
    split.className = "sp-split";
    const rail = doc.createElement("nav");
    rail.setAttribute("aria-label",titles[page]+" categories");
    const groups = [...form.querySelectorAll(agent ? ".ays-group" : ".ivs-group")]
        .filter(g=>!g.parentElement.closest(".ays-group,.ivs-group"));
    const categories = agent ? agentTopics : workspaceTopics;
    const search = form.querySelector("input[type=search]");
    for (const g of groups) {
        const tag = agent ? g.dataset.family : g.dataset.section;
        const label = g.firstElementChild.textContent;
        g.dataset.topic = /Authentication/.test(label) ? "API keys" : /Viewers/.test(label) ? "Logs & usage" :
            Object.keys(categories).find(t=>categories[t].includes(tag)) || "Other";
    }
    let chosen = agent ? "Models & pricing" : "Viewer";
    if (!groups.some(g=>g.dataset.topic === chosen)) chosen = "";
    const buttons = new Map();
    function refresh() {
        const searching = !!search.value.trim();
        for (const [name,b] of buttons) {
            b.hidden = !!name && !searching && !groups.some(g=>g.dataset.topic === name &&
                !g.classList.contains("ivs-hidden") && g.style.display !== "none");
            if (chosen === name && b.hidden) chosen = "";
        }
        for (const [name,b] of buttons) b.setAttribute("aria-pressed",String(name === chosen));
        for (const g of groups) g.classList.toggle("sp-away",!!chosen && g.dataset.topic !== chosen);
    }
    for (const name of new Set(["",...groups.map(g=>g.dataset.topic)])) {
        const b = doc.createElement("button");
        b.textContent = name || "All settings";
        b.onclick = () => {
            if (search.value) {
                search.value = "";
                search.dispatchEvent(new Event("input"));
            }
            chosen = name;
            refresh();
            if (chosen) for (const g of groups.filter(g=>g.dataset.topic === name)) {
                const head = g.firstElementChild;
                if (head.getAttribute("aria-expanded") === "false") head.click();
            }
            doc.defaultView.scrollTo(0,0);
        };
        rail.append(b);
        buttons.set(name,b);
    }
    search.addEventListener("input",()=>{chosen = ""; refresh();});
    form.addEventListener("change",refresh);
    split.append(rail,form);
    refresh();
    return split;
}

export function mountPreferences(doc, embedded = false) {
    const style = doc.createElement("style");
    style.textContent = css;
    doc.head.append(style);
    doc.title = "Spaces · Engine settings";
    const main = doc.createElement("main");
    const sections = new Map();
    const nav = doc.createElement("nav");
    if (!embedded) {
        nav.className = "sp-browser";
        for (const [name,label] of Object.entries(titles)) {
            const b = doc.createElement("button");
            b.textContent = label;
            b.dataset.page = name;
            b.onclick = ()=>show(name);
            nav.append(b);
        }
        main.append(nav);
    }
    doc.body.replaceChildren(main);
    async function load(name, body) {
        body.textContent = "Loading " + titles[name] + "…";
        try {
            if (name === "hotkeys") {
                const {keyboardEditor} = await import("./spacesKeyboard.js");
                body.replaceChildren(keyboardEditor(doc));
            } else {
                const form = name === "workspace" ? renderViewerSettingsPage(undefined,doc) :
                    await (await import("../agentY-comfyuiConnect/agent_settings.js")).renderAgentSettings(doc);
                body.replaceChildren(topics(doc,name,form));
            }
        } catch (e) {
            body.textContent = titles[name] + " settings unavailable. " + e.message + " ";
            const retry = doc.createElement("button");
            retry.className = "sp-action";
            retry.textContent = "Retry";
            retry.onclick = ()=>load(name,body);
            body.append(retry);
        }
    }
    function show(name) {
        if (!Object.hasOwn(titles,name)) return;
        for (const b of nav.children) b.setAttribute("aria-pressed",String(b.dataset.page === name));
        if (sections.has(name)) sections.get(name).querySelector(".hk")?.dispatchEvent(new Event("refresh"));
        if (!sections.has(name)) {
            const section = doc.createElement("section");
            const heading = doc.createElement("h1");
            heading.textContent = titles[name];
            const body = doc.createElement("div");
            body.className = "spaces-settings";
            section.append(heading,body);
            sections.set(name,section);
            main.append(section);
            load(name,body);
        }
        for (const [key,section] of sections) section.hidden = name !== key;
        doc.defaultView.scrollTo(0,0);
    }
    return show;
}

let pane, showPage;
function reveal(name) {
    if (!pane || pane.closed) {
        pane = window.open("about:blank","spaces-preferences","popup,width=1060,height=800");
        if (!pane) return;
        showPage = mountPreferences(pane.document,!!window.spacesPreferences);
    }
    showPage(name);
    pane.focus();
}
export function openPreferences(name = window.spacesPreferences ? "engine" : "workspace") {
    if (window.spacesPreferences) window.spacesPreferences.open(name);
    else reveal(name);
}
if (typeof window !== "undefined") window.spacesPreferences?.listen(reveal);
