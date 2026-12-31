const form = document.querySelector('form');
const statusLine = document.querySelector('#state');
const picker = document.querySelector('#installations');
const userDir = form.elements.userDir;
const parentButton = document.querySelector('#parent');
const hint = document.querySelector('#user-hint');
function showUserFolder() {
    const root = userDir.value.trim().replace(/[\\/]+$/, '');
    const nested = /[\\/]default$/i.test(root);
    parentButton.hidden = !nested;
    hint.textContent = root ? (nested ? 'ComfyUI adds another default folder. ' : '') +
        'History folder · ' + root + (root.includes('\\') ? '\\default\\imageviewer' : '/default/imageviewer')
        : 'Choose the parent of default. ComfyUI adds default/imageviewer.';
    hint.style.color = nested ? '#ffc26b' : '';
    hint.style.overflowWrap = 'anywhere';
}
userDir.oninput = showUserFolder;
parentButton.onclick = () => {
    userDir.value = userDir.value.trim().replace(/default[\\/]*$/i,'');
    showUserFolder();
};
function populate(settings) {
    for (const field of form.elements) {
        if (!field.name) continue;
        const value = settings[field.name];
        if (field.type === 'checkbox') field.checked = value;
        else field.value = Array.isArray(value) ? JSON.stringify(value) : value || '';
    }
    showUserFolder();
}
const profiles = new Map();
const details = document.querySelector('details');
const chooser = document.querySelector('#chooser');
const builds = document.querySelector('#builds');
let active;
function select(name) {
    active = name;
    picker.value = name;
    populate(profiles.get(name) || {args:[],autoStart:true,stopOnExit:true,
        address:'http://127.0.0.1:8188', installation:''});
}
function editBuild(name) {
    select(name);
    details.open = true;
    form.elements.installation.focus();
    details.scrollIntoView({block:'start'});
}
picker.onchange = () => select(picker.value);
function card(profile) {
    const name = profile?.installation || '';
    const address = profile?.root || profile?.address;
    const div = document.createElement('div');
    div.className = profile ? 'build' : 'build new';
    const launch = document.createElement('button');
    launch.className = 'launch';
    launch.title = profile ? address : 'Add an existing ComfyUI installation';
    const label = document.createElement('span');
    const info = document.createElement('small');
    const title = document.createElement('strong');
    const location = document.createElement('small');
    title.textContent = name || 'Add build';
    if (profile) {
        info.textContent = profile.root ? (profile.python ? 'Local build' : 'Choose Python') : 'Server';
        if (profile.lastUsed && (profile.python || !profile.root)) {
            const days = Math.floor((Date.now() - profile.lastUsed)/86400000);
            info.textContent = days < 1 ? 'Used today' : days === 1 ? 'Used yesterday' : 'Used ' + days + ' days ago';
        }
        location.textContent = address.length > 27 ? '…' + address.slice(-26) : address;
        label.append(info);
    } else location.textContent = 'Local install or remote server';
    label.append(title,location);
    launch.append(label);
    div.append(launch);
    launch.onclick = () => {
        if (!profile || (profile.root && !profile.python && profile.autoStart)) return editBuild(name);
        select(name);
        form.requestSubmit();
    };
    if (profile) {
        const edit = document.createElement('button');
        edit.className = 'configure';
        edit.textContent = '⋯';
        edit.title = 'Edit ' + name;
        edit.setAttribute('aria-label',edit.title);
        edit.onclick = () => editBuild(name);
        div.append(edit);
    }
    builds.append(div);
}
for (const id of ['rescan','folder']) {
    document.getElementById(id).onclick = async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try { await window.launcher.scan(id === 'folder'); }
        finally { button.disabled = false; }
    };
}
window.launcher.ready(({text, error, edit, settings, installations}) => {
    statusLine.textContent = text;
    statusLine.classList.toggle('error', error);
    const busy = !(error || edit);
    for (const button of document.querySelectorAll('#chooser button,button[type=submit]')) button.disabled = busy;
    if (busy) return;
    chooser.hidden = false;
    profiles.clear();
    picker.replaceChildren();
    builds.replaceChildren();
    for (const profile of installations.sort((a,b) => (b.lastUsed || 0) - (a.lastUsed || 0))) {
        profiles.set(profile.installation,profile);
        picker.add(new Option(profile.installation,profile.installation));
        card(profile);
    }
    card(null);
    picker.add(new Option('Add installation…',''));
    if (active === undefined || error || (active && !profiles.has(active))) {
        active = settings.installation;
        select(profiles.has(active) ? active : '');
    } else picker.value = active;
    if (error) details.open = true;
    if (error) statusLine.scrollIntoView({block:'nearest'});
});
form.onsubmit = event => {
    event.preventDefault();
    const settings = {};
    for (const field of form.elements) {
        if (field.name) settings[field.name] = field.type === 'checkbox' ? field.checked : field.value.trim();
    }
    try { settings.args = JSON.parse(settings.args || '[]'); }
    catch { statusLine.textContent = 'Enter arguments as a JSON list, for example ["--cpu"].'; return; }
    if (picker.value !== settings.installation && profiles.has(settings.installation)
        && !confirm('Replace the saved settings for “' + settings.installation + '”?')) return;
    if (!parentButton.hidden && !confirm('ComfyUI will add another default folder. Continue with this location?')) return;
    active = settings.installation;
    window.launcher.start(settings);
};
for (const row of form.querySelectorAll('.folder')) {
    const field = row.querySelector('input');
    row.querySelector('button').onclick = async () => {
        const selected = await window.launcher.chooseFolder(field.value);
        if (selected) { field.value = selected; showUserFolder(); }
    };
}
document.querySelector('footer button[type=button]').onclick = () => window.launcher.log();

