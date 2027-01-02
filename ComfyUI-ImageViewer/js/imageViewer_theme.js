// Engine settings → Workspace → Colours
// Presets populate the editable colour rows. Slate and Daylight also style
// the workspace chrome. The shared variables are scoped to Spaces components.
//
// The stylesheets (imageViewer.css, Paint's in imageViewer_paintEditor.js) keep
// their colours as they are. Each colour adds rules here, with the SAME selector
// as the rule it changes, in a <style> appended after the stylesheet: same
// specificity, later, so it wins exactly where the original rule applied and
// nowhere else (a `.pt-btn` stays transparent when the buttons' colour changes).
// `base` is the colour the stylesheet has; `def` the default in Slate.
//
// Two groups:
//   - "edit": the Edit page's own parts (they exist only on a cut's tab), always on;
//   - "chrome": everything else - panels, bars, buttons, Paint, Dependencies.
//     With "Use the colours" = "On the Edit page" they are on only while a cut's
//     tab is up (`_themeSync`, from editTlTabShown / editTlTabHidden); with
//     "Everywhere" (the default) always.
//
// Pure (no ComfyUI import), so tests/test_theme.mjs runs it under node.

export const THEME_SCOPE_ID = "ImageViewer.Colours.Scope";

// The panels the dock moves; each draws its own background.
const PANELS = [".params-panel", ".history-panel", ".browser-panel", ".previz-panel", ".curves-panel"];
const sel = (list) => list.join(", ");

/** "#rrggbb" t of the way from a to b. */
export function mix(a, b, t) {
    const p = (h) => { const n = parseInt(String(h).replace(/^#/, ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const x = p(a), y = p(b);
    return "#" + x.map((c, i) => Math.round(c + (y[i] - c) * t).toString(16).padStart(2, "0")).join("");
}

/** "#rrggbb" a shade towards white (amt > 0) or black (amt < 0), for hover and stripes. */
export function shade(hex, amt) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
        Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt)));
    return "#" + ch.map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, "0")).join("");
}

/** A title bar's colour with a slight accent mixed in: the space's that is up
 *  (--panel-accent, set by switchTab), else `accent`. */
export function titleTint(c, accent, pct) {
    return `color-mix(in srgb, var(--panel-accent, ${accent || "#ff6600"}) ${pct}%, ${c})`;
}

