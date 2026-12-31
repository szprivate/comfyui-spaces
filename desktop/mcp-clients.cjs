const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {pythonTool, execute} = require('./installer.cjs');

const names = {codex:'Codex', code:'Claude Code', desktop:'Claude Desktop'};
function detect({home=os.homedir(), platform=process.platform, env=process.env, exists=fs.existsSync}={}) {
    const win = platform === 'win32', mac = platform === 'darwin';
    const local = env.LOCALAPPDATA || path.join(home,'AppData','Local');
    const roaming = env.APPDATA || path.join(home,'AppData','Roaming');
    const config = env.XDG_CONFIG_HOME || path.join(home,'.config');
    const dirs = [...(env.PATH || '').split(path.delimiter).filter(d=>path.isAbsolute(d)),
        path.join(home,'.local','bin'), path.join(home,'.volta','bin'),
        ...(win ? [path.join(roaming,'npm'),path.join(local,'Microsoft','WindowsApps')] :
            ['/opt/homebrew/bin','/usr/local/bin','/usr/bin'])];
    function binary(name) {
        return dirs.map(d=>path.join(d,win ? name+'.exe' : name)).find(exists);
    }
    function app(name) {
        return mac && ['/Applications',path.join(home,'Applications')].some(d=>exists(path.join(d,name+'.app')));
    }
    const clients = [];
    const codex = path.resolve(env.CODEX_HOME || path.join(home,'.codex'),'config.toml');
    if (exists(codex) || binary('codex') || app('Codex') ||
        (win && (exists(path.join(roaming,'Codex')) || dirs.some(dir=>exists(path.join(dir,'codex.cmd'))))))
        clients.push({id:'codex',file:codex});

    const claude = binary('claude');
    let cli = claude && [claude];
    if (!cli && win) {
        // npm shims are batch files. Invoke the JS entry directly without a shell.
        const js = dirs.map(d=>path.join(d,'node_modules','@anthropic-ai','claude-code','cli.js')).find(exists);
        const node = binary('node');
        if (js && node) cli = [node,js];
    }
    if (cli) clients.push({id:'code',cli,
        file:env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR,'.claude.json') : path.join(home,'.claude.json'),
        settings:path.join(env.CLAUDE_CONFIG_DIR || path.join(home,'.claude'),'settings.json')});

    let desktop = path.join(win ? roaming : mac ? path.join(home,'Library','Application Support') : config,'Claude');
    if (win) {
        const packages = path.join(local,'Packages');
        try {
            const store = fs.readdirSync(packages).filter(n=>/^Claude_/i.test(n))
                .map(n=>path.join(packages,n,'LocalCache','Roaming','Claude')).find(exists);
            if (store && !exists(path.join(desktop,'claude_desktop_config.json'))) desktop = store;
        } catch { /* No Store installation. */ }
    }
    if (exists(desktop) || app('Claude') || (win && exists(path.join(local,'AnthropicClaude','claude.exe'))) ||
        (platform === 'linux' && binary('claude-desktop')))
        clients.push({id:'desktop',file:path.join(desktop,'claude_desktop_config.json')});
    return clients;
}

function choices() {
    const found = detect();
    return Object.entries(names).map(([id,name])=>({id,name,found:found.some(c=>c.id===id)}));
}

async function connect(selected, {source,data,signal,progress,write,run=execute,tool=pythonTool,clients=detect()}) {
    const targets = clients.filter(c=>selected.includes(c.id));
    if (!targets.length) return selected.length ? 'No selected clients found. Check Engine settings and retry.' : '';
    const root = path.join(source,'agentY-mcp');
    const launcher = path.join(source,'desktop','spaces_mcp.py');
    const profile = path.join(data,'engine.json');
    const venv = path.join(data,'mcp-venv');
    const python = path.join(venv,process.platform==='win32'?'Scripts/python.exe':'bin/python');
    const command = (file,args,cwd=root) => run(file,args,cwd,signal,write);
    const results = [];
    try {
        progress(5,'Preparing Spaces MCP');
        const temp = await fs.promises.mkdtemp(path.join(data,'.mcp-'));
        try {
            const uv = await tool(temp,command,signal);
            if (!fs.existsSync(python))
                await command(uv,['venv','--managed-python','--python','3.12',venv]);
            progress(25,'Installing MCP dependencies');
            await command(uv,['pip','install','--python',python,'-r','requirements-plugin.txt']);
        } finally { await fs.promises.rm(temp,{recursive:true,force:true}); }
        progress(60,'Checking the Spaces MCP server');
        await command(python,['-I',launcher,profile,'--check']);
    } catch (e) {
        write('Spaces MCP setup failed: '+e.message+'\n');
        return signal.aborted ? 'Spaces MCP setup cancelled.' : 'Spaces MCP setup failed. Open the engine log and retry in Engine settings.';
    }
    for (const [i,client] of targets.entries()) {
        if (signal.aborted) { results.push('Remaining connections cancelled.'); break; }
        progress(70+Math.floor(i*30/targets.length),'Connecting '+names[client.id]);
        let result = '';
        try {
            await run(python,['-I',path.join(source,'desktop','register_mcp.py'),profile],root,
                signal,chunk=>{ result += chunk.toString(); },JSON.stringify(client));
        } catch {
            result = signal.aborted ? 'cancelled' : 'registration failed. Retry in Engine settings';
        }
        results.push(names[client.id]+' — '+result.trim());
    }
    progress(100,'Finished MCP setup');
    return results.join('\n')+'\nRestart connected clients to load Spaces.';
}
module.exports = {detect,choices,connect};
