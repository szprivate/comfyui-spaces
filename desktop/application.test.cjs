const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const {locations,installApplication,installedRevision,sourceRevision} = require('./application.cjs');
const {setupAgent} = require('./agent-setup.cjs');

for (const platform of ['linux','win32','darwin']) {
    test('install and update a user application on '+platform, async t => {
        const home = await fs.mkdtemp(path.join(os.tmpdir(),'Spaces test '));
        t.after(()=>fs.rm(home,{recursive:true,force:true}));
        const source = path.join(home,'checkout');
        const target = locations(home,path.join(home,'data'),platform,{});
        const mac = platform === 'darwin';
        const runtime = path.join(home,'dist');
        const resources = path.join(runtime,target.resources);
        await fs.mkdir(resources,{recursive:true});
        const binary = mac ? 'Contents/MacOS/Electron' : platform==='win32' ? 'electron.exe':'electron';
        await fs.mkdir(path.dirname(path.join(runtime,binary)),{recursive:true});
        await fs.writeFile(path.join(runtime,binary),'runtime');
        await fs.mkdir(path.join(source,'desktop'),{recursive:true});
        const main = path.join('desktop','main.cjs');
        const toolbar = path.join('ComfyUI-ImageViewer','vcam','timeline.js');
        await fs.mkdir(path.dirname(path.join(source,toolbar)),{recursive:true});
        await fs.writeFile(path.join(source,toolbar),'old toolbar');
        const mirror = path.join('agentY-core','comfyui_workflow_templates_official','templates');
        const template = path.join(mirror,'api_bfl_flux_video_upscale.json');
        const index = path.join(mirror,'index.json');
        const state = path.join('agentY-core','config','official_templates_sync.json');
        await fs.mkdir(path.join(source,mirror),{recursive:true});
        await fs.mkdir(path.dirname(path.join(source,state)),{recursive:true});
        await fs.writeFile(path.join(source,template),'{"version":1}');
        await fs.writeFile(path.join(source,index),'["api_bfl_flux_video_upscale"]');
        await fs.writeFile(path.join(source,state),'{"templates_version":"bundled"}');
        await fs.writeFile(path.join(source,main),'entry');
        await fs.writeFile(path.join(source,'desktop/Spaces.icns'),'icon');
        await fs.writeFile(path.join(source,'.env'),'private');
        await exec('git',['init'],{cwd:source});
        await exec('git',['add','.'],{cwd:source});
        const commands=[],progress=[];
        const options = {source,resources,platform,signal:new AbortController().signal,
            progress:n=>progress.push(n),run:async(file,args)=>{
                commands.push(file);
                if(file.endsWith('ditto'))await fs.cp(args[0],args[1],{recursive:true});
            },shell:{writeShortcutLink(file,mode,opts){
                assert.equal(opts.target,path.join(target.folder,target.binary));
                commands.push('shortcut');
                return true;
            }}};
        assert.equal(await installedRevision(target),null);
        const installed = await installApplication(target,options);
        assert.equal(await installedRevision(target),'Revision unavailable');
        assert.equal(await fs.readFile(installed,'utf8'),'runtime');
        assert.equal(await fs.readFile(path.join(target.code,main),'utf8'),'entry');
        assert.equal(progress.at(-1),100);
        await assert.rejects(fs.access(path.join(target.code,'.env')));
        if (mac) assert.equal(commands.at(-1),'/usr/bin/codesign');
        if (platform==='linux')assert.ok((await fs.readFile(target.shortcut,'utf8')).includes(installed));
        if (platform==='win32')assert.ok(commands.includes('shortcut'));
        const env = path.join(target.code,'.env');
        await fs.writeFile(env,'kept');
        // A pull alone does not refresh the app. Simulate the legacy marker
        // and verify that updating replaces the headset assets in the profile.
        await fs.writeFile(path.join(target.folder,target.resources,'app','spaces-installed'),'Spaces Desktop\n');
        assert.equal(await installedRevision(target),'Revision unavailable');
        await fs.writeFile(path.join(source,main),'updated');
        await fs.writeFile(path.join(source,template),'{"version":2}');
        const current = await fs.readFile(path.join(__dirname,'..',toolbar),'utf8');
        await fs.writeFile(path.join(source,toolbar),current);
        await exec('git',['-c','user.name=Test','-c','user.email=test@example.com','-c','commit.gpgsign=false',
            'commit','-am','Update toolbar'],{cwd:source});
        const revision = await sourceRevision(source);
        assert.match(revision,/ · [0-9a-f]{7,}$/);
        assert.equal(await fs.readFile(path.join(target.code,toolbar),'utf8'),'old toolbar');
        // Agent startup can replace the index and prune tracked templates
        // that are absent from this user's running ComfyUI build.
        await fs.unlink(path.join(source,template));
        await fs.writeFile(path.join(source,index),'[]');
        await fs.writeFile(path.join(source,state),'{"templates_version":"local"}');
        await installApplication(target,options);
        assert.equal(await fs.readFile(path.join(target.code,template),'utf8'),'{"version":2}');
        assert.equal(await fs.readFile(path.join(target.code,index),'utf8'),'["api_bfl_flux_video_upscale"]');
        assert.equal(await fs.readFile(path.join(target.code,state),'utf8'),'{"templates_version":"bundled"}');
        await assert.rejects(fs.access(path.join(source,template)),{code:'ENOENT'});
        assert.equal(await fs.readFile(path.join(source,index),'utf8'),'[]');
        assert.equal(await installedRevision(target),revision);
        assert.equal(await fs.readFile(path.join(target.code,toolbar),'utf8'),current);
        assert.equal(await fs.readFile(env,'utf8'),'kept');
        assert.equal(await fs.readFile(path.join(target.code,main),'utf8'),'updated');
        await fs.unlink(path.join(target.folder,target.resources,'app','spaces-installed'));
        await assert.rejects(installApplication(target,options),/unrelated application/);
    });
}

test('Agent keys go to configuration stdin only, never command lines or logs',async()=>{
    const choices={keys:{OPENAI_API_KEY:'synthetic-secret'}};
    const log=[],calls=[],progress=[];
    const result=await setupAgent({python:process.execPath},choices,{
        signal:new AbortController().signal,progress:n=>progress.push(n),write:b=>log.push(b),
        run:async(file,args,cwd,signal,write,input)=>{
            calls.push([file,args]);
            if(input){
                assert.deepEqual(JSON.parse(input),choices);
                write('synthetic-secret\nSPACES_SETUP_OK\n');
            }else write('Installing packages');
        }
    });
    assert.equal(result.pending,false);
    assert.deepEqual(progress,[5,35,70,100]);
    assert.ok(!JSON.stringify({log,calls}).includes('synthetic-secret'));
});