// key, name, base (the stylesheet's, no "#"), group, tooltip,
// rules(c, v) -> [[selector, declarations]] (v: every colour by key, "#rrggbb")
export const THEME = [
    // ── The viewer around the Edit page ──
    { key: "window", name: "Window background", base: "1a1a1a", group: "chrome",
      tip: "Behind everything: what shows between and around the panels.",
      rules: (c) => [[":host", `background: ${c}`],
                     [".paint-root", `background: ${c}`], [".paint-view", `background: ${shade(c, -0.1)}`]] },
    { key: "panel", name: "Panel background", base: "0d0d0d", group: "chrome",
      tip: "Every dock panel: History, Inspector, files, the Edit panels (unless the timeline has its own below).",
      rules: (c) => [[sel(PANELS), `background: ${c}`], [".insp-tabs", `background: ${c}`],
                     [".src-monitor", `background: ${c}`],
                     [".paint-panel", `background: ${c}`], [".paint-part-panel > .paint-slot", `background: ${c}`],
                     [".paint-dlg", `background: ${shade(c, 0.03)}`],
                     [".dp-node", `background: ${shade(c, -0.05)}`], [".dp-node.fold", `background: ${shade(c, 0.04)}`]] },
    { key: "title", name: "Panel title bars", base: "141414", group: "chrome",
      // A slight accent of the space that is up (--panel-accent), else the accent colour.
      rules: (c, v) => [[".panel-titlebar", `background: ${titleTint(c, v.accent, 12)}`],
                     [".panel-titlebar:hover", `background: ${titleTint(shade(c, 0.04), v.accent, 16)}`],
                     [".pt-tab.on", `background: ${shade(c, 0.08)}`],
                     [".paint-tools", `background: ${c}`],
                     [".paint-status", `background: ${c}`], [".paint-flyout", `background: ${c}`],
                     [".paint-optbar", `background: ${shade(c, -0.12)}`]] },
    { key: "tabbar", name: "Tab bar (top)", base: "111111", group: "chrome",
      rules: (c) => [[".tab-bar", `background: ${c}`], [".dp-bar", `background: ${c}`]] },
    { key: "lowerbar", name: "Lower bar (playback)", base: "222222", group: "chrome",
      rules: (c) => [[".controls", `background: ${c}`]] },
    { key: "button", name: "Buttons", base: "333333", group: "chrome",
      tip: "Plain buttons and drop-downs. Icon buttons that are transparent stay so.",
      rules: (c) => [["button, select", `background: ${c}; border-color: ${shade(c, 0.08)}`]] },
    { key: "text", name: "Text", base: "dddddd", group: "chrome",
      rules: (c) => [[sel(PANELS), `color: ${c}`], ["button, select", `color: ${c}`],
                     [".panel-titlebar", `color: ${shade(c, -0.3)}`], [".edit-headrow", `color: ${shade(c, -0.15)}`],
                     [".paint-root", `color: ${c}`], [".paint-panel", `color: ${c}`], [".paint-dlg", `color: ${c}`],
                     [".dp-title", `color: ${c}`], [".dp-label", `color: ${c}`]] },
    { key: "border", name: "Borders", base: "333333", group: "chrome",
      rules: (c, v) => [[sel(PANELS), `border-color: ${c}`], [".tab-bar", `border-bottom-color: ${c}`],
                     [".controls", `border-top-color: ${c}`], [".dock-rail.bottom", `border-top-color: ${c}`],
                     [".panel-titlebar", `border-bottom-color: ${titleTint(c, v.accent, 28)}`],
                     [".paint-optbar", `border-bottom-color: ${c}`],
                     [".paint-tools", `border-right-color: ${c}`], [".paint-status", `border-top-color: ${c}`],
                     [".paint-lhead", `border-bottom-color: ${c}`], [".paint-sect", `border-bottom-color: ${c}`],
                     [".paint-lfoot", `border-top-color: ${c}`],
                     [".dp-bar", `border-bottom-color: ${c}`], [".dp-node", `border-color: ${shade(c, 0.05)}`]] },
    { key: "accent", name: "Accent", base: "ff6600", group: "chrome",
      tip: "The tab that is up, the panel name in front, the outline of a button under the pointer.",
      rules: (c, v) => [[".tab.active", `color: ${c}; border-color: ${c}`],
                     ["button:hover, select:hover", `border-color: ${c}`],
                     [".pt-tab.on", `box-shadow: inset 0 -2px 0 ${c}`],
                     [".paint-btn:hover", `border-color: ${c}`], [".paint-btn.on", `border-color: ${c}`],
                     [".paint-optbar .paint-otool", `color: ${c}`], [".paint-status b", `color: ${c}`],
                     [".paint-sect h4", `color: ${c}`], [".paint-dlg h3", `color: ${c}`], [".paint-dlg", `border-color: ${c}`],
                     [".paint-row.drop-inside", `box-shadow: inset 0 0 0 2px ${c}`],
                     [".tab.paint-dirty::after", `color: ${c}`],
                     [".dp-node.root", `border-color: ${c}; box-shadow: 0 0 0 1px ${c}`],
                     // Paint's "on" / picked rows are the accent sunk into the panel
                     [".paint-btn.on", `background: ${mix(v.panel, c, 0.18)}`],
                     [".paint-row.active", `background: ${mix(v.panel, c, 0.18)}`],
                     [".paint-row.picked", `background: ${mix(v.panel, c, 0.1)}`]] },
    { key: "viewer", name: "Picture background", base: "000000", group: "chrome",
      tip: "Behind the picture: the viewer, the Source viewer, Paint's canvas area, the Dependencies graph.",
      rules: (c) => [[".viewport", `background: ${c}`], [".paint-wrap", `background: ${c}`],
                     [".dp-view", `background: ${c} radial-gradient(${shade(c, 0.07)} 1px, transparent 1px) 0 0 / 22px 22px`]] },
    // ── The Edit page's own ──
    { key: "timeline", name: "Edit: timeline background", base: "0d0d0d", group: "edit",
      tip: "The Edit panel; over the panel background above.",
      rules: (c) => [[".curves-panel.edit-panel", `background: ${c}`]] },
    { key: "lanes", name: "Edit: track lanes", base: "0d0d0d", group: "edit",
      tip: "The strip each track's clips lie on.",
      rules: (c) => [[".edit-track", `background: ${c}`]] },
    { key: "ruler", name: "Edit: ruler", base: "0d0d0d", group: "edit",
      rules: (c) => [[".edit-ruler", `background: ${c}`]] },
    { key: "heads", name: "Edit: track headers", base: "171717", group: "edit",
      rules: (c) => [[".edit-headrow", `background: ${c}`], [".edit-split", `background: ${shade(c, 0.03)}`]] },
    { key: "inspector", name: "Edit: Inspector section headers", base: "1c1c1c", group: "edit",
      rules: (c) => [[".insp-sec", `background: ${c}`], [".mix-strip", `background: ${c}`]] },
    { key: "clip", name: "Edit: video clips (V1)", base: "2b3a4a", group: "edit",
      tip: "A clip you coloured yourself keeps its colour.",
      rules: (c) => [[".edit-shot", `background: ${c}; border-color: ${shade(c, 0.22)}`],
                     [".edit-shot:nth-child(even)", `background: ${shade(c, 0.06)}`],
                     [".edit-shot.on", `background: ${shade(c, 0.18)}`]] },
    { key: "tclip", name: "Edit: clips on higher video tracks", base: "3a4a2b", group: "edit",
      rules: (c) => [[".edit-tclip", `background: ${c}; border-color: ${shade(c, 0.22)}`]] },
    { key: "sclip", name: "Edit: sound clips", base: "2f5a45", group: "edit",
      rules: (c) => [[".edit-sclip", `background: ${c}; border-color: ${shade(c, 0.22)}`],
                     [".edit-snd", `background: ${c}`]] },
    { key: "select", name: "Edit: selection", base: "00e5ff", group: "edit",
      rules: (c) => [[".edit-shot.sel, .edit-text.sel", `border-color: ${c}; box-shadow: inset 0 0 0 1px ${c}`],
                     [".edit-shot.msel", `border-color: ${c}; box-shadow: inset 0 0 0 1px ${c}`],
                     [".edit-headrow.sel", `border-color: ${c}`]] },
    { key: "playhead", name: "Edit: playhead", base: "ffffff", group: "edit",
      rules: (c) => [[".edit-head", `background: ${c}`]] },
];
for (const t of THEME) t.id = "ImageViewer.Colours." + t.key[0].toUpperCase() + t.key.slice(1);

