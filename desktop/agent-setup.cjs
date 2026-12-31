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

async function catalog(profile) {
    const {stdout} = await execFile(buildPython(profile),[script,'--catalog'],{cwd:root,windowsHide:true});
    return JSON.parse(stdout);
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
module.exports = {catalog,setupAgent,python,root};