const byId = id => document.getElementById(id);
const setup = byId('setup');
const destination = byId('destination');
const hardware = byId('hardware');
const steps = byId('steps');
const message = byId('message');
let installing = false, completed;

function openSetup() {
    completed = null;
    byId('setup-title').textContent = 'Install a new ComfyUI build';
    byId('back').textContent = 'Use existing build';
    byId('install').textContent = 'Install build';
    byId('choices').hidden = false;
    steps.hidden = byId('logs').hidden = true;
    message.textContent = '';
    setup.showModal();
    byId('browse').focus();
}
byId('new-build').onclick = openSetup;
byId('back').onclick = () => setup.close();
setup.oncancel = event => { if (installing) event.preventDefault(); };
byId('browse').onclick = async () => {
    const folder = await window.launcher.chooseFolder(destination.value);
    if (folder) destination.value = folder;
};
byId('logs').onclick = () => window.launcher.log();
byId('cancel').onclick = () => {
    byId('cancel').disabled = true;
    message.textContent = 'Stopping setup…';
    window.launcher.cancel();
};
window.launcher.progress(({number,label}) => {
    steps.value = number - 1;
    message.textContent = number + ' of 7 · ' + label + '…';
});
byId('install').onclick = async () => {
    if (completed) {
        setup.close();
        window.launcher.start(completed);
        return;
    }
    if (!destination.reportValidity()) return;
    installing = true;
    byId('cancel').hidden = byId('cancel').disabled = byId('logs').hidden = steps.hidden = false;
    byId('choices').hidden = byId('back').hidden = byId('install').hidden = true;
    byId('setup-title').textContent = 'Installing ComfyUI';
    message.className = '';
    steps.value = 0;
    try {
        const result = await window.launcher.install({parent:destination.value.trim(),device:hardware.value});
        if (result.error) throw Error(result.error);
        completed = result.profile;
        steps.value = 7;
        byId('setup-title').textContent = completed.installation + ' is ready';
        message.textContent = 'Manager enabled · Python 3.12\n' + completed.root;
        byId('back').textContent = 'All builds';
        byId('install').textContent = 'Launch Spaces';
    } catch (e) {
        byId('setup-title').textContent = 'Setup incomplete';
        message.className = 'error';
        message.textContent = e.message;
        steps.hidden = true;
        byId('choices').hidden = false;
        byId('install').textContent = 'Try again';
    } finally {
        installing = false;
        byId('cancel').hidden = true;
        byId('back').hidden = byId('install').hidden = false;
    }
};
window.launcher.options().then(({parent,devices,node,first}) => {
    destination.value = parent;
    for (const [value,name] of Object.entries(devices)) hardware.add(new Option(name,value));
    byId('runtime').textContent = '✓  Node.js ' + (node || '') + ' ready';
    if (first) openSetup();
});
