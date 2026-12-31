// The engine form is local and privileged. The other pages belong to the live
// workspace. Attach its same-origin popup below the launcher navigation without
// sharing the launcher's preload, filesystem access or a second ComfyUI session.
const pages = new Set(['engine','workspace','agent','hotkeys']);

function preferences(getLauncher, getWorkspace, WebContentsView, guard) {
    let pane, page = 'engine';
    function resize() {
        if (!pane) return;
        const [width,height] = getLauncher().getContentSize();
        pane.setBounds({x:0,y:72,width,height:Math.max(1,height-72)});
    }
    function close() {
        page = 'engine';
        const old = pane;
        pane = null;
        if (old && !old.webContents.isDestroyed()) old.webContents.close();
    }
    function select(next) {
        const launcher = getLauncher(), workspace = getWorkspace();
        if (!launcher || !pages.has(next)) return;
        page = next;
        const live = page !== 'engine';
        pane?.setVisible(live);
        if (live && workspace) {
            workspace.webContents.send('show-preferences',page);
            pane?.webContents.focus();
        }
    }
    function open(win, {frameName,url}) {
        if (frameName !== 'spaces-preferences') return null;
        const launcher = getLauncher();
        if (win !== getWorkspace() || url !== 'about:blank' || !launcher || pane || page === 'engine')
            return {action:'deny'};
        return {action:'allow',createWindow(options) {
            // Pass the supplied webContents through so the opener owns its DOM.
            const view = new WebContentsView(options);
            const wc = view.webContents;
            wc.on('will-navigate',e=>e.preventDefault());
            guard(view,new URL(win.webContents.getURL()).origin,true);
            wc.once('destroyed',()=>{
                if (pane === view) pane = null;
                if (!launcher.isDestroyed()) launcher.contentView.removeChildView(view);
            });
            pane = view;
            launcher.contentView.addChildView(view);
            resize();
            wc.focus();
            return wc;
        }};
    }
    return {resize,close,select,open};
}
module.exports = {preferences};
