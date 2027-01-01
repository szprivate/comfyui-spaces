// ComfyUI owns one Vue application, LiteGraph canvas and workflow. Move that
// exact DOM tree between documents, keeping it outside the Spaces shadow DOM.
const selector = "body > #vue-app, body > #app";
const styles = 'style,link[rel="stylesheet"]';

// A panel popup starts as about:blank. Mirror the frontend's styles, including
// lazy-loaded stylesheets and theme changes, only while it hosts the graph.
function shareStyles(doc) {
    const copies = new Map();
    const update = () => {
        const source = [...document.head.querySelectorAll(styles)];
        for (const [node,copy] of copies) {
            if (source.includes(node)) continue;
            copy.remove();
            copies.delete(node);
        }
        let next = null;
        for (const node of source.reverse()) {
            let copy = copies.get(node);
            if (!copy) {
                copy = node.cloneNode(true);
                if (node.href) copy.href = node.href;
                copies.set(node,copy);
            } else if (node.tagName === "STYLE" && copy.textContent !== node.textContent) {
                copy.textContent = node.textContent;
            }
            if (!copy.isConnected || copy.nextSibling !== next) doc.head.insertBefore(copy,next);
            next = copy;
        }
    };
    const theme = () => {
        doc.documentElement.className = document.documentElement.className;
        doc.documentElement.style.cssText = document.documentElement.style.cssText;
        doc.body.className = document.body.className;
    };
    const sheetWatch = new MutationObserver(update);
    sheetWatch.observe(document.head,{childList:true,subtree:true,characterData:true});
    const themeWatch = new MutationObserver(theme);
    for (const node of [document.documentElement, document.body])
        themeWatch.observe(node,{attributes:true,attributeFilter:["class","style"]});
    update();
    theme();
    return () => {
        sheetWatch.disconnect();
        themeWatch.disconnect();
        for (const copy of copies.values()) copy.remove();
        doc.documentElement.className = doc.documentElement.style.cssText = doc.body.className = "";
    };
}

function detach(root, doc) {
    // ComfyUI auth and Agent integrations look up the Pinia stores by mount id.
    const marker = document.createElement("div");
    marker.hidden = true;
    marker.id = root.id;
    marker.dataset.graphHost = "detached";
    marker.__vue_app__ = root.__vue_app__;
    root.before(marker);
    const release = shareStyles(doc);
    doc.body.append(root);

    // Vue teleports and LiteGraph menus can be created on the original body
    // even after the canvas changes documents. Leave Spaces dialogs alone.
    const portals = new Set();
    function transfer(el) {
        if (el.parentNode !== document.body ||
            !el.matches?.('.comfy-modal,.litecontextmenu,.graphdialog,.z-overlay,[data-reka-popper-content-wrapper],[data-pc-name],.p-dialog-mask,.p-overlay,.p-popover')) return;
        portals.add(el);
        doc.body.append(el);
    }
    const observer = new MutationObserver(records => {
        for (const el of portals) if (!el.isConnected) portals.delete(el);
        for (const rec of records) for (const el of rec.addedNodes) transfer(el);
    });
    observer.observe(document.body,{childList:true});
    for (const el of [...document.body.children]) transfer(el);

    // LiteGraph emits changes on its canvas, but ComfyUI listens on the
    // original document for undo tracking, node search and global shortcuts.
    const listeners = new AbortController();
    const on = (name,fn,capture=false) => doc.addEventListener(name,fn,{capture,signal:listeners.signal});
    on("litegraph:canvas",e => {
        marker.dispatchEvent(new CustomEvent(e.type,{bubbles:true,detail:e.detail}));
    });
    const inGraph = el => root.contains(el) || [...portals].some(p => p.contains(el));
    on("mousemove",e => {
        if (root.contains(e.target)) window.dispatchEvent(new MouseEvent(e.type,e));
    });
    function dismissMenus() {
        const menus = [...portals].filter(el => el.matches("[data-reka-popper-content-wrapper]") &&
            el.querySelector('[role="menu"]'));
        if (!menus.length) return;
        marker.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
        // Vue removes teleports from the original body's anchor range. A
        // wrapper we adopted can survive that removal in the popup.
        for (const menu of menus) {
            menu.remove();
            portals.delete(menu);
        }
    }
    on("click",e => {
        if (e.target.closest?.('[role="menuitem"]:not([aria-haspopup]):not([aria-disabled="true"])'))
            queueMicrotask(dismissMenus);
    });
    // ComfyUI checks instanceof MouseEvent to anchor the menu. A popup
    // pointer belongs to a different JS realm. Translate only context clicks.
    for (const type of ["pointerdown","pointerup","contextmenu"]) on(type,e => {
        if (type === "pointerdown" && !e.target.closest?.('[role="menu"]')) dismissMenus();
        if (e.button !== 2 || e instanceof MouseEvent || !root.contains(e.target)) return;
        e.stopImmediatePropagation();
        if (!e.target.dispatchEvent(new PointerEvent(type,e))) e.preventDefault();
    },true);
    on("keydown",e => {
        if (e.key !== "Escape" || e.isComposing) return;
        dismissMenus();
        if (inGraph(e.target) || doc.querySelector('[role="dialog"],[role="menu"]'))
            marker.dispatchEvent(new KeyboardEvent(e.type,e));
    },true);
    for (const type of ["keydown","keyup"]) on(type,e => {
        if (e.key === "Escape" || e.isComposing || e.defaultPrevented) return;
        if (e.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
        if (e.target !== doc.body && !inGraph(e.target)) return;
        if (!marker.dispatchEvent(new KeyboardEvent(type,e))) e.preventDefault();
    });
    return () => {
        listeners.abort();
        dismissMenus();
        observer.disconnect();
        marker.replaceWith(root);
        for (const el of portals) if (el.parentNode === doc.body) document.body.append(el);
        release();
    };
}

export function graphHost(owner,slot) {
    let root, release, last, frame, win;
    const align = () => {
        if (!owner.isConnected) { release?.(); return; }
        frame = win.requestAnimationFrame(align);
        if (!root?.isConnected) root = document.querySelector(selector);
        if (!root) return;
        if (win !== window && !release) release = detach(root,win.document);
        const r = owner.graphOpen && slot.getBoundingClientRect();
        const key = r.width && r.height ? [r.x,r.y,r.width,r.height].join(",") : "";
        if (key === last) return;
        last = key;
        // ComfyUI explicitly sets visibility:visible on tab close buttons
        // while Shift is down. Hide the whole layer and disable hit testing
        // without unmounting Vue or changing the canvas dimensions.
        root.inert = !key;
        if (!key) {
            root.style.opacity = "0";
            root.style.visibility = "hidden";
            root.style.pointerEvents = "none";
            return;
        }
        Object.assign(root.style, {left:r.x+"px", top:r.y+"px", width:r.width+"px", height:r.height+"px",
            visibility:"visible", opacity:"1", pointerEvents:"auto"});
        window.dispatchEvent(new Event("resize"));
    };
    // Dock changes are synchronous, including pagehide when a popup closes.
    // Reclaim the graph before that document is destroyed.
    return destination => {
        if (destination === win) return;
        win?.cancelAnimationFrame(frame);
        release?.();
        release = null;
        win = destination;
        last = null;
        frame = win.requestAnimationFrame(align);
    };
}
