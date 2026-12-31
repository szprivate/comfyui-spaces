// The ComfyUI router can rewrite the URL before extensions finish loading.
// Keep desktop mode independent of the query string. Expose no launcher IPC.
const {contextBridge,ipcRenderer} = require('electron');
if (process.isMainFrame) contextBridge.exposeInMainWorld('spacesDesktopHost', true);

if (process.isMainFrame) {
    contextBridge.exposeInMainWorld('spacesPreferences', {
        open: page => ipcRenderer.send('settings-page',page),
        listen: fn => { ipcRenderer.on('show-preferences',(_,page)=>fn(page)); },
    });
    const context = ipcRenderer.sendSync('ayon-context');
    if (context) contextBridge.exposeInMainWorld('spacesAyon', {
        context, menu: () => ipcRenderer.send('ayon-menu'),
    });
}
