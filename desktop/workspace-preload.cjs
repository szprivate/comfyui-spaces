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

// Replace just the startup artwork before the first paint. ComfyUI owns the
// loader's lifetime, including redirects to sign-in and startup errors.
if (process.isMainFrame) {
    function brandLoader() {
        const artwork = document.querySelector('#splash-loader > svg');
        if (!artwork) return;
        observer.disconnect();
        const loader = artwork.parentElement;
        const splash = document.createElement('div');
        splash.className = 'spaces-startup';
        const style = document.createElement('style');
        style.textContent = ipcRenderer.sendSync('splash-style');
        const name = document.createElement('strong');
        name.className = 'spaces-wordmark';
        const beta = document.createElement('small');
        beta.textContent = '(beta)';
        name.append('Spaces ',beta);
        splash.append(style,name);
        loader.setAttribute('aria-label','Loading Spaces (beta)');
        artwork.replaceWith(splash);
    }
    const observer = new MutationObserver(brandLoader);
    observer.observe(document,{subtree:true,childList:true});
    document.addEventListener('DOMContentLoaded',() => observer.disconnect(),{once:true});
    brandLoader();
}