export const THEME_PRESET_ID = "ImageViewer.Colours.Preset";

// The Edit page's own colours that follow a preset's chrome; the clip colours
// stay the classic ones unless a preset says otherwise.
const editFrom = (v, own = {}) => ({
    timeline: v.panel, lanes: shade("#" + v.window, -0.08).slice(1), ruler: v.title, heads: v.title,
    inspector: shade("#" + v.panel, 0.05).slice(1),
    clip: "2b3a4a", tclip: "3a4a2b", sclip: "2f5a45", select: "00e5ff", playhead: "ffffff", ...own,
});
const preset = (name, chrome, own) => ({ name, values: { ...chrome, ...editFrom(chrome, own) } });

export const DEFAULT_PRESET = "slate";
const isSkin = key => key === "slate" || key === "daylight";

/** Every preset, every colour of it (no "#"). */
export const PRESETS = {
    slate: preset("Slate", {
        window: "10141a", panel: "222931", title: "222931", tabbar: "10141a", lowerbar: "10141a",
        button: "333d49", text: "f0f5fa", border: "343d48", accent: "84dbd3", viewer: "10141a" }),
    daylight: preset("Daylight", {
        window: "e5e6e5", panel: "f6f7f6", title: "f6f7f6", tabbar: "e5e6e5", lowerbar: "e5e6e5",
        button: "e6e9eb", text: "191e26", border: "d2d6d9", accent: "165baf", viewer: "191b1e" },
        { select: "165baf", playhead: "183a65" }),
    paint: preset("Paint (dark grey)", {
        window: "151518", panel: "1b1b1f", title: "1d1d21", tabbar: "19191d", lowerbar: "1d1d21",
        button: "2a2a30", text: "dddddd", border: "2b2b30", accent: "ff6600", viewer: "232327" }),
    classic: { name: "Classic (the viewer before presets)",
               values: Object.fromEntries(THEME.map((t) => [t.key, t.base])) },
    neutral: preset("Neutral grey", {
        window: "202020", panel: "292929", title: "303030", tabbar: "252525", lowerbar: "292929",
        button: "393939", text: "eeeeee", border: "444444", accent: "cccccc", viewer: "202020" }),
    grey: preset("Medium grey", {
        window: "2b2b2b", panel: "333333", title: "3a3a3a", tabbar: "262626", lowerbar: "363636",
        button: "4a4a4a", text: "e0e0e0", border: "454545", accent: "f08a3a", viewer: "1e1e1e" }),
    darkest: preset("Darkest", {
        window: "080808", panel: "0b0b0b", title: "101010", tabbar: "060606", lowerbar: "121212",
        button: "1f1f1f", text: "cfcfcf", border: "1f1f1f", accent: "ff6600", viewer: "000000" }),
    midnight: preset("Midnight blue", {
        window: "121620", panel: "171c27", title: "1c2230", tabbar: "10131b", lowerbar: "1a2030",
        button: "29334a", text: "d6deea", border: "283147", accent: "4c9aff", viewer: "0b0e15" },
        { clip: "2c3e5c", select: "7fd0ff" }),
    contrast: preset("High contrast", {
        window: "000000", panel: "000000", title: "0d0d0d", tabbar: "000000", lowerbar: "0d0d0d",
        button: "1c1c1c", text: "ffffff", border: "808080", accent: "ffd400", viewer: "000000" },
        { clip: "1f4f8f", tclip: "3f7f1f", sclip: "1f7f5f", select: "00ffff", playhead: "ffff00" }),
};
for (const t of THEME) t.def = PRESETS[DEFAULT_PRESET].values[t.key];

