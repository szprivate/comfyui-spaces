const path = require('node:path');
const fs = require('node:fs');
const {promisify} = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const {checkout,interpreter} = require('./builds.cjs');
const {execute} = require('./installer.cjs');
const {config} = require('./engine.cjs');
const root = path.join(checkout,'agentY');
const python = path.join(root,'.venv',process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const script = path.join(root,'scripts','spaces_setup.py');

function buildPython(profile) {
    const c = config(profile);
    const file = c.python || (c.root && interpreter(c.root));
    if (!c.local || !file || !path.isAbsolute(file) || !fs.existsSync(file))
        throw Error('Select a local build and its Python in Engine settings.');
    return file;
}

// Only these fixed provider pages may be opened from the setup renderer.
const keyPages = new Map([
    ['ANTHROPIC_API_KEY','https://console.anthropic.com/settings/keys'],
    ['OPENAI_API_KEY','https://platform.openai.com/api-keys'],
    ['GEMINI_API_KEY','https://aistudio.google.com/apikey'],
    ['DASHSCOPE_API_KEY','https://modelstudio.console.alibabacloud.com/?tab=model#/api-key'],
    ['HF_TOKEN','https://huggingface.co/settings/tokens'],
    ['COMFYUI_API_KEY','https://platform.comfy.org/profile/api-keys']
]);

async function catalog(profile) {
    const present = fs.existsSync(python);
    const opts = {cwd:root,windowsHide:true,timeout:15000};
    const read = async executable => {
        const {stdout} = await execFile(executable,[script,'--catalog'],opts);
        return JSON.parse(stdout);
    };
    if (present) {
        try {
            const info = await read(python);
            const ready = await execFile(python,['scripts/check_env.py','--quiet'],opts).then(()=>true,()=>false);
            return {...info,agent:ready ? 'Installed' : 'Needs repair'};
        } catch { /* A damaged environment can still be repaired via the build Python. */ }
    }
    const build = buildPython(profile);
    try {
        return {...await read(build),agent:present || fs.existsSync(path.join(root,'.venv')) ? 'Needs repair' : 'Not installed'};
    } catch {
        throw Error('Could not read the Agent configuration. Check the build Python and local JSON files.');
    }
}

async function setupAgent(profile, choices, {signal,progress,write,run=execute}) {
    progress(5,'Creating the isolated Agent environment');
    await run(buildPython(profile),['-u',path.join(checkout,'install.py'),'agent','--non-interactive'],
        checkout,signal,chunk => {
            write(chunk);
            if (/installing|resolving|syncing|collecting/i.test(chunk.toString()))
                progress(35,'Installing Agent dependencies');
        });
    progress(70,'Saving Agent settings and configuring selected tools');
    // Credentials travel only through stdin. Recipe output may contain private
    // service details, so never forward this process's streams to the engine log.
    let result = '';
    try {
        await run(python,['-u',script,'--desktop'],root,signal,chunk => {
            result = (result + chunk.toString()).slice(-512);
        },JSON.stringify(choices));
    } catch (error) {
        signal.throwIfAborted();
        throw Error('Could not save Agent settings. Check the local Agent configuration and try again.');
    }
    progress(100,'Agent setup complete');
    return {pending:!result.includes('SPACES_SETUP_OK')};
}
module.exports = {catalog,setupAgent,python,root,keyPages};
