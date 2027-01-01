const {app, BrowserWindow, WebContentsView, ipcMain, Menu, shell, dialog, screen} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {Engine, config, folders, folderArguments, command} = require('./engine.cjs');

const {removeBuild} = require('./remove-build.cjs');
const {installLogWindow} = require('./log.cjs');
const {discover,register,isExtension,checkout,interpreter} = require('./builds.cjs');
const {installBuild,targets} = require('./installer.cjs');
const {installApplication,locations,sourceRevision,installedRevision} = require('./application.cjs');
const agentSetup = require('./agent-setup.cjs');
const mcpClients = require('./mcp-clients.cjs');
const {prepare} = require('./prepare.cjs');
const {allowedPopup} = require('./windows.cjs');
const {AyonSession,actions} = require('./ayon.cjs');
const ayon = process.env.SPACES_AYON_SESSION ? new AyonSession(process.env.SPACES_AYON_SESSION) : null;
delete process.env.SPACES_AYON_SESSION;
const ayonWindows = new WeakSet();
const title = 'Spaces';
app.setName(title);
process.title = title;
const installations = new Map();
const dismissed = new Set();
// Keep existing browser sessions, settings and build profiles after the rename.
// Use the package ID on fresh installs to avoid other apps named Spaces.
if (!app.commandLine.hasSwitch('user-data-dir')) {
    const previous = path.join(app.getPath('appData'),'ComfyUI Spaces');
    const directory = fs.existsSync(previous) ? previous : path.join(app.getPath('appData'),'comfyui-spaces-desktop');
    fs.mkdirSync(directory,{recursive:true});
    app.setPath('userData',directory);
    app.setPath('sessionData',directory);
}
const data = app.getPath('userData');
const target = locations(app.getPath('home'),data);
const installingApp = process.argv.includes('--install') && checkout !== target.code && !isExtension;
const privateNode = path.join(checkout,'.spaces-tools','node-v24.24.0',process.platform === 'win32' ? '' : 'bin');
if (fs.existsSync(privateNode)) process.env.PATH = privateNode + path.delimiter + (process.env.PATH || '');
const file = path.join(data, 'engine.json');
const engine = new Engine(path.join(app.getPath('userData'), 'engine.log'));
let launcher, workspace, installation, task, settings, quitting = false, bounds;
const prefs = require('./preferences.cjs').preferences(()=>launcher,()=>workspace,WebContentsView,guard);
const secure = {sandbox:true, contextIsolation:true, nodeIntegration:false, webSecurity:true};
const log = installLogWindow(engine, () => settings.installation, secure);
if (!app.requestSingleInstanceLock()) {
    if (installingApp) dialog.showErrorBox('Quit Spaces before updating','Save your work, quit Spaces completely, then run the installer again.');
    else if (ayon) dialog.showErrorBox('Spaces is already open','Close Spaces before launching a new AYON task.');
    app.quit();
}
app.on('second-instance', () => (launcher || workspace)?.focus());
function save(remember = true) {
    const {local, port, ...active} = settings;
    if (remember) installations.set(active.installation,active);
    const selected = installations.size ? active : {};
    fs.writeFileSync(file, JSON.stringify({...selected,installations:[...installations.values()],dismissed:[...dismissed],bounds}, null, 2), {mode:0o600});
}
function status(text, error = false, edit = false) {
    launcher?.webContents.send('state', {text, error, edit, settings, installations:[...installations.values()], log:engine.log});
}
async function scan(roots,manual = false) {
    const builds = await discover({roots,appData:roots ? undefined : app.getPath('appData')});
    if (manual) for (const b of builds) dismissed.delete(b.root);
    const added = register(installations,builds.filter(b=>!dismissed.has(b.root)),config);
    if (added.length && added.length === installations.size) settings = added[0];
    if (added.length) save();
    return added.length;
}
function showLauncher(edit = false, page = 'engine') {
    if (launcher) {
        launcher.focus();
        launcher.webContents.send('settings-page',page);
        return;
    }
    launcher = new BrowserWindow({title,width:1060,height:800,minWidth:470,minHeight:520,backgroundColor:'#151619',
        webPreferences:{...secure,preload:path.join(__dirname,'preload.cjs')}});
    launcher.removeMenu();
    launcher.on('resize',prefs.resize);
    launcher.on('closed',prefs.close);
    launcher.webContents.on('will-navigate', e => e.preventDefault());
    launcher.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    launcher.on('closed', () => {
        installation?.abort();
        launcher = null;
        task?.abort();
        if (!workspace) app.quit();
    });
    launcher.loadFile(path.join(__dirname,'index.html')).then(() => {
        if (edit) status(installations.size ? 'Choose a ComfyUI build' : 'Install a new build or scan a folder to find an existing one.', false, true);
        else launch(settings);
        if (edit) launcher?.webContents.send('settings-page',page);
    });
}
function guard(win, origin, child = false) {
    const allowed = url => child ? allowedPopup(url,origin)
        : url === 'about:blank' || new URL(url).origin === origin;
    win.webContents.on('will-navigate', (event,url) => { if (!allowed(url)) event.preventDefault(); });
    win.webContents.on('will-redirect', (event,url) => { if (!allowed(url)) event.preventDefault(); });
    // Preserve window.opener for OAuth postMessage and same-origin panels.
    // Never propagate the workspace preload to a provider's window.
    win.webContents.setWindowOpenHandler(details => prefs.open(win,details) || (allowedPopup(details.url,origin)
        ? {action:'allow', overrideBrowserWindowOptions:{autoHideMenuBar:true,webPreferences:{...secure}}}
        : {action:'deny'}));
    // The graph and other live panels still use the workspace's animation
    // loop when displayed on another monitor, even if the workspace is hidden.
    let panels = 0;
    win.webContents.on('did-create-window', (popup, details) => {
        guard(popup,origin,true);
        if (child || details.url !== 'about:blank') return;
        if (++panels === 1) win.webContents.setBackgroundThrottling(false);
        popup.once('closed', () => {
            if (--panels === 0 && !win.isDestroyed()) win.webContents.setBackgroundThrottling(true);
        });
    });
}
let agentChild;
async function startAgent(address) {
    const headers = {Origin:new URL(address).origin};
    const options = {headers,redirect:'error',signal:AbortSignal.timeout(10000)};
    const info = await (await fetch(address + '/api/agent/host_info', options)).json();
    const port = Number(info.agent_server_port) || 5000;
    if (Number.isInteger(port) && port > 0 && port <= 65535) {
        const health = await fetch('http://127.0.0.1:' + port + '/agentY/health', {
            redirect:'error',signal:AbortSignal.timeout(1500)
        }).catch(() => null);
        const body = health?.ok && await health.json().catch(() => null);
        if (body?.status === 'ok' && typeof body.pipeline === 'boolean') return;
    }
    if (fs.existsSync(agentSetup.python) && (!info.root || path.resolve(info.root) === agentSetup.root)) {
        if (agentChild) return;
        const fd = fs.openSync(path.join(data,'agent.log'),'a',0o600);
        try {
            const child = agentChild = require('node:child_process').spawn(agentSetup.python,
                ['-u','-m','src.agenty_ui_server'],{cwd:agentSetup.root,windowsHide:true,
                    env:{...process.env,AGENTY_COMFYUI_URL:address},stdio:['ignore',fd,fd]});
            child.once('error',e=>dialog.showErrorBox('Agent could not start',e.message));
            child.once('close',code=>{
                agentChild = null;
                if (code && !quitting) dialog.showErrorBox('Agent stopped','See '+path.join(data,'agent.log'));
            });
        } finally { fs.closeSync(fd); }
        return;
    }
    const result = await fetch(address + '/api/agent/start_host', {...options,method:'POST'});
    if (!result.ok) {
        const message = await result.json().catch(() => ({}));
        throw Error(message.error || 'HTTP ' + result.status);
    }
}
// A healthy server can be running the regular Spaces extension. Check the
// rendered control too, including after reloads and frontend redirects.
const graphSelector = `document.querySelector('comfyui-image-viewer-panel')?.shadowRoot?.querySelector('.ws-comfyGraph')`;
async function checkGraph(win, address, toggle = false) {
    if (win.isDestroyed()) return;
    const available = await win.webContents.executeJavaScript(toggle
        ? `(() => { const b = ${graphSelector}; b?.click(); return !!b; })()`
        : `new Promise(resolve => {
            const until = Date.now() + 60000;
            function check() {
                if (${graphSelector}) return resolve(true);
                const root = document.querySelector('comfyui-image-viewer-panel')?.shadowRoot;
                if (root?.querySelector('.ws-rail .ws-history') || Date.now() >= until) return resolve(false);
                setTimeout(check, 250);
            }
            check();
        })`).catch(() => null);
    if (available !== false || win.isDestroyed() || win !== workspace) return;
    const {response} = await dialog.showMessageBox(win, {
        type:'warning', message:'ComfyUI Graph is missing from this workspace',
        detail:address + ' did not load the desktop Graph control. Check the selected build and engine log. If a separate ComfyUI server is running, stop it and start the build from Spaces. Remote servers need the standalone extension.',
        buttons:['Keep workspace open','Engine settings…','Reload without cache'], defaultId:0, cancelId:0
    });
    if (response === 1) showLauncher(true);
    if (response === 2 && !win.isDestroyed()) win.webContents.reloadIgnoringCache();
}
async function launch(input) {
    if (installation) return;
    task?.abort();
    task = new AbortController();
    const {signal} = task;
    let next;
    try {
        const c = config(input);
        if (ayon && !c.local) throw Error('Select a local ComfyUI build for AYON. The Loader needs local asset paths.');
        c.lastUsed = installations.get(c.installation)?.lastUsed;
        if (c.local && c.autoStart && c.root && !c.python) c.python = interpreter(c.root);
        if (engine.child && ['address','root','python','args',...Object.keys(folders)].some(k => JSON.stringify(settings[k]) !== JSON.stringify(c[k]))) {
            if (ayon) throw Error('To switch engines, quit Spaces, choose the build in Spaces Desktop and launch again through AYON.');
            if (c.local && c.autoStart && !c.reuse) command(c);
            else if (c.local && c.autoStart) folderArguments(c);
            const {response} = await dialog.showMessageBox(launcher, {
                type:'question', message:'Restart Spaces to switch engines?',
                detail:'Save your work first. Restart closes the workspace and stops the current local ComfyUI process, including any running jobs.',
                buttons:['Cancel','Save and restart'],defaultId:0,cancelId:0
            });
            if (response !== 1) return;
            settings = c;
            save();
            engine.stop();
            const args = process.argv.slice(1).filter(a => !['--settings','--install','--setup-build','--resume-build'].includes(a));
            app.relaunch({args:[...args,'--resume-build']});
            app.quit();
            return;
        }
        const foldersChanged = Object.keys(folders).some(key => settings[key] !== c[key]);
        if (foldersChanged) folderArguments(c);
        settings = c;
        save();
        const {startedNow} = await engine.connect(c,status,signal,cmd =>
            prepare(cmd,c,data,engine.log,status,signal,async ({python},agent) => {
                const {response} = await dialog.showMessageBox(launcher,{
                    type:'question', message:'Set up Spaces for ' + c.installation + '?',
                    detail:'Install required packages into this build’s Python environment?\n' + python +
                        (agent ? '\nThe Agent uses a separate environment in Spaces.' : '') +
                        '\nSpaces stays outside the ComfyUI folder.',
                    buttons:['Cancel','Install and launch'],defaultId:1,cancelId:0
                });
                return response === 1;
            }));
        signal.throwIfAborted();
        if (foldersChanged && !startedNow) {
            await dialog.showMessageBox(launcher, {
                type:'info', message:'Folders saved for the next local start',
                detail:'This server is already running. When your jobs finish, stop the local ComfyUI server and let Spaces start it again to apply these folders. Remote servers use their own settings.'
            });
            signal.throwIfAborted();
        }
        c.lastUsed = Date.now();
        save();
        status('Opening workspace…');
        if (c.agent && c.local) {
            startAgent(c.address)
                .catch(e => dialog.showErrorBox('Agent could not start', e.message));
        }
        if (workspace && new URL(workspace.webContents.getURL()).origin === new URL(c.address).origin &&
            workspace.webContents.getURL().startsWith(c.address + '/?')) {
            workspace.focus();
            launcher.close();
            return;
        }
        const visible = bounds?.width >= 400 && bounds.height >= 300 && screen.getAllDisplays().some(({workArea:r}) =>
            bounds.x >= r.x && bounds.x < r.x+r.width && bounds.y >= r.y && bounds.y < r.y+r.height);
        next = new BrowserWindow({title,width:1440,height:920,...(visible ? bounds : {}),show:false,
            backgroundColor:'#151619',webPreferences:{...secure,preload:path.join(__dirname,'workspace-preload.cjs')}});
        // Revalidate extension modules when switching branches at the same URL.
        next.webContents.session.webRequest.onBeforeSendHeaders({urls:['*://*/extensions/*','*://*/*/extensions/*']},
            (details, done) => {
                if (details.resourceType === 'script') details.requestHeaders['Cache-Control'] = 'no-cache';
                done({requestHeaders:details.requestHeaders});
            });
        next.on('page-title-updated', event => event.preventDefault());
        guard(next,new URL(c.address).origin);
        next.webContents.session.setPermissionRequestHandler((_wc,permission,done) => done(permission === 'fullscreen'));
        if (ayon) ayonWindows.add(next.webContents);
        await next.loadURL(c.address + '/?image_viewer_only=1&spaces_desktop=1');
        signal.throwIfAborted();
        const previous = workspace;
        workspace = next;
        const current = next;
        current.on('close', () => { if (workspace === current) { bounds=current.getNormalBounds(); save(); } });
        current.webContents.on('did-start-navigation', (_event,details) => {
            if (workspace === current && details.isMainFrame && !details.isSameDocument) prefs.close();
        });
        current.on('closed', () => { if (workspace === current) { prefs.close(); workspace=null; if (!launcher) app.quit(); } });
        current.webContents.on('did-finish-load', () => checkGraph(current,c.address));
        if (ayon) ayon.attach(current, reportAyonError);
        current.maximize();
        current.show();
        checkGraph(current,c.address);
        previous?.close();
        launcher.close();
    } catch (e) {
        if (next && next !== workspace && !next.isDestroyed()) next.destroy();
        if (!signal.aborted) status(e.message,true);
    }
}
function reportAyonError(error) {
    dialog.showErrorBox('AYON session unavailable',error.message + '\nRestart Spaces from the AYON Launcher.');
}
function ayonActions() {
    return actions.map(([name,label]) => ({label, enabled: !!workspace, click: () => {
        if (!workspace || !ayon?.started) return;
        try { ayon.action(name); } catch (error) { reportAyonError(error); }
    }}));
}
ipcMain.on('ayon-context', event => {
    event.returnValue = ayonWindows.has(event.sender) && event.senderFrame === event.sender.mainFrame
        ? ayon.context : null;
});
ipcMain.on('ayon-menu', event => {
    if (ayon && event.sender === workspace?.webContents && event.senderFrame === event.sender.mainFrame)
        Menu.buildFromTemplate(ayonActions()).popup({window: workspace});
});

