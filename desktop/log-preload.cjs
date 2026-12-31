const {ipcRenderer} = require('electron');

// Keep IPC in the isolated preload. Treat all third-party node output as text.
window.addEventListener('DOMContentLoaded', () => {
    const output = document.getElementById('output');
    const follow = document.getElementById('follow');
    const problem = document.getElementById('problem');
    const build = document.getElementById('build');
    const state = document.getElementById('state');
    document.getElementById('file').onclick = () => ipcRenderer.send('open-log-file');
    function bottom() { if (follow.checked) output.scrollTop = output.scrollHeight; }
    follow.onchange = bottom;
    output.onscroll = () => {
        follow.checked = output.scrollHeight - output.scrollTop - output.clientHeight < 4;
    };
    function report(message) {
        if (problem.textContent === (message || '')) return;
        problem.textContent = message || '';
        problem.hidden = !message;
    }
    async function update() {
        try {
            const data = await ipcRenderer.invoke('read-log');
            if (build.textContent !== (data.build || '')) build.textContent = data.build || '';
            if (state.dataset.status !== data.state) state.dataset.status = state.textContent = data.state;
            report(data.failure);
            if (data.reset) {
                output.replaceChildren();
                follow.checked = true;
            }
            if (data.text) {
                output.append(data.text);
                if (output.textContent.length > 512 * 1024)
                    output.textContent = output.textContent.slice(-256 * 1024);
                bottom();
            }
        } catch (e) { report(e.message); }
        setTimeout(update, 250);
    }
    update();
});
