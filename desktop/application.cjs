// Per-user installation. Keep the writable Python environment and local Agent
// settings outside the app bundle, so replacing Electron preserves both.
const fs = process.versions.electron ? require('original-fs').promises : require('node:fs/promises');
const path = require('node:path');
const {promisify} = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const {checkout} = require('./builds.cjs');

function locations(home, data, platform = process.platform, env = process.env) {
    const code = path.join(data, 'installed');
    if (platform === 'darwin') {
        return {code, folder:path.join(home,'Applications','Spaces.app'), binary:'Contents/MacOS/Spaces',
            resources:'Contents/Resources'};
    }
    if (platform === 'win32') {
        const local = env.LOCALAPPDATA || path.join(home,'AppData','Local');
        return {code, folder:path.join(local,'Programs','Spaces'), binary:'Spaces.exe', resources:'resources',
            shortcut:path.join(env.APPDATA || path.join(home,'AppData','Roaming'),'Microsoft','Windows','Start Menu','Programs','Spaces.lnk')};
    }
    return {code, folder:path.join(home,'.local','opt','Spaces'), binary:'spaces', resources:'resources',
        shortcut:path.join(env.XDG_DATA_HOME || path.join(home,'.local','share'),'applications','spaces.desktop')};
}

async function exists(file) {
    try { await fs.lstat(file); return true; }
    catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}

// The installed app runs a snapshot and cannot inspect the source Git checkout.
async function sourceRevision(source = checkout) {
    try {
        const git = async args => (await exec('git',args,{cwd:source,windowsHide:true})).stdout.trim();
        const commit = await git(['rev-parse','--short','HEAD']);
        const branch = await git(['branch','--show-current']);
        return [branch,commit].filter(Boolean).join(' · ');
    } catch { return ''; } // Also support an indexed checkout without a commit.
}

async function installedRevision(target) {
    const marker = path.join(target.folder,target.resources,'app','spaces-installed');
    try {
        const content = await fs.readFile(marker,'utf8');
        // Older managed installations only recorded the app name.
        return content.split('\n')[1]?.trim() || 'Revision unavailable';
    } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
    }
}

// Agent startup mirrors the running ComfyUI build. It may delete tracked
// templates and regenerate their indexes. Take the whole bundle from Git
// so the templates, recipes and sync version agree. Leave the live mirror alone.
function bundledTemplate(file) {
    return file.startsWith('agentY-core/comfyui_workflow_templates_official/') ||
        file === 'agentY-core/config/official_templates_sync.json' ||
        file === 'agentY-core/config/workflow_recipes.json' ||
        file === 'agentY-core/config/workflow_recipes_node_knowledge.json' ||
        file === 'agentY-core/config/workflow_recipes_report.md';
}

async function copySource(source, code, tmp, progress, signal) {
    const {stdout} = await exec('git',['ls-files','-z'],{cwd:source,maxBuffer:8*1024*1024,windowsHide:true,signal});
    const files = stdout.split('\0').filter(file=>file &&
        !file.split('/').some(s=>['.env','.git','.venv','node_modules'].includes(s)) &&
        !file.endsWith('.local.json') && !file.endsWith('.agenty_host.json'));
    if (!files.includes('desktop/main.cjs')) throw Error('Run setup from the Spaces Git checkout.');
    const bundle = path.resolve(tmp,'templates');
    const prefix = bundle.split(path.sep).join('/')+'/';
    const templates = files.filter(bundledTemplate);
    // Keep each invocation below the Windows command line length limit.
    for (let i=0; i<templates.length; i+=100) {
        await exec('git',['checkout-index','--ignore-skip-worktree-bits','--prefix='+prefix,
            '--',...templates.slice(i,i+100)],{cwd:source,windowsHide:true,signal});
    }
    await fs.mkdir(code,{recursive:true,mode:0o700});
    // Copy only versioned files. Never clone the developer's .env, venv or Git credentials.
    for (let i=0; i<files.length; i++) {
        signal.throwIfAborted();
        const file = files[i];
        const src = path.join(bundledTemplate(file) ? bundle : source,file);
        const dest = path.join(code,file);
        await fs.mkdir(path.dirname(dest),{recursive:true});
        await fs.copyFile(src,dest+'.installing',fs.constants.COPYFILE_FICLONE);
        await fs.rename(dest+'.installing',dest);
        if (i%64 === 0) progress(25+Math.floor(65*i/files.length),'Installing Spaces files');
    }
    const node = path.join(source,'.spaces-tools','node-v24.24.0');
    if (await exists(node)) {
        progress(90,'Installing private Node.js runtime');
        await fs.cp(node,path.join(code,'.spaces-tools','node-v24.24.0'),{recursive:true,verbatimSymlinks:true});
    }
}

