const fs = require('node:fs/promises');
const path = require('node:path');
const {StringDecoder} = require('node:string_decoder');
const {stripVTControlCharacters} = require('node:util');

const limit = 256 * 1024;

// Follow the existing shared stdout/stderr file. Keeping the child's file
// descriptors independent of the UI lets it outlive Spaces when requested.
class LogTail {
    constructor(file, start = 0) {
        this.file = file;
        this.start = start;
    }
    async read() {
        let handle;
        try {
            const {size} = await fs.stat(this.file);
            if (size === this.offset) return {};
            const reset = this.offset === undefined || size < this.offset || size - this.offset > limit;
            if (reset) {
                const initial = this.offset === undefined && this.start <= size ? this.start : 0;
                this.offset = Math.max(size - limit, initial);
                this.decoder = new StringDecoder('utf8');
            }
            const bytes = Buffer.alloc(size - this.offset);
            handle = await fs.open(this.file, 'r');
            const {bytesRead} = await handle.read(bytes, 0, bytes.length, this.offset);
            this.offset += bytesRead;
            const text = stripVTControlCharacters(this.decoder.write(bytes.subarray(0,bytesRead)));
            return {reset,text};
        } catch (e) {
            if (e.code === 'ENOENT') return {};
            throw e;
        } finally { await handle?.close(); }
    }
}

function installLogWindow(engine, installation, secure) {
    const {BrowserWindow, shell} = require('electron');
    let window, tail, start, build;
    function show() {
        if (window) {
            if (window.isMinimized()) window.restore();
            window.show();
            return;
        }
        tail = new LogTail(engine.log, start);
        const win = window = new BrowserWindow({
            width:850, height:500, minWidth:480, minHeight:260,
            title:'ComfyUI log · Spaces', backgroundColor:'#151619', autoHideMenuBar:true,
            webPreferences:{...secure,preload:path.join(__dirname,'log-preload.cjs')}
        });
        win.once('closed', () => { window = null; });
        const contents = win.webContents;
        contents.on('will-navigate', e => e.preventDefault());
        contents.setWindowOpenHandler(() => ({action:'deny'}));
        // These channels belong only to the local log window.
        contents.ipc.on('open-log-file', () => shell.openPath(engine.log));
        contents.ipc.handle('read-log', async () => {
            const data = await tail.read();
            const state = engine.failure ? 'Stopped' : !engine.child ? 'Local log' :
                engine.ready ? 'Running' : 'Starting';
            return {...data, state, build, failure:engine.failure};
        });
        win.loadFile(path.join(__dirname,'log.html'));
    }
    engine.on('start', offset => {
        start = offset;
        build = installation();
        if (window) tail = new LogTail(engine.log, start);
        show();
    });
    return show;
}

module.exports = {LogTail,installLogWindow};
