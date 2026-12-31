// Only the main process can access the Launcher's private session directory.
// No localhost listener, filesystem API or AYON login in the renderer.
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

const actions = [
    ['workfiles', 'Workfiles…'], ['save', 'Save next workflow version'],
    ['loader', 'Load asset…'], ['publish', 'Publish History selection…'],
    ['publishWorkflow', 'Save and publish workflow…'],
];
const operations = new Set(['open', 'new', 'snapshot', 'containers', 'load', 'selection']);

class AyonSession {
    constructor(root) {
        this.root = root;
        const {project,folder,task} = JSON.parse(fs.readFileSync(path.join(root,'context.json'),'utf8'));
        if (![project,folder,task].every(x => typeof x === 'string' && x && !x.includes('|')))
            throw Error('Invalid AYON launch context.');
        this.context = {project,folder,task};
    }

    send(file, value) {
        const tmp = path.join(this.root, file + '.tmp');
        fs.writeFileSync(tmp, JSON.stringify(value), {mode:0o600});
        fs.renameSync(tmp, path.join(this.root, file));
    }

    action(name) {
        if (name !== 'ready' && !actions.some(([id]) => id === name)) throw Error('Unknown AYON action.');
        this.send('action-' + Date.now() + '-' + randomUUID() + '.json', name);
    }

    async step(run) {
        const file = fs.readdirSync(this.root).find(name => /^request-[a-f0-9]{32}\.json$/.test(name));
        if (!file) return;
        const request = path.join(this.root, file);
        const result = file.replace('request-', 'result-');
        if (fs.existsSync(path.join(this.root,result))) return;
        let reply;
        try {
            const {op,payload} = JSON.parse(fs.readFileSync(request,'utf8'));
            if (!operations.has(op)) throw Error('Unknown AYON request.');
            reply = {value: await run(op,payload)};
        } catch (error) {
            reply = {error: error.message};
        }
        if (fs.existsSync(request)) this.send(result, reply);
    }

    attach(win, report) {
        clearInterval(this.timer);
        this.win = win;
        let busy = false;
        this.timer = setInterval(async () => {
            if (busy || win.isDestroyed() || win.webContents.isLoading()) return;
            busy = true;
            try {
                if (!this.started) {
                    if (!await win.webContents.executeJavaScript('!!window.imageViewerApi?.ayonReady?.()')) return;
                    this.action('ready');
                    this.started = true;
                }
                await this.step((op,payload) => win.webContents.executeJavaScript(
                    'window.imageViewerApi.ayon(...JSON.parse(' + JSON.stringify(JSON.stringify([op,payload])) + '))'));
            } catch (err) {
                clearInterval(this.timer);
                report(err);
            } finally { busy = false; }
        }, 200);
        win.once('closed', () => { if (win === this.win) clearInterval(this.timer); });
    }
}
module.exports = {AyonSession, actions};
