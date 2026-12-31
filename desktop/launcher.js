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
let initialized = false;
window.launcher.ready(({text, error, edit, settings, installations}) => {
    statusLine.textContent = text;
    statusLine.classList.toggle('error', error);
    if (error || edit) {
        document.querySelector('details').open = true;
        statusLine.scrollIntoView({block:'nearest'});
    }
    for (const profile of [...installations, settings]) {
        const name = profile.installation;
        if (!profiles.has(name)) picker.add(new Option(name,name), initialized ? picker.lastElementChild : null);
        profiles.set(name,profile);
    }
    if (initialized) return;
    initialized = true;
    picker.add(new Option('Add installation…',''));
    picker.value = settings.installation;
    populate(settings);
    picker.onchange = () => {
        populate(profiles.get(picker.value) || {args:[],autoStart:true,stopOnExit:true,
            address:settings.address, installation:''});
        if (!picker.value) form.elements.installation.focus();
    };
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
