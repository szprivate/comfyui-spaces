// The ComfyUI router can rewrite the URL before extensions finish loading.
// Keep desktop mode independent of the query string. Expose no launcher IPC.
const {contextBridge} = require('electron');
if (process.isMainFrame) contextBridge.exposeInMainWorld('spacesDesktopHost', true);
