// Run with node after installing desktop dependencies. Use a throwaway profile
// and the viewer test server. Capture just the native Spaces window.
const {spawn,execFile} = require('node:child_process');
const run = require('node:util').promisify(execFile);
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {setTimeout: delay} = require('node:timers/promises');
const file = path.resolve('spaces-' + process.platform + '.png');
if (!process.versions.electron) {
    const binary = require('../desktop/node_modules/electron');
    console.log('::notice::Starting fixture');
    const viewer = path.resolve(__dirname, '../ComfyUI-ImageViewer');
    const server = spawn(process.execPath, [path.join(viewer,'tests/harness/server.mjs'),viewer], {
        env:{...process.env,HARNESS_DESKTOP:'1',HARNESS_MEDIA:'1',PORT:'0'}
    });
    server.stderr.pipe(process.stderr);
    process.exitCode = 1;
    server.stdout.once('data', line => {
        const port = Number(String(line).trim().split(' ')[1]);
        if (!port) throw Error('Fixture did not start');
        const profile = fs.mkdtempSync(path.join(os.tmpdir(),'spaces-preview-'));
        const address = 'http://127.0.0.1:' + port;
        fs.writeFileSync(path.join(profile,'engine.json'),JSON.stringify({address,autoStart:false,reuse:true}));
        console.log('::notice::Starting Electron');
        const electron = spawn(binary, [
            __filename, '--user-data-dir='+profile, '--resume-build','--disable-gpu','--no-error-dialogs'
        ], {stdio:'inherit',env:{...process.env,SPACES_PREVIEW:address,SPACES_AYON_SESSION:''}});
        const timeout = setTimeout(() => {
            console.error('::error::Workspace launch timed out');
            electron.kill();
        }, 50000);
        electron.on('exit',code => {
            clearTimeout(timeout);
            console.log('::notice::Electron exit '+code);
            server.kill();
            process.exitCode = code !== 0 || (process.platform === 'win32' && !fs.existsSync(file)) ? 1 : 0;
            fs.rmSync(profile,{recursive:true,force:true,maxRetries:4});
        });
    });
} else {
    const {app,screen,Menu,BrowserWindow} = require('electron');
    const report = e => {console.error('::error::'+String(e).split('\n')[0]); app.exit(1);};
    process.on('uncaughtException',report);
    process.on('unhandledRejection',report);
    console.log('::notice::Running capture');
    const origin = process.env.SPACES_PREVIEW;
    if (!origin || !app.commandLine.hasSwitch('user-data-dir')) throw Error('Start with Node');
    setTimeout(() => report('Workspace failed to open'), 35000);
    app.on('browser-window-created',(_,win) => {
        win.webContents.once('did-finish-load',async () => {
            console.log('::notice::Loaded '+new URL(win.webContents.getURL()).protocol);
            if (!win.webContents.getURL().startsWith(origin + '/')) return;
            try {
                for (let i=0;i<100 && !await win.webContents.executeJavaScript('!!window.__ready');i++) await delay(100);
                await win.webContents.executeJavaScript(`(() => {
                    for (const p of document.querySelectorAll('comfyui-image-viewer-panel')) if (p !== __panel) p.remove();
                    Object.assign(__panel.style,{top:'0',left:'0',width:'100vw',height:'100vh'});
                    __panel.setViewerToggleState(true);
                    __panel.newSpaceTab('viewer');
                    __panel.setPanelDocked('comfyGraph',false);
                    __panel.setPanelDocked('history',true);
                    __panel.setPanelDocked('params',true);
                })()`);
                win.unmaximize();
                await delay(400);
                const {width,height} = screen.getPrimaryDisplay().workAreaSize;
                win.setSize(Math.min(width-20,1480), Math.min(height-20,900));
                win.center();
                await delay(1600);
                const menu = Menu.getApplicationMenu();
                const mac = process.platform === 'darwin';
                if (mac) {
                    const visible = menu.items[0].submenu.items.filter(i=>i.visible && i.type !== 'separator');
                    console.log('::notice::macOS commands '+visible.map(i=>i.label).join(', '));
                    if (menu.items.length !== 1 || visible.length !== 3 || visible[1].role !== 'close' || visible[2].role !== 'quit')
                        throw Error('Mac menu mismatch');
                } else {
                    console.log('::notice::Native menu visible '+win.isMenuBarVisible());
                    if (menu || win.isMenuBarVisible()) throw Error('Unexpected menu');
                }
                const bars = await win.webContents.executeJavaScript('__panel._spaceBar.textContent');
                if (!bars.includes('Tools')) throw Error('Missing Spaces menu');
                const handle = win.getNativeWindowHandle().readUInt32LE();
                if (process.platform === 'win32') {
                    // PrintWindow sends WM_PRINT back to Electron. Its main thread must
                    // keep handling events until Windows finishes painting the frame.
                    await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',`
                        $ErrorActionPreference = 'Stop'
                        Add-Type -AssemblyName System.Drawing
                        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class Capture {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left,top,right,bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint options);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
                        [Capture]::SetProcessDPIAware() | Out-Null
                        $h = [IntPtr]${handle}
                        $r = New-Object Capture+Rect
                        if (![Capture]::GetWindowRect($h,[ref]$r)) {throw 'Window bounds unavailable'}
                        $b = [Drawing.Bitmap]::new($r.right-$r.left,$r.bottom-$r.top,[Drawing.Imaging.PixelFormat]::Format24bppRgb)
                        $g = [Drawing.Graphics]::FromImage($b)
                        $dc = $g.GetHdc()
                        try { if (![Capture]::PrintWindow($h,$dc,2)) {throw 'Capture failed'} }
                        finally { $g.ReleaseHdc($dc); $g.Dispose() }
                        $b.Save($env:CAPTURE_FILE,[Drawing.Imaging.ImageFormat]::Png)
                        $b.Dispose()
                    `],{env:{...process.env,CAPTURE_FILE:file},timeout:15000});
                    console.log('::notice::Window capture saved ('+fs.statSync(file).size+' bytes)');
                }
                function ctrl(w,keyCode) {
                    for (const type of ['keyDown','keyUp']) w.webContents.sendInputEvent({type,keyCode,modifiers:['control']});
                }
                if (mac) menu.items[0].submenu.items[0].click();
                else { win.focus(); await delay(250); ctrl(win,','); }
                await delay(1600);
                const launcher = BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/index.html'));
                if (!launcher) throw Error('Settings shortcut did not open launcher');
                const ready = await launcher.webContents.executeJavaScript(`!document.querySelector('#engine').hidden &&
                    !!document.querySelector('#running-version').textContent && !!document.querySelector('#builds')`);
                if (!ready) throw Error('Build settings unavailable');
                console.log('::notice::Build settings and revision visible');
                if (mac) {
                    const roles = menu.items[0].submenu.items.filter(i=>!i.visible);
                    for (const role of ['copy','cut','paste','undo','redo','selectall']) {
                        const item = roles.find(i=>i.role.toLowerCase()===role);
                        if (!item || !item.getDefaultRoleAccelerator() || !item.acceleratorWorksWhenHidden)
                            throw Error('Missing native accelerator: '+role);
                    }
                    console.log('::notice::Native editing accelerators registered');
                    launcher.close();
                }
                else { launcher.focus(); await delay(250); ctrl(launcher,'W'); }
                await delay(600);
                if (!launcher.isDestroyed() || win.isDestroyed()) throw Error('Close did not target settings');
                console.log('::notice::Workspace still open after closing settings');
                app.exit(0);
            } catch (e) {report(e);}
        });
    });
    require('../desktop/main.cjs');
}
