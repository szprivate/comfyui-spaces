const {contextBridge, ipcRenderer} = require('electron');
// Available only in the bundled launcher's isolated local window.
contextBridge.exposeInMainWorld('launcher', {
    scan: choose => ipcRenderer.invoke('scan-builds',choose),
    chooseFolder: current => ipcRenderer.invoke('choose-folder', current),
    start: config => ipcRenderer.send('launch', config),
    log: () => ipcRenderer.send('log'),
    ready: callback => ipcRenderer.on('state', (_, state) => callback(state))
});
