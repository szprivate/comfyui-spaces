const form = document.querySelector('form');
const statusLine = document.querySelector('#state');
let initialized = false;
window.launcher.ready(({text, error, settings}) => {
    statusLine.textContent = text;
    statusLine.classList.toggle('error', error);
    if (error) {
        document.querySelector('details').open = true;
        statusLine.scrollIntoView({block:'nearest'});
    }
    if (initialized) return;
    initialized = true;
    for (const field of form.elements) {
        if (!field.name) continue;
        const value = settings[field.name];
        if (field.type === 'checkbox') field.checked = value;
        else field.value = Array.isArray(value) ? JSON.stringify(value) : value;
    }
});
form.onsubmit = event => {
    event.preventDefault();
    const settings = {};
    for (const field of form.elements) {
        if (field.name) settings[field.name] = field.type === 'checkbox' ? field.checked : field.value.trim();
    }
    try { settings.args = JSON.parse(settings.args || '[]'); }
    catch { statusLine.textContent = 'Enter arguments as a JSON list, for example ["--cpu"].'; return; }
    window.launcher.start(settings);
};
for (const row of form.querySelectorAll('.folder')) {
    const field = row.querySelector('input');
    row.querySelector('button').onclick = async () => {
        const selected = await window.launcher.chooseFolder(field.value);
        if (selected) field.value = selected;
    };
}
document.querySelector('footer button[type=button]').onclick = () => window.launcher.log();
