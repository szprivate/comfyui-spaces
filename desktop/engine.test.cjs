const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const {once} = require('node:events');
const {LogTail} = require('./log.cjs');
const {Engine, config, command} = require('./engine.cjs');
const dir = require('node:os').tmpdir();
const path = require('node:path');

test('only loopback HTTP can launch a process', () => {
    assert.equal(config().port,'8188');
    assert.throws(() => config({address:'file:///etc'}));
    assert.throws(() => config({address:'http://u:p@localhost'}));
    assert.throws(() => command(config({address:'http://remote.test'})), /local HTTP/);
    assert.throws(() => config({args:'--cpu'}));
});
test('reuse a healthy server, refuse an unrelated listener, never kill either', async t => {
    let ready = true;
    const server = http.createServer((req,res) => res.end(JSON.stringify({ok:ready, service:'bepic_templates'})));
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(() => server.close());
    const c = config({address:'http://127.0.0.1:' + server.address().port});
    const engine = new Engine();
    engine.on('start', () => assert.fail('Reusing a server must not open the launch log'));
    const connect = () => engine.connect(c,()=>{},new AbortController().signal);
    assert.deepEqual(await connect(), {startedNow:false});
    assert.equal(engine.child,undefined);
    engine.stop();
    c.reuse = false;
    await assert.rejects(connect,/already running/);
    ready = false;
    await assert.rejects(connect,/without Spaces/);
});
test('start and stop an owned test engine', async t => {
    const root = fs.mkdtempSync(path.join(dir,'Spaces test '));
    const socket = http.createServer().listen(0,'127.0.0.1');
    await once(socket,'listening');
    const address = 'http://127.0.0.1:' + socket.address().port;
    socket.close();
    fs.writeFileSync(path.join(root,'main.py'),`import http.server,sys
class Handler(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  self.send_response(200)
  self.end_headers()
  self.wfile.write(b'{"ok":true,"service":"bepic_templates"}')
http.server.HTTPServer(('127.0.0.1',int(sys.argv[sys.argv.index('--port')+1])),Handler).serve_forever()`);
    const engine = new Engine(path.join(root,'test.log'));
    t.after(()=>{engine.stop(); fs.rmSync(root,{recursive:true,force:true});});
    const c = config({root,address,python:process.env.COMFYUI_PYTHON || '/usr/bin/python3'});
    assert.deepEqual(await engine.connect(c,()=>{},AbortSignal.timeout(10000)), {startedNow:true});
    assert.equal(engine.ready,true);
    const closed = once(engine.child,'close');
    engine.stop();
    await closed;
    assert.equal(engine.child,null);
});

test('folder overrides are optional and preserve paths with spaces', t => {
    const root = fs.mkdtempSync(path.join(dir, 'Spaces paths '));
    t.after(() => fs.rmSync(root, {recursive:true, force:true}));
    fs.writeFileSync(path.join(root, 'main.py'), '');
    const settings = {root, python:process.execPath, args:['--cpu']};
    const defaults = command(config(settings)).args;
    assert.ok(!defaults.some(arg => arg.endsWith('-directory')));
    for (const name of ['user','input','output']) {
        const folder = path.join(root, 'Shared ' + name);
        fs.mkdirSync(folder);
        settings[name+'Dir'] = folder;
    }
    const {args} = command(config(settings));
    for (const name of ['user','input','output']) {
        const i = args.indexOf('--' + name + '-directory');
        assert.ok(i > 0);
        assert.equal(args[i+1], settings[name+'Dir']);
    }
    assert.ok(args.includes('--cpu'));
    assert.throws(() => command(config({...settings, userDir:path.join(root,'main.py')})), /existing ComfyUI user folder/);
    assert.throws(() => command(config({...settings, outputDir:path.join(root,'missing')})), /existing ComfyUI output folder/);
});

test('reject ambiguous paths and duplicate flags, keep legacy extra arguments', () => {
    assert.throws(() => config({userDir:'relative'}), /absolute path/);
    for (const args of [['--input-directory',dir], ['--input-directory='+dir]]) {
        assert.deepEqual(config({args}).args,args);
        assert.throws(() => config({args,inputDir:dir}), /Remove --input-directory/);
    }
});

