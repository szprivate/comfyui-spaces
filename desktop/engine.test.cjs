const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const {once} = require('node:events');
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
