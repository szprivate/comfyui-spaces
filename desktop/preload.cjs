const {contextBridge, ipcRenderer} = require('electron');
// Available only in the bundled launcher's isolated local window.
contextBridge.exposeInMainWorld('launcher', {
    onPage: callback => ipcRenderer.on('settings-page',(_,page)=>callback(page)),
    select: page => ipcRenderer.send('settings-page',page),
    openKeyPage: key => ipcRenderer.invoke('agent-key-page',key),
    catalog: profile => ipcRenderer.invoke('agent-catalog',profile),
    openInstalled: () => ipcRenderer.send('open-installed'),
    options: () => ipcRenderer.invoke('setup-options'),
    install: options => ipcRenderer.invoke('install-build',options),
    cancel: () => ipcRenderer.send('cancel-install'),
    progress: callback => ipcRenderer.on('install-progress',(_,value) => callback(value)),
    removeBuild: name => ipcRenderer.invoke('remove-build',name),
    scan: choose => ipcRenderer.invoke('scan-builds',choose),
    chooseFolder: current => ipcRenderer.invoke('choose-folder', current),
    start: config => ipcRenderer.send('launch', config),
    log: () => ipcRenderer.send('log'),
    ready: callback => ipcRenderer.on('state', (_, state) => callback(state))
});
