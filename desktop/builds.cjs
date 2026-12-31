const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createHash} = require('node:crypto');

const checkout = path.resolve(__dirname,'..');
const file = p => fs.statSync(p,{throwIfNoEntry:false})?.isFile();
const isBuild = dir => !file(path.join(dir,'..','.spaces-installing')) && file(path.join(dir,'main.py')) && file(path.join(dir,'folder_paths.py'))
    && file(path.join(dir,'nodes.py'));
const isExtension = path.basename(path.dirname(checkout)).toLowerCase() === 'custom_nodes';

function interpreter(root, base = root, platform = process.platform) {
    const parent = path.dirname(root);
    const dirs = [...new Set([base,root])];
    if (/^comfyui$/i.test(path.basename(root)) && parent !== os.homedir()) dirs.push(parent);
    const candidates = dirs.flatMap(dir => ['.venv','venv'].flatMap(name => {
        const env = path.join(dir,name);
        return platform === 'win32' ? [path.join(env,'Scripts','python.exe'),path.join(env,'python.exe')]
            : [path.join(env,'bin','python'),path.join(env,'bin','python3')];
    }).concat(platform === 'win32' ? ['python_embeded','python_embedded'].map(n => path.join(dir,n,'python.exe')) : []));
    // Keep the venv path. Resolving a Python symlink would run the system interpreter.
    return candidates.find(file) || '';
}

function build(root, base = root, platform = process.platform) {
    const parent = path.basename(path.dirname(root));
    const name = path.basename(root);
    const useParent = /^comfyui$/i.test(name) && parent && /comfy|portable|build|install/i.test(parent);
    const desktop = base !== root;
    const args = desktop ? ['--base-directory',base] : [];
    if (!desktop && name === 'ComfyUI') {
        try {
            const info = JSON.parse(fs.readFileSync(path.join(root,'..','.spaces-build.json'),'utf8'));
            args.push('--enable-manager');
            if (info.device === 'cpu') args.push('--cpu');
        } catch { /* An ordinary build. */ }
    }
    return {
        root, python:interpreter(root,base,platform),
        installation:desktop ? 'ComfyUI Desktop' : useParent ? parent : name,
        args, reuse:false
    };
}

function defaultRoots(home = os.homedir()) {
    return [home, path.dirname(checkout), ...['Desktop','Documents','Downloads','Projects','Applications','AI','Tools','dev','src']
        .map(n => path.join(home,n)), process.env.COMFYUI_ROOT, ...(process.env.SPACES_BUILD_PATHS || '').split(path.delimiter)]
        .filter(p => p && path.isAbsolute(p) && path.parse(p).root !== p);
}

// Read only likely locations. Never execute candidates during discovery or
// traverse model libraries, unrelated projects or directory symlinks.
async function discover({roots, appData, home = os.homedir(), platform = process.platform} = {}) {
    const automatic = !roots;
    roots ||= defaultRoots(home);
    const found = new Map(), visited = new Set();
    function add(dir,base) {
        const root = fs.realpathSync(dir);
        if (!found.has(root)) found.set(root, build(root,base,platform));
    }
    if (appData) {
        try {
            const config = JSON.parse(fs.readFileSync(path.join(appData,'ComfyUI','config.json'),'utf8'));
            const base = config.basePath;
            if (typeof base === 'string' && path.isAbsolute(base)) {
                const bundles = platform === 'darwin'
                    ? ['/Applications/ComfyUI.app',path.join(home,'Applications','ComfyUI.app')].map(p=>path.join(p,'Contents','Resources','ComfyUI'))
                    : [path.join(process.env.LOCALAPPDATA || path.dirname(appData),'Programs','ComfyUI','resources','ComfyUI')];
                const root = [base,path.join(base,'ComfyUI'),...bundles].find(isBuild);
                if (root) add(root,base);
            }
        } catch { /* ComfyUI Desktop is optional. */ }
    }
    const extraRoots = new Set([process.env.COMFYUI_ROOT,...(process.env.SPACES_BUILD_PATHS || '').split(path.delimiter)]);
    const likelyFolder = /comfy|portable|builds|installs/i;
    const queue = [...new Set(roots)].map(dir => [dir,0]);
    while (queue.length && visited.size < 1000) {
        const [dir,depth] = queue.shift();
        try {
            const real = await fs.promises.realpath(dir);
            if (visited.has(real)) continue;
            visited.add(real);
            if (isBuild(real)) { add(real); continue; }
            if (depth >= 4) continue;
            const children = await fs.promises.readdir(real,{withFileTypes:true});
            for (const child of children) {
                if (!child.isDirectory() || child.name.startsWith('.') ||
                    /^(models|input|output|temp|user|custom_nodes|node_modules|venv|python_embed+ed|library|appdata)$/i.test(child.name)) continue;
                if (automatic && depth === 0 && !extraRoots.has(dir) &&
                    !likelyFolder.test(path.basename(real)) && !likelyFolder.test(child.name)) continue;
                queue.push([path.join(real,child.name),depth+1]);
            }
        } catch { /* Missing or private folders are skipped. */ }
    }
    return [...found.values()];
}

function register(profiles, builds, normalize) {
    const added = [];
    const key = dir => {
        try { return fs.realpathSync(dir); } catch { return path.resolve(dir); }
    };
    const known = new Set([...profiles.values()].filter(p=>p.root).map(p=>key(p.root)));
    for (const b of builds) {
        if (known.has(key(b.root))) continue;
        let name = b.installation;
        for (let n=2; profiles.has(name); n++) name = b.installation + ' ' + n;
        const profile = normalize({...b,installation:name});
        profiles.set(name,profile);
        known.add(key(b.root));
        added.push(profile);
    }
    return added;
}

// ComfyUI accepts an extra custom_nodes search path at launch. Only the
// application-owned directory contains a link, never the build itself.
function extensionArgs(root, args, data, source = checkout) {
    const at = args.lastIndexOf('--base-directory');
    const base = at >= 0 ? args[at+1] : args.find(a=>a.startsWith('--base-directory='))?.slice(17);
    const nodes = path.resolve(root,base || '.','custom_nodes');
    const real = fs.realpathSync(source);
    if (fs.existsSync(nodes)) {
        for (const name of fs.readdirSync(nodes)) {
            const dir = path.join(nodes,name);
            if (name.endsWith('.disabled') || !file(path.join(dir,'__init__.py'))) continue;
            if (fs.realpathSync(dir) === real) return [];
            if (file(path.join(dir,'ComfyUI-ImageViewer','js','imageViewer.js')) ||
                ['comfyui-imageviewer','comfyui-sztoolset','agenty-comfyuiconnect'].includes(name.toLowerCase()))
                throw Error('A separate Spaces extension is enabled in ' + dir + '. Disable it before launching this build.');
        }
    }
    const id = createHash('sha256').update(real).digest('hex').slice(0,16);
    const runtime = path.join(data,'runtime',id);
    const folder = path.join(runtime,'nodes');
    const link = path.join(folder,'comfyui-spaces');
    fs.mkdirSync(folder,{recursive:true});
    if (!fs.lstatSync(link,{throwIfNoEntry:false})) fs.symlinkSync(real,link,process.platform==='win32'?'junction':'dir');
    if (fs.realpathSync(link) !== real) throw Error('Unexpected Spaces link at ' + link);
    const yaml = path.join(runtime,'spaces.yaml');
    fs.writeFileSync(yaml,JSON.stringify({spaces:{custom_nodes:folder}}));
    return ['--extra-model-paths-config',yaml];
}

module.exports = {checkout,isExtension,interpreter,build,discover,register,extensionArgs};