async function installApplication(target, {progress,signal,shell,source=checkout,platform=process.platform,
        resources=process.resourcesPath,run=exec}) {
    const {folder,code,binary,shortcut} = target;
    const mac = platform === 'darwin', win = platform === 'win32';
    const entry = path.join(target.resources,'app');
    const managed = path.join(folder,entry,'spaces-installed');
    const updating = await exists(folder);
    if (updating && !await exists(managed)) throw Error('An unrelated application already exists at '+folder);
    if (shortcut && !updating && await exists(shortcut)) throw Error('A shortcut already exists at '+shortcut);
    await fs.mkdir(path.dirname(folder),{recursive:true});
    const tmp = await fs.mkdtemp(path.join(path.dirname(folder),'.spaces-'));
    const stage = path.join(tmp,path.basename(folder));
    const previous = path.join(tmp,'previous');
    const executable = path.join(folder,binary);
    try {
        signal.throwIfAborted();
        progress(4,'Copying the desktop runtime');
        const runtime = path.resolve(resources,mac ? '../..' : '..');
        // Keep framework symlinks, executable permissions and macOS attributes.
        if (mac) await run('/usr/bin/ditto',[runtime,stage],{signal});
        else await fs.cp(runtime,stage,{recursive:true,verbatimSymlinks:true});
        const original = mac ? 'Contents/MacOS/Electron' : win ? 'electron.exe' : 'electron';
        await fs.rename(path.join(stage,original),path.join(stage,binary));
        const app = path.join(stage,entry);
        await fs.mkdir(app,{recursive:true});
        const revision = await sourceRevision(source);
        await fs.writeFile(path.join(app,'spaces-installed'),`Spaces Desktop\n${revision}\n`);
        await fs.writeFile(path.join(app,'package.json'),JSON.stringify({
            name:'comfyui-spaces-desktop',productName:'Spaces',version:'1.0.0',main:'main.cjs'
        }));
        await fs.writeFile(path.join(app,'main.cjs'),'require('+JSON.stringify(path.join(code,'desktop','main.cjs'))+');\n');
        if (mac) {
            await fs.copyFile(path.join(source,'desktop/Spaces.icns'),path.join(stage,target.resources,'Spaces.icns'));
            for (const [key,value] of Object.entries({CFBundleName:'Spaces',CFBundleDisplayName:'Spaces',CFBundleIconFile:'Spaces.icns',
                CFBundleExecutable:'Spaces',CFBundleIdentifier:'org.comfyui-spaces.desktop'}))
                await run('/usr/bin/plutil',['-replace',key,'-string',value,path.join(stage,'Contents/Info.plist')],{signal});
            await run('/usr/bin/codesign',['--force','--sign','-',stage],{signal});
        }
        progress(25,'Installing Spaces files');
        await copySource(source,code,tmp,progress,signal);
        signal.throwIfAborted();
        progress(95,'Registering Spaces');
        if (updating) await fs.rename(folder,previous);
        try {
            await fs.rename(stage,folder);
            if (shortcut) {
                await fs.mkdir(path.dirname(shortcut),{recursive:true});
                if (win) {
                    if (!shell.writeShortcutLink(shortcut,'create',{target:executable,cwd:folder,description:'Spaces',icon:path.join(code,'desktop/Spaces.ico')}))
                        throw Error('Could not create the Start menu entry.');
                } else {
                    const quoted = executable.replace(/["$\x60\\]/g,'\\$&').replaceAll('%','%%');
                    const icon = path.join(code,'docs/logos/spaces.svg');
                    await fs.writeFile(shortcut,'[Desktop Entry]\nType=Application\nName=Spaces\nExec="'+quoted+
                        '"\nIcon='+icon+'\nTerminal=false\nCategories=Graphics;AudioVideo;\n',{mode:0o755});
                }
            }
        } catch (e) {
            if (await exists(folder)) await fs.rename(folder,stage);
            if (updating) await fs.rename(previous,folder);
            throw e;
        }
        progress(100,updating ? 'Spaces updated' : 'Spaces installed');
        return executable;
    } finally {
        // Keep the previous application if a rollback itself failed.
        if (!await exists(previous) || await exists(managed))
            await fs.rm(tmp,{recursive:true,force:true});
    }
}
module.exports = {installApplication,locations,sourceRevision,installedRevision};