/** The preset whose colours these are (by key or setting id), or "custom". */
export function matchPreset(values) {
    for (const [k, p] of Object.entries(PRESETS)) {
        if (THEME.every((t) => cleanColor(pick(values, t)) === "#" + p.values[t.key])) return k;
    }
    return "custom";
}

// ── "Follow ComfyUI" (Sebastian 2026-11-10: "Comfyui has its own color themes by
// now - let's have the viewer just follow those by default") ──
// Not a table: the colours are read off ComfyUI's page whenever its palette
// changes. ComfyUI (Settings > Appearance > Color palette) writes its palette as
// CSS variables on <html>: the newer frontends their theme tokens (--background,
// --foreground, --card, --secondary, --border, --primary; resolvePaletteTheme in
// the frontend's colorPaletteTheme), older ones only the comfy_base ones
// (--comfy-menu-bg, --fg-color, ...), and the canvas colour is LiteGraph's
// CLEAR_BACKGROUND_COLOR. Each colour takes the first of its list that is there.
export const COMFY = "comfy";
export const COMFY_NAME = "Follow ComfyUI";

// The variables read (without "--"), in order of preference.
export const COMFY_VARS = {
    panel: ["interface-panel-surface", "background", "comfy-menu-bg"],
    card: ["card", "comfy-menu-secondary-bg"],
    button: ["secondary", "comfy-input-bg", "card"],
    text: ["foreground", "fg-color", "input-text"],
    border: ["border", "interface-stroke", "border-color"],
    accent: ["primary", "p-primary-color"],
    canvas: ["bg-color"],
};

/** Every colour (no "#") from ComfyUI's palette. `read(name)` gives the CSS
 *  variable --name as "#rrggbb", or null when the page has none; `canvas` is the
 *  graph's background colour, if known. Null when there is no palette to follow
 *  (no ComfyUI page), so the caller keeps what it has. */
export function comfyValues(read, canvas) {
    const get = (k) => {
        for (const n of COMFY_VARS[k]) { const c = cleanColor(read(n)); if (c) return c; }
        return null;
    };
    const panel = get("panel");
    if (!panel) return null;
    const card = get("card") || shade(panel, 0.08);
    const fg = get("text") || "#dddddd";
    const light = lightness(panel) > 0.5;
    const viewer = cleanColor(canvas) || get("canvas") || shade(panel, light ? -0.1 : -0.25);
    const chrome = {
        window: shade(panel, light ? -0.06 : -0.12),
        panel,
        title: mix(panel, card, 0.4),
        tabbar: shade(panel, light ? -0.03 : -0.06),
        lowerbar: mix(panel, card, 0.4),
        button: get("button") || card,
        text: mix(fg, panel, 0.12),
        border: get("border") || mix(panel, fg, 0.15),
        accent: get("accent") || "#" + BASE_ACCENT,
        viewer,
    };
    const v = Object.fromEntries(Object.entries(chrome).map(([k, c]) => [k, c.slice(1)]));
    return { ...v, ...editFrom(v, light ? { playhead: fg.slice(1), select: "0077cc" } : { playhead: fg.slice(1) }) };
}

