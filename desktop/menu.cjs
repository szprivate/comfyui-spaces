// The workspace owns the visible editing and view menus. On macOS, Cocoa
// still needs the native responder-chain roles for text fields and shortcuts.
function installMenu({Menu, app, BrowserWindow}, settings, platform = process.platform) {
    if (platform === 'darwin') {
        const shortcuts = ['undo','redo','cut','copy','paste','pasteAndMatchStyle','selectAll',
            'hide','hideOthers','minimize'].map(role => ({
            role, visible:false, acceleratorWorksWhenHidden:true
        }));
        Menu.setApplicationMenu(Menu.buildFromTemplate([{
            label:app.getName(),
            submenu:[
                {label:'Engine settings…',accelerator:'Cmd+,',click:settings},
                {type:'separator'},
                {role:'close',label:'Close Window'},
                {role:'quit'},
                ...shortcuts
            ]
        }]));
        return;
    }

    // Removing the menu also removes its accelerators. Handle only foreground
    // input, including a settings page hosted in a WebContentsView.
    Menu.setApplicationMenu(null);
    app.on('web-contents-created', (_, contents) => {
        contents.on('before-input-event', (event, input) => {
            if (input.type !== 'keyDown' || !input.control || input.alt || input.shift ||
                input.meta || input.isComposing || input.isAutoRepeat) return;
            const key = input.key.toLowerCase();
            if (key !== ',' && key !== 'w' && !(platform === 'linux' && key === 'q')) return;
            const win = BrowserWindow.getFocusedWindow();
            if (!win || !contents.isFocused()) return;
            event.preventDefault();
            if (key === ',') settings();
            else if (key === 'w') win.close();
            else app.quit();
        });
    });
}

module.exports = {installMenu};