test('OAuth providers use HTTPS and localhost callbacks without opening arbitrary protocols', () => {
    const {allowedPopup} = require('./windows.cjs');
    const origin = 'http://127.0.0.1:8188';
    for (const url of ['about:blank',origin + '/', 'https://provider.test/oauth', 'http://localhost:5000/callback',
        'http://127.0.0.1:4567/', 'http://[::1]:9918']) assert.ok(allowedPopup(url,origin),url);
    for (const url of ['file:///tmp/test','javascript:void(0)','http://localhost.evil.test','https://user:pass@example.org',
        'data:text/html,hi','invalid']) assert.equal(allowedPopup(url,origin),false,url);
});

test('named installations accept existing engine settings', () => {
    assert.equal(config({}).installation, 'Default');
    assert.equal(config({installation:' Portable '}).installation,'Portable');
    assert.throws(() => config({installation:' '}),/Name this installation/);
});

const {discover,register,extensionArgs,interpreter} = require('./builds.cjs');

function fixtures(t) {
    const home = fs.mkdtempSync(path.join(dir,'Spaces discovery '));
    t.after(() => fs.rmSync(home,{recursive:true,force:true}));
    const touch = filename => {
        fs.mkdirSync(path.dirname(filename),{recursive:true});
        fs.writeFileSync(filename,'');
        return filename;
    };
    const build = (...parts) => {
        const root = path.join(home,...parts);
        for (const name of ['main.py','nodes.py','folder_paths.py']) touch(path.join(root,name));
        return root;
    };
    return {home,build,touch};
}

test('discovery finds independent local builds and skips models and incomplete installs', async t => {
    const {home,build,touch} = fixtures(t);
    const root = build('ComfyUI-Installs','portable','ComfyUI');
    const python = touch(path.join(root,'.venv','bin','python'));
    const second = build('ComfyUI-Installs','testing','ComfyUI');
    const py2 = touch(path.join(second,'venv','bin','python3'));
    build('ComfyUI-Installs','models','hidden');
    touch(path.join(home,'ComfyUI-partial','main.py'));
    const builds = await discover({home,roots:[home,root,path.join(home,'absent')],platform:'linux'});
    assert.equal(builds.length,2);
    assert.deepEqual(new Set(builds.map(b=>b.python)),new Set([python,py2]));
    assert.equal(builds.find(b=>b.python===python).installation,'portable');
    const saved = new Map([['portable',config({installation:'portable',root:second,outputDir:home})]]);
    assert.equal(register(saved,builds,config).length,1);
    assert.equal(register(saved,builds,config).length,0);
    assert.equal(saved.get('portable').outputDir,home);
    assert.equal(saved.get('portable 2').python,python);
    assert.equal(saved.get('portable 2').reuse,false);
});

test('Windows portable and macOS Desktop can keep Python outside the core directory',async t=>{
    const {home,build,touch} = fixtures(t);
    const portable = build('portable','ComfyUI');
    const python = touch(path.join(home,'portable','python_embeded','python.exe'));
    assert.equal(interpreter(portable,portable,'win32'),python);
    const base = path.join(home,'Documents','ComfyUI');
    const py = touch(path.join(base,'.venv','bin','python'));
    const root = build('Applications','ComfyUI.app','Contents','Resources','ComfyUI');
    const cfg = touch(path.join(home,'ComfyUI','config.json'));
    fs.writeFileSync(cfg,JSON.stringify({basePath:base}));
    const builds = await discover({home,appData:home,platform:'darwin',roots:[]});
    assert.equal(builds.length,1);
    assert.equal(builds[0].root,fs.realpathSync(root));
    assert.deepEqual(builds[0].args,['--base-directory',base]);
    assert.equal(builds[0].python,py);
});

test('external Spaces is loaded from a private node directory without editing the build', t => {
    const {home,build,touch} = fixtures(t);
    const root = build('ComfyUI');
    const source = path.join(home,'Spaces checkout');
    touch(path.join(source,'__init__.py'));
    const data = path.join(home,'Application Support');
    const [flag,yaml] = extensionArgs(root,[],data,source);
    assert.equal(flag,'--extra-model-paths-config');
    const {custom_nodes} = JSON.parse(fs.readFileSync(yaml,'utf8')).spaces;
    assert.equal(fs.realpathSync(path.join(custom_nodes,'comfyui-spaces')),fs.realpathSync(source));
    assert.equal(fs.existsSync(path.join(root,'custom_nodes')),false);
    assert.deepEqual(extensionArgs(root,[],data,source),[flag,yaml]);
    fs.mkdirSync(path.join(root,'custom_nodes'));
    fs.symlinkSync(source,path.join(root,'custom_nodes','spaces'),'junction');
    assert.deepEqual(extensionArgs(root,[],data,source),[]);
    touch(path.join(home,'existing','custom_nodes','other','__init__.py'));
    touch(path.join(home,'existing','custom_nodes','other','ComfyUI-ImageViewer','js','imageViewer.js'));
    assert.throws(()=>extensionArgs(root,['--base-directory',path.join(home,'existing')],data,source), /separate Spaces/);
});