/** 0..1, how light a "#rrggbb" is (sRGB luma). */
export function lightness(hex) {
    const n = parseInt(String(hex).replace(/^#/, ""), 16);
    return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

/** A reader for comfyValues: CSS variables of `doc`'s <html> as "#rrggbb", whatever
 *  they hold (a hex, rgb(), var(), color-mix()) - the browser resolves them on a
 *  probe and a 1-pixel canvas spells the result. Browser only. */
export function cssColourReader(doc) {
    const win = doc.defaultView;
    const root = doc.documentElement;
    const own = win.getComputedStyle(root);
    let probe = null, ctx = null;
    const read = (name) => {
        if (!String(own.getPropertyValue("--" + name) || "").trim()) return null;
        if (!probe) {
            probe = doc.createElement("div");
            probe.style.cssText = "display:none";
            root.appendChild(probe);
            const cv = doc.createElement("canvas");
            cv.width = cv.height = 1;
            ctx = cv.getContext("2d", { willReadFrequently: true });
        }
        probe.style.color = "";
        probe.style.color = `var(--${name})`;
        return spell(ctx, win.getComputedStyle(probe).color);
    };
    read.done = () => { if (probe) probe.remove(); probe = null; };
    return read;
}

/** Any CSS colour -> "#rrggbb" (null when see-through). */
export function spell(ctx, colour) {
    if (!ctx || !colour) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    if (d[3] < 8) return null;
    return "#" + [d[0], d[1], d[2]].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** ComfyUI's colours now, from the main window: null without a palette. */
export function readComfyColours(doc, canvasColour) {
    if (!doc || !doc.defaultView) return null;
    const read = cssColourReader(doc);
    try { return comfyValues(read, canvasColour); }
    finally { read.done(); }
}

const pick = (values, t) => (values ? (values[t.key] !== undefined ? values[t.key] : values[t.id]) : undefined);

/** A colour as a setting holds it ("rrggbb", "#rrggbb", anything else) -> "#rrggbb", or null. */
export function cleanColor(v) {
    const s = String(v == null ? "" : v).trim().replace(/^#/, "").toLowerCase();
    if (/^[0-9a-f]{6}$/.test(s)) return "#" + s;
    if (/^[0-9a-f]{3}$/.test(s)) return "#" + s.split("").map((x) => x + x).join("");
    return null;
}

// Custom properties cross the shader editor's shadow boundary. Its :host uses
// the classic palette when the viewer's chrome stylesheet is switched off.
export function shaderPalette(v = Object.fromEntries(THEME.map(t => [t.key, "#" + t.base]))) {
    const colors = {
        panel: v.panel, canvas: v.window, bar: v.title, button: v.button, text: v.text,
        border: v.border, accent: v.accent, scheme: lightness(v.panel) > .5 ? "light" : "dark",
        card: mix(v.panel, v.text, .055), grid: mix(v.window, v.text, .18),
        hover: mix(v.button, v.text, .12), selected: mix(v.panel, v.accent, .24),
        muted: mix(v.text, v.panel, .25),
    };
    return Object.entries(colors).map(([name,value]) => `--iv-shader-${name}: ${value};`).join(" ");
}

// Only these component roots get Spaces variables in ComfyUI's main document.
// The same rules travel with the viewer into its shadow root and detached page.
function spacesCss(v) {
    const palette = {
        bg: v.window, panel: v.panel, bar: v.title, button: v.button, text: v.text,
        line: v.border, accent: v.accent, muted: mix(v.text, v.panel, .25),
        hover: mix(v.button, v.text, .10), soft: mix(v.panel, v.accent, .16),
        // Choose the higher contrast of black and white on a filled action.
        ink: actionInk(v.accent),
    };
    const tokens = Object.entries(palette).map(([k, c]) => `--sp-${k}:${c};`).join(" ");
    const page = ".ay-wrap,.ay-away,.ay-combo-list,.ayc-overlay,.ayt-overlay,.spaces-settings,.sz-gp-float,.sz-gp-menu";
    const viewer = ".panel-container,.panel-titlebar,.thumb-ctx-menu,.previz-menu,.edit-dialog,.agenty-tag-dialog,.paint-dlg,.space-menubar,.agent-chat-body";
    const roots = (selectors) => `:is(${selectors}) {
        ${tokens}
        --sp-radius:7px; --sp-shadow:0 10px 32px rgb(0 0 0 / 28%);
        --sp-font:system-ui,-apple-system,"Segoe UI",sans-serif;
        color-scheme:${lightness(v.panel) > .5 ? "light" : "dark"};
    }
    :is(${selectors}) :is(button,input,select,textarea,[tabindex]):focus-visible {
        outline:2px solid var(--sp-accent); outline-offset:-2px;
    }`;
    const shared = `${roots(page)}
    body :is(.sz-gp-float,.sz-gp-menu) {
        --fg-color:var(--sp-text); --p-text-muted-color:var(--sp-muted);
        --border-color:var(--sp-line); --content-hover-bg:var(--sp-hover);
        --comfy-menu-bg:var(--sp-panel); font-family:var(--sp-font);
        border-radius:var(--sp-radius); box-shadow:var(--sp-shadow)
    }
    .sz-gp-float .sz-gp-bar {background:var(--sp-bar)}
    .ay-wrap .ay-btn, .ay-away button {border-radius:var(--sp-radius);font-family:var(--sp-font)}
    .ay-wrap .ay-btn:not(.ay-on,.ay-send,.ay-stop):hover {background:var(--sp-hover)}
    .ay-wrap .ay-user {border-color:color-mix(in srgb,var(--sp-accent) 32%,transparent)}
    .ay-wrap .ay-input:focus, .ay-wrap .ay-modelbar .ay-combo:focus-within {border-color:var(--sp-accent)}
    .ay-wrap .ay-offline-panel {background:color-mix(in srgb,var(--sp-bg) 88%,transparent)}
    .ay-wrap :is(.ay-cmenu,.ay-pop), body .ay-combo-list,
    .ayc-overlay .ayc-card, .ayt-overlay .ayt-card {
        border-radius:var(--sp-radius);box-shadow:var(--sp-shadow);font-family:var(--sp-font)
    }`;
    const workspace = `${roots(viewer)}
    .panel-titlebar, .space-menubar, .previz-menu, .thumb-ctx-menu, .edit-dialog, .agenty-tag-dialog form {
        font-family:var(--sp-font); color:var(--sp-text)
    }
    .panel-titlebar .pt-tab {color:var(--sp-muted)}
    .panel-titlebar .pt-tab.on, .panel-titlebar .pt-tab:hover {color:var(--sp-text);background:var(--sp-button)}
    .space-menubar {background:var(--sp-bar);border-color:var(--sp-line)}
    .agent-chat-panel > .agent-chat-body {background:var(--sp-bg)}
    .agent-chat-body > .agent-chat-note {color:var(--sp-muted)}
    .previz-menu, .thumb-ctx-menu, .edit-dialog, .agenty-tag-dialog form, .paint-dlg {
        border-color:var(--sp-line);border-radius:var(--sp-radius);box-shadow:var(--sp-shadow)
    }
    .previz-menu, .thumb-ctx-menu, .edit-dialog, .agenty-tag-dialog form {background:var(--sp-panel)}
    .previz-menu .previz-menu-head, .edit-dialog .edit-dialog-sub,
    .previz-menu .previz-menu-item[data-key]::after {color:var(--sp-muted)}
    .previz-menu .previz-menu-item:not(.cur), .edit-dialog .edit-dialog-title {color:var(--sp-text)}
    .previz-menu .previz-menu-item:not(:disabled,.off):hover,
    .thumb-ctx-menu .thumb-ctx-item:not(.disabled):hover {background:var(--sp-soft);color:var(--sp-text)}
    .previz-menu .previz-menu-sep, .thumb-ctx-menu .thumb-ctx-sep {background:var(--sp-line)}
    :is(.edit-dialog,.agenty-tag-dialog) :is(select,textarea,input:not([type=color],[type=checkbox],[type=range])) {
        background:var(--sp-bg);color:var(--sp-text);border-color:var(--sp-line);border-radius:4px
    }`;
    return {shared, workspace};
}

function actionInk(hex) {
    const linear = hex.slice(1).match(/../g).map(pair => {
        const c = parseInt(pair, 16) / 255;
        return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
    });
    return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2] > .179 ? "#000" : "#fff";
}

/** The CSS for the colours: {edit, chrome, shared}. `values` maps a THEME key (or its
 *  setting id) to a colour; one missing or not a colour is its default. */
export function themeCss(values) {
    const out = { edit: "", chrome: "" };
    const v = {};
    for (const t of THEME) v[t.key] = cleanColor(pick(values, t)) || "#" + t.def;
    for (const t of THEME) {
        for (const [s, d] of t.rules(v[t.key], v)) out[t.group] += `${s} { ${d}; }\n`;
    }
    out.chrome += `.shader-dock { ${shaderPalette(v)} }\n`;
    const {shared, workspace} = spacesCss(v);
    out.shared = shared;
    out.chrome += shared + workspace;
    return out;
}

/** The stylesheet's own orange, as the browser spells it in a rule. */
export const BASE_ACCENT = "ff6600";
const ACCENT_RE = /rgba?\(255, 102, 0(?:, ([\d.]+))?\)/g;

/** A declaration's value with the stylesheet's orange made `accent` ("#rrggbb"). */
export function swapAccent(value, accent) {
    const n = parseInt(accent.slice(1), 16);
    const rgb = `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
    return String(value).replace(ACCENT_RE, (m, a) => (a === undefined ? `rgb(${rgb})` : `rgba(${rgb}, ${a})`));
}

/** Same-selector rules for every declaration of these style rules that uses the
 *  stylesheet's orange: the accent reaches the many places that have it (the lit
 *  buttons of the bar, Paint's sliders, ...) without a table of them. Rules
 *  inside @media and the like are left alone. */
export function accentRules(rules, accent) {
    let out = "";
    for (const rule of rules || []) {
        if (!rule || !rule.selectorText || !rule.style) continue;
        const decls = [];
        for (let i = 0; i < rule.style.length; i++) {
            const prop = rule.style[i];
            const v = rule.style.getPropertyValue(prop);
            ACCENT_RE.lastIndex = 0;
            if (!ACCENT_RE.test(v)) continue;
            const imp = rule.style.getPropertyPriority(prop) ? " !important" : "";
            decls.push(`${prop}: ${swapAccent(v, accent)}${imp}`);
        }
        if (decls.length) out += `${rule.selectorText} { ${decls.join("; ")}; }\n`;
    }
    return out;
}

/** The panel side: two <style>s after the stylesheet, refreshed on a change.
 *  readComfy supplies the host accent or the full palette. onFollow keeps
 *  editable colour rows aligned with the rendered colours. */
export function makeThemeMixin(readPref, readComfy = () => null, onFollow = () => {}) {
    return {
        /** The colours to use now, by key. */
        _themeValues() {
            const preset = readPref(THEME_PRESET_ID) ?? DEFAULT_PRESET;
            // Resolve a named preset as a unit, even if the user's store
            // omitted individual rows that matched a previous default.
            let palette = PRESETS[preset]?.values;
            if (preset === COMFY || isSkin(preset)) {
                this._themeWatchComfy();
                const host = readComfy();
                if (preset === COMFY) palette = host;
                else if (host?.accent) palette = { ...palette, accent: host.accent };
            }
            if (palette) {
                onFollow(palette);
                return palette;
            }
            const values = {};
            for (const t of THEME) values[t.key] = readPref(t.id);
            return values;
        },

        _themeApply() {
            const root = this.shadowRoot;
            if (!root) return;
            const values = this._themeValues();
            const css = themeCss(values);
            const accent = cleanColor(values.accent) || "#" + BASE_ACCENT;
            if (accent !== "#" + BASE_ACCENT) {
                for (const sheet of root.styleSheets || []) {
                    const own = sheet.ownerNode;
                    if (own && own.dataset && own.dataset.ivTheme) continue;
                    let rules = null;
                    try { rules = sheet.cssRules; } catch (e) { continue; }
                    // Before the theme's own, which say the same for the parts they name.
                    css.chrome = accentRules(rules, accent) + css.chrome;
                }
            }
            // Never install the Viewer's generic button/select rules in the main page.
            const doc = this.ownerDocument;
            if (doc?.head) {
                let style = doc.getElementById("spaces-shared-theme");
                if (!style) {
                    style = doc.createElement("style");
                    style.id = "spaces-shared-theme";
                    doc.head.appendChild(style);
                }
                if (style.textContent !== css.shared) style.textContent = css.shared;
            }
            this._themeCss = css;
            this._themeWindow = cleanColor(values.window) || "#" + THEME[0].def;
            for (const host of this._themeHosts()) {
                for (const g of ["edit", "chrome"]) {
                    let el = host.querySelector(`style[data-iv-theme="${g}"]`);
                    if (!el) {
                        el = (host.ownerDocument || host).createElement("style");
                        el.dataset.ivTheme = g;
                    }
                    // Always last, so it comes after any style a feature appended meanwhile.
                    host.appendChild(el);
                    if (el.textContent !== css[g]) el.textContent = css[g];
                }
            }
            const pop = this._themePopoutDoc();
            // The popped-out window's body is what :host is in the page.
            if (pop && pop.body) pop.body.style.backgroundColor = this._themeWindow;
            this._themeSync();
        },

        /** Where the two styles go: the shadow root, and while the viewer is popped
         *  out the other window's <head> - the styles were copied there when it was
         *  undocked, so a change made later reaches it only by being written there too. */
        _themeHosts() {
            const out = [this.shadowRoot];
            const pop = this._themePopoutDoc();
            if (pop && pop.head) out.push(pop.head);
            for (const group of new Set(this.panelWindows?.values())) {
                if (!group.win.closed) out.push(group.container.getRootNode());
            }
            return out;
        },

        _themePopoutDoc() {
            const w = this.popoutWindow;
            try {
                if (!w || w.closed || !this.container || this.container.ownerDocument !== w.document) return null;
                return w.document;
            } catch (e) { return null; }
        },

        /** ComfyUI's palette is watched while the preset follows it: <html>'s inline
         *  style (the variables), its class and data-theme, and <head>'s styles. */
        _themeWatchComfy() {
            if (this._themeComfyObs) return;
            const doc = this.ownerDocument || (typeof document !== "undefined" ? document : null);
            const MO = doc && doc.defaultView && doc.defaultView.MutationObserver;
            if (!MO) return;
            let timer = null;
            const fire = () => {
                timer = null;
                const preset = readPref(THEME_PRESET_ID);
                if (preset !== COMFY && !isSkin(preset)) return;
                const c = readComfy();
                const sig = c ? JSON.stringify(c) : "";
                if (sig === this._themeComfySig) return;
                this._themeComfySig = sig;
                this._themeApply();
            };
            const obs = new MO(() => { if (!timer) timer = setTimeout(fire, 30); });
            obs.observe(doc.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-theme"] });
            if (doc.head) obs.observe(doc.head, { childList: true });
            this._themeComfyObs = obs;
            const c = readComfy();
            this._themeComfySig = c ? JSON.stringify(c) : "";
        },

        /** The viewer's colours are on everywhere, or only while a cut's tab is up. */
        //  `onEdit`: whether a cut's tab is (about to be) up; left out, the tab that is up says.
        _themeSync(onEdit) {
            if (onEdit !== undefined) this._themeOnEdit = !!onEdit;
            if (!this.shadowRoot) return;
            const everywhere = readPref(THEME_SCOPE_ID) === "all";
            const edit = onEdit !== undefined ? !!onEdit
                : this._themeOnEdit !== undefined ? this._themeOnEdit
                : !!(this.isEditTab && this.isEditTab(this.activeTab));
            const on = everywhere || edit;
            const shared = this.ownerDocument?.getElementById("spaces-shared-theme");
            if (shared) shared.media = everywhere ? "all" : "not all";
            const preset = readPref(THEME_PRESET_ID) ?? DEFAULT_PRESET;
            const skin = on && isSkin(preset) ? preset : "";
            for (const host of this._themeHosts()) {
                // In a full popout the styles live in head, the container in body.
                const container = host.querySelector(".panel-container") || this.container;
                if (container) container.dataset.skin = skin;
                const el = host.querySelector('style[data-iv-theme="chrome"]');
                if (el) el.media = on ? "all" : "not all";
            }
        },
    };
}
