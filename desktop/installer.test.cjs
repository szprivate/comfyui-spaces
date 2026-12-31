const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {installBuild,execute} = require('./installer.cjs');
const {discover} = require('./builds.cjs');

async function fixture(t) {
    const parent = await fs.mkdtemp(path.join(os.tmpdir(),'Spaces setup '));
    t.after(() => fs.rm(parent,{recursive:true,force:true}));
    const calls = [], progress = [], controller = new AbortController();
    const deps = {
        signal:controller.signal, write:()=>{}, progress:(n)=>progress.push(n),
        get:async url => {
            assert.equal(url,'https://api.github.com/repos/Comfy-Org/ComfyUI/releases/latest');
            return {json:async()=>({tag_name:'v1.2.3'})};
        },
        tool:async()=> 'uv',
        run:async (exe,args,dir) => {
            calls.push([exe,...args]);
            if (args[0] === 'clone') {
                const root = args.at(-1);
                await fs.mkdir(root);
                for (const name of ['main.py','nodes.py','folder_paths.py','manager_requirements.txt'])
                    await fs.writeFile(path.join(root,name),'');
            } else if (exe === 'uv') {
                const py = path.join(dir,'.venv',process.platform === 'win32'?'Scripts/python.exe':'bin/python');
                await fs.mkdir(path.dirname(py),{recursive:true});
                await fs.writeFile(py,'');
            }
        }
    };
    return {options:{parent,device:'cpu'},calls,progress,controller,deps};
}

test('new build uses stable release, private Python and Manager, and survives rediscovery',async t=>{
    const {options,calls,progress,deps} = await fixture(t);
    const profile = await installBuild(options,deps);
    assert.deepEqual(progress,[1,2,3,4,5,6,7]);
    assert.deepEqual(calls[1],['git','clone','--depth','1','--branch','v1.2.3','--','https://github.com/Comfy-Org/ComfyUI.git',profile.root]);
    assert.ok(calls[2].includes('--managed-python'));
    assert.ok(calls.slice(3).every(c=>c[0] === profile.python));
    assert.ok(calls[3].includes('torch'));
    assert.ok(calls[4].includes('manager_requirements.txt'));
    assert.ok(calls[5].includes('--non-interactive'));
    assert.deepEqual(profile.args,['--enable-manager','--cpu']);
    const [found] = await discover({roots:[options.parent]});
    assert.deepEqual(found.args,profile.args);
    assert.equal(found.python,profile.python);
    const next = await installBuild(options,deps);
    assert.notEqual(next.root,profile.root);
    await fs.access(profile.python);
});

test('rejects invalid destination, hardware and unexpected release before cloning',async t=>{
    const {options,calls,deps} = await fixture(t);
    await assert.rejects(installBuild({...options,parent:'relative'},deps),/absolute/);
    await assert.rejects(installBuild({...options,device:'constructor'},deps),/hardware/);
    for (const release of [{tag_name:'v0.1.1',prerelease:true},{tag_name:'../../other'}]) {
        deps.get = async()=>({json:async()=>release});
        await assert.rejects(installBuild(options,deps),/stable release/);
    }
    assert.equal(calls.length,0);
});

test('failed or cancelled setup never becomes a launchable card',async t=>{
    const {options,deps,controller} = await fixture(t);
    deps.tool = async()=>{ throw Error('checksum mismatch'); };
    await assert.rejects(installBuild(options,deps),/checksum mismatch.*Incomplete files/);
    deps.progress = n => { if (n === 3) controller.abort(); };
    await assert.rejects(installBuild(options,deps),/Setup cancelled/);
    assert.deepEqual(await discover({roots:[options.parent]}),[]);
});

test('cancel stops a running command',async()=>{
    const controller = new AbortController();
    const running = execute(process.execPath,['-e','setTimeout(()=>{},10000)'],os.tmpdir(),controller.signal,()=>{});
    controller.abort();
    await assert.rejects(running,{name:'AbortError'});
});

const {removeBuild,managedFolder} = require('./remove-build.cjs');

test('only an identified Spaces build can be uninstalled, with a second confirmation',async t=>{
    const {options,deps} = await fixture(t);
    const profile = await installBuild(options,deps);
    const folder = await fs.realpath(path.dirname(profile.root));
    const moved = [];
    let answers;
    const actions = {
        profiles:new Map([[profile.installation,profile]]),protectedPaths:[],
        confirm:async opts=>{
            assert.equal(opts.defaultId,0);
            if (opts.type === 'warning') assert.ok(opts.detail.includes(folder));
            return answers.shift();
        },
        check:async()=> 'absent',trash:async dir=>moved.push(dir)
    };
    assert.equal(managedFolder(profile),folder);
    answers = [2,0];
    assert.equal(await removeBuild(profile,actions),undefined);
    answers = [1];
    assert.equal(await removeBuild(profile,actions),'Removed from list');
    assert.deepEqual(moved,[]);
    answers = [2,1];
    await removeBuild(profile,actions);
    assert.deepEqual(moved,[folder]);
    assert.equal(managedFolder({...profile,address:'https://remote.example'}),null);
    await fs.unlink(path.join(folder,'.spaces-build.json'));
    assert.equal(managedFolder(profile),null);
    answers = [2,1];
    await removeBuild(profile,actions);
    assert.deepEqual(moved,[folder]);
});

test('refuse to trash a running, shared or replaced build', async t=>{
    const {options,deps} = await fixture(t);
    const profile = await installBuild(options,deps);
    const actions = {
        profiles:new Map(),protectedPaths:[],trash:async()=>assert.fail('unexpected trash'),
        confirm:async opts=>opts.type === 'warning'?1:2, check:async()=> 'ready'
    };
    await assert.rejects(removeBuild(profile,actions),/stopped/);
    actions.profiles.set('second',{outputDir:path.join(profile.root,'output')});
    await assert.rejects(removeBuild(profile,actions),/another build/);
    actions.profiles.clear();
    actions.protectedPaths.push(profile.root);
    await assert.rejects(removeBuild(profile,actions),/another build/);
    actions.protectedPaths.length = 0;
    actions.check = async()=>{
        await fs.unlink(path.join(profile.root,'..','.spaces-build.json'));
        return 'absent';
    };
    await assert.rejects(removeBuild(profile,actions),/changed/);
});
