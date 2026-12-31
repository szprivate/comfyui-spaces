const fs = require('node:fs');
const path = require('node:path');
const {EventEmitter} = require('node:events');
const {spawn} = require('node:child_process');
const {interpreter,isExtension} = require('./builds.cjs');

const folders = {userDir:'user', inputDir:'input', outputDir:'output'};
const defaults = {
    installation:'Default', userDir: '', inputDir: '', outputDir: '',
    address: 'http://127.0.0.1:8188', autoStart: true, reuse: true,
    stopOnExit: true, agent: false, setupAgent: false, python: '', root: '', args: []
};

function config(input = {}) {
    const c = {...defaults, ...input};
    if (typeof c.installation !== 'string' || !c.installation.trim()) throw Error('Name this installation.');
    c.installation = c.installation.trim();
    const url = new URL(c.address);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
        throw Error('Use an HTTP or HTTPS server address without credentials, query or fragment.');
    if (!Array.isArray(c.args) || c.args.some(arg => typeof arg !== 'string'))
        throw Error('Extra ComfyUI arguments must be a JSON array of strings.');
    for (const key of ['autoStart','reuse','stopOnExit','agent','setupAgent'])
        if (typeof c[key] !== 'boolean') throw Error('Invalid setting ' + key);
    for (const [key, name] of Object.entries(folders)) {
        const value = c[key];
        if (typeof value !== 'string' || (value && !path.isAbsolute(value)))
            throw Error('Use an absolute path for the ComfyUI ' + name + ' folder.');
        const flag = '--' + name + '-directory';
        if (value && c.args.some(arg => arg === flag || arg.startsWith(flag + '=')))
            throw Error('Remove ' + flag + ' from Extra arguments or clear the ' + name + ' folder field.');
    }
    const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
    return {...c, address: url.href.replace(/\/$/, ''), local, port: url.port || '80'};
}

function folderArguments(c) {
    const args = [];
    for (const [key, name] of Object.entries(folders)) {
        if (!c[key]) continue;
        if (!fs.statSync(c[key], {throwIfNoEntry:false})?.isDirectory())
            throw Error('Choose an existing ComfyUI ' + name + ' folder. Could not find ' + c[key]);
        args.push('--' + name + '-directory', c[key]);
    }
    return args;
}

function command(c) {
    if (!c.local || !c.address.startsWith('http:') || new URL(c.address).pathname !== '/')
        throw Error('Automatic startup requires a local HTTP server without a path.');
    if (!c.root && !isExtension) throw Error('Choose a local build or select the ComfyUI folder containing main.py.');
    const root = path.resolve(c.root || path.join(__dirname, '../../..'));
    if (!fs.existsSync(path.join(root, 'main.py'))) throw Error('Select the ComfyUI folder containing main.py.');
    const python = c.python || interpreter(root) || process.env.COMFYUI_PYTHON ||
        (isExtension && [process.env.VIRTUAL_ENV,process.env.CONDA_PREFIX].filter(Boolean)
            .flatMap(dir => process.platform === 'win32' ? [path.join(dir,'Scripts/python.exe'),path.join(dir,'python.exe')]
                : [path.join(dir,'bin/python'),path.join(dir,'bin/python3')]).find(p=>fs.existsSync(p)));
    if (!python || !path.isAbsolute(python) || !fs.existsSync(python))
        throw Error('Choose the absolute path to the Python executable used by ComfyUI.');
    const args = ['-u', 'main.py', ...c.args, ...folderArguments(c), '--listen', '127.0.0.1', '--port', c.port, '--disable-auto-launch'];
    if (process.platform === "win32" && /python_embed+ed/i.test(python)) args.unshift('-s');
    return {root, python, args};
}

async function probe(c) {
    // A server answering on the port is never a reason to launch a second copy.
    try {
        const response = await fetch(c.address + '/imageviewer/health', {
            redirect: 'manual', signal: AbortSignal.timeout(2500)
        });
        const data = await response.json().catch(() => null);
        return response.ok && data?.ok === true && data.service === 'bepic_templates' ? 'ready' : 'occupied';
    } catch (e) {
        return e.cause?.code === 'ECONNREFUSED' ? 'absent' : 'unreachable';
    }
}

class Engine extends EventEmitter {
    constructor(log) { super(); this.log = log; }
    start({root,python,args}) {
        const fd = fs.openSync(this.log, 'a', 0o600);
        this.failure = null;
        this.ready = false;
        try {
            const offset = fs.fstatSync(fd).size;
            const child = this.child = spawn(python, args, {
                cwd: root, windowsHide: true, stdio: ['ignore',fd,fd]
            });
            child.once('error', e => { this.failure = e.message; });
            child.once('close', code => {
                if (this.child === child) {
                    this.child = null;
                    this.failure ||= 'ComfyUI exited (' + code + '). Check the engine log.';
                }
            });
            child.unref();
            this.emit('start', offset);
        } finally { fs.closeSync(fd); }
    }
    async connect(c, status, signal, prepare) {
        let deadline = Date.now() + 300000;
        const alreadyOwned = !!this.child;
        let launched = alreadyOwned;
        status('Checking for ComfyUI…');
        while (true) {
            const state = await probe(c);
            signal.throwIfAborted();
            if (state === 'ready') {
                if (!launched && !c.reuse) throw Error('A server is already running. Enable reuse or choose another port.');
                if (this.child) this.ready = true;
                return {startedNow: launched && !alreadyOwned};
            }
            if (state === 'occupied') throw Error('Server responded without Spaces. Check the address and extension installation.');
            if (!launched) {
                if (!c.local || !c.autoStart || state !== 'absent') throw Error('Cannot reach ' + c.address);
                const cmd = command(c);
                if (prepare) await prepare(cmd);
                signal.throwIfAborted();
                deadline = Date.now() + 300000;
                this.start(cmd);
                launched = true;
            }
            if (this.failure) throw Error(this.failure);
            if (Date.now() > deadline) throw Error('Startup is taking over five minutes. Check the log or retry.');
            status('Starting ComfyUI…');
            await new Promise(resolve => setTimeout(resolve, 900));
        }
    }
    stop() {
        if (this.child && this.child.exitCode === null) this.child.kill();
    }
}

module.exports = {Engine, config, defaults, command, probe, folders, folderArguments};
