const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {checkout,extensionArgs} = require('./builds.cjs');

function installer(python, action, agent, log, signal) {
    const args = ['-u',path.join(checkout,'install.py'),action,'--non-interactive'];
    if (agent) args.push('--agent');
    if (/python_embed+ed/i.test(python)) args.unshift('-s');
    return new Promise((resolve,reject) => {
        const fd = fs.openSync(log,'a',0o600);
        try {
            const proc = spawn(python,args,{cwd:checkout,signal,windowsHide:true,stdio:['ignore',fd,fd]});
            proc.once('error',reject);
            proc.once('close',code => resolve(code === 0));
        } finally { fs.closeSync(fd); }
    });
}

async function prepare(cmd, profile, data, log, status, signal, confirm) {
    const extra = extensionArgs(cmd.root,profile.args,data);
    if (!extra.length) return;
    status('Checking Spaces dependencies for ' + profile.installation + '…');
    const agent = profile.setupAgent || profile.agent;
    if (!await installer(cmd.python,'check',agent,log,signal)) {
        signal.throwIfAborted();
        if (!await confirm(cmd,agent)) throw Error('Setup cancelled. Choose a build to try again.');
        status('Installing Spaces dependencies… You can follow progress in the engine log.');
        if (!await installer(cmd.python,'install',agent,log,signal))
            throw Error('Setup failed. Open the engine log for details.');
    }
    cmd.args.push(...extra);
}

module.exports = {prepare};