test('launch log starts at spawn, keeps both streams on failure and resets for retry', async t => {
    const root = fs.mkdtempSync(path.join(dir,'Spaces launch '));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const file = path.join(root,'engine.log');
    fs.writeFileSync(file, 'previous launch 🚀\n');
    const engine = new Engine(file);
    let tail;
    engine.on('start', start => { tail = new LogTail(file, start); });
    async function run(script) {
        engine.start({root,python:process.execPath,args:['-e',script]});
        engine.child.ref();
        await once(engine.child,'close');
        return tail.read();
    }
    const failed = await run('console.log("init"); console.error("failed"); process.exitCode = 1');
    assert.match(engine.failure,/exited \(1\)/);
    assert.deepEqual(failed, {reset:true,text:'init\nfailed\n'});
    assert.deepEqual(await tail.read(), {});
    assert.deepEqual(await run('console.log("retry")'), {reset:true,text:'retry\n'});
    assert.match(fs.readFileSync(file,'utf8'), /previous launch.*\ninit\nfailed\nretry/);
});

test('log tail follows appended UTF-8, removes ANSI formatting and bounds large reads', async t => {
    const root = fs.mkdtempSync(path.join(dir,'Spaces follow '));
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const file = path.join(root,'engine.log');
    const tail = new LogTail(file);
    assert.deepEqual(await tail.read(), {});
    fs.writeFileSync(file,'\x1b[32mready\x1b[0m ');
    const split = Buffer.from('✓');
    fs.appendFileSync(file,split.subarray(0,1));
    assert.deepEqual(await tail.read(),{reset:true,text:'ready '});
    fs.appendFileSync(file,split.subarray(1));
    assert.deepEqual(await tail.read(),{reset:false,text:'✓'});
    fs.appendFileSync(file,'x'.repeat(1024*1024)+'last');
    const {text,reset} = await tail.read();
    assert.ok(reset && text.length <= 256 * 1024 && text.endsWith('last'));
    fs.writeFileSync(file,'truncated');
    assert.deepEqual(await tail.read(),{reset:true,text:'truncated'});
});

test('only the active workspace can attach a sandboxed settings pane, reused until close', () => {
    const {EventEmitter} = require('node:events');
    const launcher = {getContentSize:()=>[970,720],isDestroyed:()=>false,contentView:{
        addChildView:v=>{launcher.pane=v;}, removeChildView:()=>{launcher.pane=null;}
    }};
    const messages=[];
    const host={webContents:{send:(...msg)=>messages.push(msg),getURL:()=>'http://127.0.0.1:8188/'}};
    class Pane {
        constructor(opts) {this.webContents=opts.webContents;}
        setBounds(rect) {this.rect=rect;}
        setVisible(on) {this.visible=on;}
    }
    const prefs = require('./preferences.cjs').preferences(()=>launcher,()=>host,Pane,
        (view,origin,child)=>{assert.equal(origin,'http://127.0.0.1:8188');assert.ok(child);});
    const details={frameName:'spaces-preferences',url:'about:blank'};
    assert.equal(prefs.open(host,details).action,'deny');
    prefs.select('agent');
    assert.equal(prefs.open({},details).action,'deny');
    assert.equal(prefs.open(host,{...details,url:'https://example.com/'}).action,'deny');
    assert.equal(prefs.open(host,{...details,frameName:'another'}),null);
    const wc=Object.assign(new EventEmitter(),{focus(){},isDestroyed:()=>false,close(){this.emit('destroyed');}});
    assert.equal(prefs.open(host,details).createWindow({webContents:wc}),wc);
    assert.deepEqual(launcher.pane.rect,{x:0,y:72,width:970,height:648});
    prefs.select('engine');
    assert.equal(launcher.pane.visible,false);
    prefs.select('hotkeys');
    assert.equal(launcher.pane.visible,true);
    assert.equal(prefs.open(host,details).action,'deny');
    assert.deepEqual(messages,[['show-preferences','agent'],['show-preferences','hotkeys']]);
    prefs.close();
    assert.equal(launcher.pane,null);
});