ipcMain.handle('choose-folder', async (event, current) => {
    if (event.sender !== launcher?.webContents) return;
    const {canceled, filePaths} = await dialog.showOpenDialog(launcher, {
        properties:['openDirectory','createDirectory'],
        defaultPath:typeof current === 'string' && path.isAbsolute(current) ? current : undefined
    });
    if (!canceled) return filePaths[0];
});
ipcMain.handle('setup-options', async event => {
    if (event.sender !== launcher?.webContents) return;
    return {parent:path.join(app.getPath('home'),'ComfyUI-Installs'),devices:targets[process.platform],
        installed:installingApp ? await installedRevision(target) : null,
        revision:installingApp ? await sourceRevision() : '',
        clients:mcpClients.choices(), application:installingApp ? target.folder : null, wizard:process.argv.includes('--setup-build') || installingApp,
        node:process.env.SPACES_NODE_VERSION, first:!workspace && (process.argv.includes('--setup-build') || process.argv.includes('--install') || (!isExtension && !installations.size))};
});
ipcMain.on('cancel-install',event => {
    if (event.sender === launcher?.webContents) installation?.abort();
});
ipcMain.handle('agent-key-page', async (event,key) => {
    if (event.sender !== launcher?.webContents || !agentSetup.keyPages.has(key)) return;
    await shell.openExternal(agentSetup.keyPages.get(key));
});
ipcMain.handle('agent-catalog', async (event,profile) => {
    if (event.sender !== launcher?.webContents) return;
    return agentSetup.catalog(profile);
});
let installedBinary;
ipcMain.on('open-installed', event => {
    if (event.sender !== launcher?.webContents || !installedBinary || installation) return;
    app.relaunch({execPath:installedBinary,args:['--setup-build']});
    app.quit();
});
ipcMain.handle('install-build',async (event,options) => {
    if (event.sender !== launcher?.webContents || installation) return;
    installation = new AbortController();
    const {signal} = installation;
    const progress = (number,label) => event.sender.send('install-progress',{number,label});
    const write = chunk => {
        try { fs.appendFileSync(engine.log,chunk,{mode:0o600}); } catch { /* Log location unavailable. */ }
    };
    try {
        if (options.action === 'application') {
            if (!installingApp) throw Error('Start the installer from a checkout.');
            const selected = options.clients || [];
            installedBinary = await installApplication(target,{signal,shell,
                progress:(n,label)=>progress(selected.length ? Math.floor(n*0.7) : n,label)});
            const connections = selected.length ? await mcpClients.connect(selected,{
                source:target.code,data,signal,write,progress:(n,label)=>progress(70+Math.floor(n*0.3),label)
            }) : '';
            return {installed:true,connections};
        }
        if (options.action === 'clients') {
            const connections = await mcpClients.connect(options.clients,{source:checkout,data,signal,progress,write});
            return {connections};
        }
        if (options.action === 'agent') {
            return await agentSetup.setupAgent(options.profile,options.choices,{signal,progress,write});
        }
        const profile = await installBuild(options,{signal,progress,write});
        const [added] = register(installations,[profile],config);
        if (!workspace) settings = added;
        save();
        status(added.installation+' is ready. Manager is enabled.',false,true);
        return {profile:added};
    } catch (e) {
        write(e.message+'\n');
        return {error:e.message};
    } finally { installation = null; }
});
ipcMain.handle('remove-build', async (event,name) => {
    if (event.sender !== launcher?.webContents || installation || !installations.has(name)) return;
    if ((workspace || engine.child) && settings.installation === name)
        return status('Quit Spaces and reopen setup before removing the active build.',true);
    const profile = installations.get(name);
    installation = new AbortController();
    try {
        const result = await removeBuild(profile,{
            profiles:installations,protectedPaths:[checkout,data,app.getPath('exe')],
            confirm:async opts=>(await dialog.showMessageBox(launcher,opts)).response,
            trash:folder=>shell.trashItem(folder)
        });
        if (!result) return;
        installations.delete(name);
        if (profile.root) {
            try { dismissed.add(fs.realpathSync(profile.root)); }
            catch { dismissed.add(path.resolve(profile.root)); }
        }
        if (settings.installation === name) settings = config(installations.values().next().value);
        save(false);
        status(result+' · '+name,false,true);
    } catch (e) { status(e.message,true); }
    finally { installation = null; }
});
ipcMain.handle('scan-builds', async (event, choose) => {
    if (installation) return;
    if (event.sender !== launcher?.webContents) return;
    let roots;
    if (choose) {
        const {canceled,filePaths} = await dialog.showOpenDialog(launcher,{properties:['openDirectory']});
        if (canceled) return;
        roots = filePaths;
    }
    try {
        const count = await scan(roots,true);
        status(count ? 'Added ' + count + (count === 1 ? ' build' : ' builds') : 'No new builds found.',false,true);
    } catch (e) { status(e.message,true); }
});
ipcMain.on('settings-page',(e,page)=>{
    if (e.sender === launcher?.webContents) prefs.select(page);
    if (e.sender === workspace?.webContents && ['workspace','agent','hotkeys'].includes(page))
        showLauncher(true,page);
});
ipcMain.on('launch',(e,c) => { if (e.sender === launcher?.webContents) launch(c); });
ipcMain.on('log',e => { if (e.sender === launcher?.webContents) log(); });
app.on('will-quit',() => { quitting=true; task?.abort(); agentChild?.kill(); if (settings?.stopOnExit) engine.stop(); });
app.whenReady().then(async () => {
    const setup = process.argv.includes('--install') || process.argv.includes('--setup-build');
    const first = !fs.existsSync(file);
    let edit = setup || process.argv.includes('--settings') || !isExtension;
    try {
        const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {};
        const {installations: profiles = [], dismissed: hidden = [], bounds: savedBounds, ...active} = saved;
        for (const root of hidden) dismissed.add(root);
        bounds = savedBounds;
        settings = config(active);
        for (const profile of profiles) installations.set(profile.installation,profile);
        if (active.address) installations.set(settings.installation,active);
        if (installations.size > 1) edit = true;
    } catch { settings = config(); edit = true; }
    if (setup || first) {
        if (isExtension && !installations.size) {
            settings = config({...settings,root:path.resolve(checkout,'../..')});
            installations.set(settings.installation,settings);
        }
        try { await scan(); }
        catch (e) { dialog.showErrorBox('Build scan failed', e.message); edit = true; }
        if (installations.size > 1) edit = true;
    }
    Menu.setApplicationMenu(Menu.buildFromTemplate([
        {label:title,submenu:[
            {label:'About Spaces',click:async () => {
                const installed = checkout === target.code;
                const revision = installed ? await installedRevision(target) : await sourceRevision();
                dialog.showMessageBox({message:'Spaces',type:'info',
                    detail:[installed ? 'Installed app' : 'Running from checkout',revision,checkout].filter(Boolean).join('\n')});
            }},
            {type:'separator'},
            {label:'Choose ComfyUI installation…',click:()=>showLauncher(true)},
            {label:'Toggle ComfyUI Graph',accelerator:'CmdOrCtrl+Shift+G',click:() => {
                if (!workspace) return;
                workspace.focus();
                checkGraph(workspace,settings.address,true);
            }},
            {label:'Engine settings…',accelerator:'CmdOrCtrl+,',click:()=>showLauncher(true)},
            {label:'Connect / start engine',click:()=>launcher ? launch(settings) : showLauncher()},
            {label:'Open engine log',click:log}, {type:'separator'}, {role:'quit'}]},
        {role:'editMenu'}, {role:'viewMenu'}, {role:'windowMenu'}
    ]));
    if (!quitting) showLauncher(edit && !(process.argv.includes('--resume-build') && !first && installations.has(settings.installation)));
});
