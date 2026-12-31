const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {createHash} = require('node:crypto');
const {checkout} = require('./builds.cjs');

const repo = 'Comfy-Org/ComfyUI';
const targets = {
    darwin: {metal:'Apple silicon · Metal', cpu:'CPU only'},
    linux: {cuda:'NVIDIA · CUDA 13.0', rocm:'AMD · ROCm 7.2', cpu:'CPU only'},
    win32: {cuda:'NVIDIA · CUDA 13.0', cpu:'CPU only'}
};
const wheels = {cpu:'cpu',cuda:'cu130',rocm:'rocm7.2'};
// SHA-256 from the official astral-sh/uv 0.14.0 release assets.
const hashes = {
    'darwin-arm64':'9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1',
    'darwin-x64':'07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45',
    'linux-arm64':'8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef',
    'linux-x64':'5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9',
    'win32-arm64':'8499027486706f43a068b484e8ff22cc2eafe84d9207da46de848832544ff404',
    'win32-x64':'4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f'
};

async function download(url,signal,timeout) {
    const request = process.versions.electron ? require('electron').net : globalThis;
    const response = await request.fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)]),
        headers:{'User-Agent':'Spaces-Desktop-Setup'}});
    if (!response.ok) throw Error(new URL(url).hostname + ' returned HTTP ' + response.status + '. Try again later.');
    return response;
}

async function pythonTool(dir,run,signal) {
    const win = process.platform === 'win32';
    const target = {win32:'pc-windows-msvc',linux:'unknown-linux-gnu',darwin:'apple-darwin'}[process.platform];
    const name = 'uv-' + (process.arch === 'arm64' ? 'aarch64' : 'x86_64') + '-' + target;
    const asset = name + (win ? '.zip' : '.tar.gz');
    const response = await download('https://github.com/astral-sh/uv/releases/download/0.14.0/' + asset,signal,180000);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== hashes[process.platform+'-'+process.arch])
        throw Error('uv download failed checksum verification.');
    await fs.writeFile(path.join(dir,asset),bytes,{flag:'wx'});
    await run('tar',['-xf',asset],dir);
    return win ? path.join(dir,'uv.exe') : path.join(dir,name,'uv');
}

function execute(file,args,cwd,signal,write,input) {
    signal.throwIfAborted();
    const env = {...process.env,GIT_TERMINAL_PROMPT:'0',PIP_DISABLE_PIP_VERSION_CHECK:'1',PIP_NO_INPUT:'1'};
    for (const key of ['VIRTUAL_ENV','CONDA_PREFIX','PYTHONHOME','PYTHONPATH','PIP_TARGET','PIP_PREFIX','PIP_USER']) delete env[key];
    return new Promise((resolve,reject) => {
        const win = process.platform === 'win32';
        const child = spawn(file,args,{cwd,env,windowsHide:true,detached:!win,stdio:[input === undefined ? 'ignore' : 'pipe','pipe','pipe']});
        const cancel = () => {
            if (!child.pid) return;
            if (win) spawn('taskkill',['/pid',String(child.pid),'/T','/F'],{windowsHide:true}).on('error',()=>child.kill());
            else try { process.kill(-child.pid,'SIGTERM'); } catch { child.kill(); }
        };
        signal.addEventListener('abort',cancel,{once:true});
        if (input !== undefined) {
            child.stdin.on('error', e => { if (e.code !== 'EPIPE') reject(e); });
            child.stdin.end(input);
        }
        child.stdout.on('data',write);
        child.stderr.on('data',write);
        child.once('error',reject);
        child.once('close',code => {
            signal.removeEventListener('abort',cancel);
            if (signal.aborted) reject(signal.reason);
            else if (code) reject(Error(path.basename(file)+' exited with code '+code+'. See the engine log.'));
            else if (code === null) reject(Error('Installer process stopped unexpectedly.'));
            else resolve();
        });
    });
}

async function installBuild({parent,device}, {signal,progress,write,run=execute,tool=pythonTool,get=download}) {
    const platform = process.platform;
    if (!hashes[platform+'-'+process.arch] || !Object.hasOwn(targets[platform], device))
        throw Error('Choose a supported hardware configuration.');
    if (typeof parent !== 'string' || !path.isAbsolute(parent)) throw Error('Choose an absolute installation folder.');
    let folder, step;
    const report = (number,label) => {
        signal.throwIfAborted();
        step = label;
        progress(number,label);
        write('\n'+label+'\n');
    };
    const command = (file,args,cwd) => run(file,args,cwd,signal,write);
    try {
        report(1,'Checking the latest stable ComfyUI release');
        const release = await (await get('https://api.github.com/repos/'+repo+'/releases/latest',signal,30000)).json();
        const tag = release.tag_name;
        if (typeof tag !== 'string' || !/^v\d+\.\d+\.\d+$/.test(tag) || release.draft || release.prerelease)
            throw Error('GitHub did not return a stable release.');
        await command('git',['--version'],checkout);
        report(2,'Downloading ComfyUI '+tag);
        await fs.mkdir(parent,{recursive:true});
        folder = await fs.mkdtemp(path.join(parent,'ComfyUI-'+tag+'-'));
        const root = path.join(folder,'ComfyUI');
        const marker = path.join(folder,'.spaces-installing');
        await fs.writeFile(marker,'Incomplete Spaces setup\n');
        write(folder+'\n');
        await command('git',['clone','--depth','1','--branch',tag,'--','https://github.com/'+repo+'.git',root],folder);
        await fs.access(path.join(root,'manager_requirements.txt'));
        report(3,'Setting up Python 3.12');
        const tmp = await fs.mkdtemp(path.join(folder,'.tools-'));
        try {
            const uv = await tool(tmp,command,signal);
            await command(uv,['venv','--seed','--managed-python','--python','3.12','.venv'],root);
        } finally { await fs.rm(tmp,{recursive:true,force:true}); }
        const python = path.join(root,'.venv',platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
        const pip = args => command(python,['-m','pip','install',...args],root);
        report(4,'Installing PyTorch for '+targets[platform][device]);
        const index = platform === 'darwin' ? [] : ['--index-url','https://download.pytorch.org/whl/'+wheels[device]];
        await pip(['torch','torchvision','torchaudio',...index]);
        report(5,'Installing ComfyUI '+tag+' and ComfyUI Manager');
        await pip(['-r','requirements.txt','-r','manager_requirements.txt']);
        report(6,'Installing Spaces dependencies');
        await command(python,['-u',path.join(checkout,'install.py'),'install','--non-interactive'],checkout);
        report(7,'Checking the installation');
        await command(python,['-c','import torch, comfyui_manager'],root);
        signal.throwIfAborted();
        const args = ['--enable-manager'];
        if (device === 'cpu') args.push('--cpu');
        await fs.writeFile(path.join(folder,'.spaces-build.json'),JSON.stringify({tag,device}));
        await fs.unlink(marker);
        return {installation:'ComfyUI '+tag,root,python,reuse:false,args};
    } catch (e) {
        const message = signal.aborted ? 'Setup cancelled.' : step+' failed. '+e.message;
        throw Error(message+(folder ? ' Incomplete files are in '+folder+'. You can remove this folder before retrying.' : ''));
    }
}

module.exports = {targets,installBuild,execute,pythonTool};
