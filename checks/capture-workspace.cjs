// Run with node after installing desktop dependencies. Use a throwaway profile
// and the viewer test server. Capture just the native Spaces window.
const {spawn,execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {setTimeout: delay} = require('node:timers/promises');
const file = path.resolve('spaces-' + process.platform + '.png');
if (!process.versions.electron) {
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
        const electron = spawn(require('../desktop/node_modules/electron'), [
            '--user-data-dir='+profile, __filename, '--resume-build'
        ], {stdio:'inherit',env:{...process.env,SPACES_PREVIEW:address,SPACES_AYON_SESSION:''}});
        electron.on('exit',code => {
            server.kill();
            process.exitCode = code || !fs.existsSync(file) ? 1 : 0;
            fs.rmSync(profile,{recursive:true,force:true,maxRetries:4});
        });
    });
} else {
    const {app,screen} = require('electron');
    const origin = process.env.SPACES_PREVIEW;
    if (!origin || !app.commandLine.hasSwitch('user-data-dir')) throw Error('Start with Node');
    setTimeout(() => app.exit(1),45000);
    app.on('browser-window-created',(_,win) => {
        win.webContents.once('did-finish-load',async () => {
            if (!win.webContents.getURL().startsWith(origin + '/')) return;
            try {
                for (let i=0;i<100 && !await win.webContents.executeJavaScript('!!window.__ready');i++) await delay(100);
                await win.webContents.executeJavaScript(`(() => {
                    for (const p of document.querySelectorAll('comfyui-image-viewer-panel')) if (p !== __panel) p.remove();
                    Object.assign(__panel.style,{top:'0',left:'0',width:'100vw',height:'100vh'});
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
                console.log('Native menu visible:',win.isMenuBarVisible(),'Spaces menus:',
                    await win.webContents.executeJavaScript('__panel._spaceBar.textContent'));
                const handle = win.getNativeWindowHandle().readUInt32LE();
                if (process.platform === 'win32') {
                    execFileSync('powershell.exe',['-NoProfile','-Command',`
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
                    `],{env:{...process.env,CAPTURE_FILE:file},stdio:'inherit'});
                } else {
                    execFileSync('import',['-frame','-window',String(handle),file]);
                }
                app.exit(0);
            } catch (e) {console.error(e); app.exit(1);}
        });
    });
    require('../desktop/main.cjs');
}
