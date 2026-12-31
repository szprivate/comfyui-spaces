const fs = require('node:fs');
const path = require('node:path');
const {config,probe} = require('./engine.cjs');

// Only the dedicated directory made by installBuild can be moved to Trash.
// A scanned checkout, a portable installation or a server can always be unlisted.
function managedFolder(profile) {
    try {
        const c = config(profile);
        if (!c.local || !path.isAbsolute(c.root) || path.basename(c.root) !== 'ComfyUI') return null;
        const folder = path.dirname(c.root);
        const marker = path.join(folder,'.spaces-build.json');
        if (fs.lstatSync(folder).isSymbolicLink() || !fs.lstatSync(c.root).isDirectory() ||
            !fs.lstatSync(marker).isFile() || !fs.statSync(path.join(c.root,'main.py')).isFile()) return null;
        const {tag,device} = JSON.parse(fs.readFileSync(marker,'utf8'));
        const prefix = 'ComfyUI-'+tag+'-';
        const name = path.basename(folder);
        if (!/^v\d+\.\d+\.\d+$/.test(tag) || !device || !name.startsWith(prefix) ||
            !/^[a-zA-Z0-9]{6}$/.test(name.slice(prefix.length))) return null;
        return fs.realpathSync(folder);
    } catch { return null; }
}

function inside(folder,file) {
    if (!file) return false;
    let resolved = path.resolve(file);
    try { resolved = fs.realpathSync(file); } catch { /* Also check missing paths. */ }
    const rel = path.relative(folder,resolved);
    return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+path.sep);
}

async function removeBuild(profile, {profiles, protectedPaths, confirm, trash, check=probe}) {
    const folder = managedFolder(profile);
    const buttons = ['Cancel','Remove from list'];
    if (folder) buttons.push('Uninstall…');
    const choice = await confirm({
        message:'Remove “'+profile.installation+'”?',
        detail:[profile.root || profile.address,'Remove from list keeps all files on disk.',
            folder ? 'Uninstall moves the entire build folder to the Trash or Recycle Bin.' :
            'Only local builds installed by Spaces can be uninstalled.'].join('\n\n'),
        buttons,defaultId:0,cancelId:0
    });
    if (choice === 1) return 'Removed from list';
    if (!folder || choice !== 2) return;
    if (protectedPaths.some(p=>inside(folder,p)) || [...profiles.values()].some(p=>
        p !== profile && [p.root,p.python,p.userDir,p.inputDir,p.outputDir].some(file=>inside(folder,file))))
        throw Error('This folder is used by Spaces or another build. Remove it from the list instead.');
    const answer = await confirm({
        type:'warning',message:'Move this entire ComfyUI build to the Trash or Recycle Bin?',
        detail:folder+'\n\nThis includes all models, custom nodes, workflows, inputs, outputs and other files inside this folder. External folders stay in place. Stop this build and back up any files you need first.',
        buttons:['Cancel','Move entire build to Trash'],defaultId:0,cancelId:0
    });
    if (answer !== 1) return;
    if (await check(config(profile)) !== 'absent')
        throw Error('Could not confirm the build is stopped. Stop the server at '+profile.address+' before uninstalling.');
    if (managedFolder(profile) !== folder) throw Error('The build folder changed. Scan again before uninstalling.');
    await trash(folder);
    return 'Moved to Trash';
}

module.exports = {removeBuild,managedFolder};
