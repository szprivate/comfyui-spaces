// The workspace owns the single ComfyUI settings entry. Keep both forms mounted
// so switching sections never drops unsubmitted Agent edits.
const css = `
/* The host uses the label for search. Only hide the sibling of our control,
   never a surrounding section or the controls inside the page. */
:is(div,label):has(+ div > div > .spaces-settings),
:is(div,label):has(+ div > .spaces-settings) {display:none!important}
div:has(> div > .spaces-settings),
div:has(> .spaces-settings) {
  flex:1 1 100%!important; width:100%!important; max-width:none!important;
  min-width:0; justify-content:stretch!important; grid-column:1/-1;
}
.spaces-settings {
  --sp-surface:var(--sp-panel,#1e2128);
  box-sizing:border-box; width:100%; min-width:0; color:var(--sp-text,#e6e8ec); background:var(--sp-bg,#15171c);
  border-radius:12px; padding:14px; font:13px/1.45 system-ui,sans-serif;
}
.spaces-settings [hidden] {display:none!important}
.spaces-nav {display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:12px}
.spaces-nav strong {font-size:16px; margin-right:auto; padding-right:12px}
.spaces-settings .sp-action {color:var(--sp-muted,#adb6c5); background:transparent; padding:7px 12px;
  border-radius:7px; border:1px solid var(--sp-line,#343a46); cursor:pointer; font:inherit}
.spaces-settings .sp-action:hover {background:var(--sp-surface)}
.spaces-settings .sp-action[aria-pressed=true] {background:var(--sp-soft,#233454); color:var(--sp-text,#d5e4ff); border-color:var(--sp-accent,#476299)}
.spaces-settings :focus-visible {outline:2px solid var(--sp-accent,#94b6ff); outline-offset:-2px}
.spaces-settings :is(.ivs-group,.ays-group) {background:var(--sp-surface); border-radius:8px; margin:6px 0}
.spaces-settings :is(.ivs-head,.ays-grouphead) {font:600 13px/1.5 system-ui,sans-serif; padding:9px 12px}
.spaces-settings :is(.ivs-help,.ays-note,.ivs-intro) {color:var(--sp-muted,#adb6c5); font:12px/1.5 system-ui,sans-serif}
.spaces-settings :is(.ivs-input,.ays-input) {border:1px solid var(--sp-line,#343a46); border-radius:6px; min-width:0}
.spaces-settings .ays-card {width:100%; max-height:none; box-shadow:none; border:none; overflow:visible}
.spaces-settings .ays-body {padding:12px 0 0; overflow:visible}
.spaces-settings .ays-head {flex-wrap:wrap; padding:8px 10px; border-radius:7px}
.spaces-settings .ays-foot {position:sticky; bottom:0; z-index:2; flex-wrap:wrap; align-items:center; padding:10px}
.spaces-settings .ays-row {flex-wrap:wrap}
.spaces-settings .ays-grouphead {cursor:pointer}
.spaces-settings .sp-search {width:100%; margin-top:10px; padding:8px; box-sizing:border-box}
`;

export function spacesSettings(workspace) {
    const root = document.createElement("section");
    root.className = "spaces-settings";
    const style = document.createElement("style");
    style.textContent = css;
    const nav = document.createElement("div");
    nav.className = "spaces-nav";
    const title = document.createElement("strong");
    title.textContent = "Spaces";
    nav.append(title);
    const agent = document.createElement("div");
    agent.hidden = true;
    root.append(style, nav, workspace, agent);

    async function loadAgent() {
        const status = document.createElement("p");
        status.setAttribute("role", "status");
        status.textContent = "Loading Agent settings…";
        agent.replaceChildren(status);
        try {
            const { renderAgentSettings } = await import("../agentY-comfyuiConnect/agent_settings.js");
            agent.replaceChildren(await renderAgentSettings());
        } catch (error) {
            status.textContent = "Agent settings unavailable. " + error.message;
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "sp-action";
            retry.textContent = "Retry";
            retry.onclick = loadAgent;
            agent.append(retry);
        }
    }

    for (const [label, panel] of [["Workspace & tools", workspace], ["Agent", agent]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "sp-action";
        button.textContent = label;
        button.setAttribute("aria-pressed", String(!panel.hidden));
        button.onclick = () => {
            workspace.hidden = panel !== workspace;
            agent.hidden = panel !== agent;
            for (const b of nav.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b === button));
            if (!agent.hidden && !agent.hasChildNodes()) loadAgent();
        };
        nav.append(button);
    }
    return root;
}
