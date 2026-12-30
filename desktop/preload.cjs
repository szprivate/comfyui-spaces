const {contextBridge, ipcRenderer} = require('electron');
// Available only in the bundled launcher's isolated local window.
contextBridge.exposeInMainWorld('launcher', {
    start: config => ipcRenderer.send('launch', config),
    log: () => ipcRenderer.send('log'),
    ready: callback => ipcRenderer.on('state', (_, state) => callback(state))
});
