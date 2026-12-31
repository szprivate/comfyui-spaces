const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const {detect,connect} = require('./mcp-clients.cjs');

test('macOS detects GUI applications and the native Claude CLI outside PATH',()=>{
    const home = path.resolve('Test User');
    const files = ['/Applications/Codex.app',path.join(home,'Applications/Claude.app'),
        path.join(home,'.local/bin/claude')];
    const found = detect({home,platform:'darwin',env:{},exists:file=>files.includes(file)});
    assert.deepEqual(found.map(c=>c.id),['codex','code','desktop']);
    assert.equal(found[2].file,path.join(home,'Library/Application Support/Claude/claude_desktop_config.json'));
});

test('Windows npm and redirected settings paths',()=>{
    const home = path.resolve('User');
    const env = {APPDATA:path.join(home,'Roaming'),CODEX_HOME:path.join(home,'Custom'),
        CLAUDE_CONFIG_DIR:path.join(home,'code'),PATH:path.join(home,'bin')};
    const files = ['Roaming/npm/node_modules/@anthropic-ai/claude-code/cli.js','bin/node.exe',
        'Custom/config.toml','Roaming/Claude'].map(f=>path.join(home,f));
    const found = detect({home,platform:'win32',env,exists:file=>files.includes(file)});
    assert.equal(found[0].file,files[2]);
    assert.deepEqual(found[1].cli,[files[1],files[0]]);
    assert.equal(found[1].settings,path.join(env.CLAUDE_CONFIG_DIR,'settings.json'));
    assert.equal(found[2].file,path.join(files[3],'claude_desktop_config.json'));
});

test('no clients or opting out skips all downloads and client writes',async()=>{
    assert.deepEqual(detect({home:os.tmpdir(),env:{},platform:'linux',exists:()=>false}),[]);
    assert.equal(await connect([],{clients:[{id:'desktop'}]}),'');
});

test('one isolated runtime, checked before registering only selected clients',async t=>{
    const data = await fs.mkdtemp(path.join(os.tmpdir(),'Spaces MCP '));
    t.after(()=>fs.rm(data,{recursive:true,force:true}));
    const calls = [], progress = [];
    const result = await connect(['codex','desktop'],{source:__dirname,data,
        clients:[{id:'codex'},{id:'code'},{id:'desktop'}],signal:new AbortController().signal,
        progress:n=>progress.push(n),write:()=>{},tool:async()=> 'uv',
        run:async(file,args,cwd,signal,write,input)=>{
            calls.push(input ? JSON.parse(input).id : args.includes('--check')?'check':args[0]);
            if (input && JSON.parse(input).id==='codex') throw Error('private data');
            if (input) write('connected');
        }});
    assert.deepEqual(calls,['venv','pip','check','codex','desktop']);
    assert.equal(progress.at(-1),100);
    assert.match(result,/Codex — registration failed/);
    assert.match(result,/Claude Desktop — connected/);
    assert.doesNotMatch(result,/private data/);
});
