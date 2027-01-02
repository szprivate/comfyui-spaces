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
        const remove = document.createElement('button');
        remove.className = 'remove';
        remove.textContent = 'Remove…';
        remove.setAttribute('aria-label','Remove '+name);
        remove.onclick = async () => {
            remove.disabled = true;
            try { await window.launcher.removeBuild(name); }
            finally { remove.disabled = false; }
        };
        div.append(edit,remove);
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
    document.getElementById('startup').hidden = !busy;
    document.getElementById('startup-status').textContent = busy ? text : '';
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
function readProfile() {
    if (!form.reportValidity()) return;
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
    return settings;
}
form.onsubmit = event => {
    event.preventDefault();
    const settings = readProfile();
    if (!settings) return;
    const requested = settings.setupAgent && !profiles.get(settings.installation)?.setupAgent;
    if ((offerAgent || requested) && settings.root && settings.autoStart) openAgent(settings);
    else window.launcher.start(settings);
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
byId('startup-log').onclick = () => window.launcher.log();
const setup = byId('setup');
const destination = byId('destination');
const hardware = byId('hardware');
const steps = byId('steps');
const message = byId('message');
let installing = false, updatingApp = false, page, offerAgent = false, agentProfile;

function showPage(name,title,back,next) {
    page = name;
    byId('setup-title').textContent = title;
    for (const id of ['choices','application','agent-options']) byId(id).hidden = id !== name;
    byId('clients').hidden = name !== 'clients' && name !== 'application';
    byId('back').textContent = back;
    byId('install').textContent = next;
    byId('back').hidden = !back;
    byId('install').hidden = byId('install').disabled = false;
    steps.hidden = byId('logs').hidden = byId('cancel').hidden = true;
    message.textContent = message.className = '';
    if (!setup.open) setup.showModal();
    setup.scrollTop = 0;
}
function openSetup() {
    showPage('choices','Install a new ComfyUI build','Use existing build','Install build');
    byId('browse').focus();
}
byId('new-build').onclick = openSetup;
byId('back').onclick = () => {
    setup.close();
    if (page === 'application') openSetup();
    if (page === 'agent-options') window.launcher.start(agentProfile);
};
setup.oncancel = event => { if (installing || page === 'application') event.preventDefault(); };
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
    steps.value = steps.max === 7 ? number - 1 : number;
    message.textContent = (steps.max === 7 ? number+' of 7 · ' : '') + label + '…';
});

function badge(row,text) {
    const tag = document.createElement('span');
    tag.className = 'setup-status';
    tag.dataset.state = text;
    tag.textContent = text;
    row.append(tag);
}
function field(parent,key,label,saved,provider=false) {
    const cell = document.createElement('div');
    const row = document.createElement('label');
    row.textContent = label;
    const input = document.createElement('input');
    input.type = 'password';
    input.autocomplete = 'new-password';
    input.dataset.key = key;
    if (saved) {
        badge(row,'Configured');
        input.disabled = true;
        input.placeholder = 'Existing value kept';
    }
    row.append(input);
    cell.append(row);
    if (provider) {
        const link = document.createElement('button');
        const action = key === 'HF_TOKEN' ? 'Create or manage token' : 'Create or manage key';
        link.type = 'button';
        link.className = 'provider-link';
        link.textContent = action+' →';
        link.setAttribute('aria-label',action+' for '+label+' in your browser');
        link.onclick = async () => {
            try { await window.launcher.openKeyPage(key); }
            catch { message.textContent = 'Could not open '+label+' in your browser.'; }
        };
        cell.append(link);
    }
    parent.append(cell);
}
function option(parent,id,name) {
    const row = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = id;
    row.append(box,' '+name);
    parent.append(row);
    return box;
}
for (const tab of document.querySelectorAll('#tabs button')) {
    tab.onclick = () => {
        for (const other of document.querySelectorAll('#tabs button')) {
            other.setAttribute('aria-pressed',String(other === tab));
            byId(other.dataset.tab).hidden = other !== tab;
        }
        byId('agent-fields').scrollTop = 0;
    };
}
function showTools(catalog) {
    document.querySelector('#tabs button').click();
    for (const id of ['providers','tools','features']) byId(id).replaceChildren();
    for (const id of ['mode','embedder']) {
        const select = byId(id);
        select.value = select.dataset.initial = catalog[id];
    }
    const configured = catalog.tools.filter(tool=>tool.state).length + catalog.otherServers.length;
    const keys = Object.values(catalog.providers).filter(key=>catalog.savedKeys.includes(key)).length;
    const summary = byId('agent-summary');
    summary.replaceChildren();
    for (const text of ['Agent · '+catalog.agent, keys+' of '+Object.keys(catalog.providers).length+' keys configured',
        configured+' MCP servers listed']) {
        const part = document.createElement('span');
        part.textContent = text;
        summary.append(part);
    }
    byId('install').textContent = ({'Installed':'Update Agent','Needs repair':'Repair Agent'})[catalog.agent] || 'Install Agent';
    byId('recipes').checked = false;
    byId('agent-start').checked = catalog.agent === 'Not installed' && !agentProfile.setupAgent ? true : agentProfile.agent;
    byId('recipe-label').hidden = true;
    for (const [label,key] of Object.entries(catalog.providers))
        field(byId('providers'),key,label,catalog.savedKeys.includes(key),true);
    for (const [id,label] of Object.entries(catalog.features)) {
        const box = option(byId('features'),id,id === 'claude_code_plugin' ?
            'Claude Code plugin with skills and its own MCP server (skip if already connected)' : label);
        if (catalog.installed.includes(id)) {
            box.checked = box.disabled = true;
            badge(box.parentElement,'Installed');
        }
    }
    if (catalog.otherServers.length) {
        const extra = document.createElement('small');
        extra.textContent = 'Custom servers · '+catalog.otherServers.join(', ');
        byId('tools').append(extra);
    }
    for (const tool of catalog.tools.sort((a,b)=>Number(!!b.state)-Number(!!a.state))) {
        const box = option(byId('tools'),tool.id,tool.name);
        if (tool.state) {
            box.disabled = tool.state !== 'Missing bundle';
            box.checked = tool.state === 'Configured';
            badge(box.parentElement,tool.state);
        }
        const info = document.createElement('small');
        info.textContent = tool.description;
        const inputs = document.createElement('div');
        inputs.className = 'grid';
        inputs.hidden = !box.checked;
        for (const f of tool.fields) field(inputs,f.key,f.label,catalog.savedKeys.includes(f.key));
        byId('tools').append(info,inputs);
        const updateRecipes = () => {
            byId('recipe-label').hidden = !catalog.tools.some(t=>t.recipe && checked('tools').includes(t.id));
        };
        if (tool.state === 'Configured' && tool.recipe) {
            const retry = option(byId('tools'),tool.id,'Include in setup recipes');
            retry.parentElement.className = 'retry-recipe';
            retry.onchange = updateRecipes;
        }
        box.onchange = () => {
            inputs.hidden = !box.checked;
            updateRecipes();
        };
    }
}
const checked = id => Array.from(byId(id).querySelectorAll('input:checked:not(:disabled)'),el=>el.value);
function agentChoices() {
    const keys = {};
    for (const el of byId('agent-fields').querySelectorAll('[data-key]:enabled')) {
        if (el.value.trim() && !el.closest('.grid').hidden) keys[el.dataset.key] = el.value.trim();
    }
    const change = id => byId(id).value === byId(id).dataset.initial ? '' : byId(id).value;
    return {keys,tools:checked('tools'),features:checked('features'),mode:change('mode'),
        embedder:change('embedder'),recipes:!byId('recipe-label').hidden && byId('recipes').checked};
}
setup.addEventListener('close', () => {
    if (!setup.open) for (const el of setup.querySelectorAll('[data-key]')) el.value = '';
});
async function openAgent(profile) {
    offerAgent = false;
    agentProfile = profile;
    showPage('agent-options','Set up the Spaces Agent','Skip and launch','Install Agent');
    byId('agent-summary').textContent = 'Checking the Agent installation…';
    byId('tabs').hidden = byId('agent-fields').hidden = true;
    byId('install').disabled = true;
    message.textContent = 'Loading available tools…';
    try {
        const catalog = await window.launcher.catalog(profile);
        if (!setup.open || page !== 'agent-options' || profile !== agentProfile) return;
        showTools(catalog);
        byId('tabs').hidden = byId('agent-fields').hidden = false;
        byId('install').disabled = false;
        message.textContent = '';
    } catch (e) {
        if (!setup.open || page !== 'agent-options' || profile !== agentProfile) return;
        byId('agent-summary').textContent = 'Installation status unavailable';
        message.className = 'error';
        message.textContent = e.message;
    }
}
byId('agent-config').onclick = () => {
    const profile = readProfile();
    if (profile) openAgent(profile);
};
function showClients(clients) {
    const list = byId('client-list');
    list.replaceChildren();
    for (const {id,name,found} of clients) {
        const input = option(list,id,name);
        input.checked = found;
        input.disabled = !found;
        const state = document.createElement('span');
        state.textContent = found ? 'Detected' : 'Not found';
        input.parentElement.append(state);
    }
}
byId('connect-clients').onclick = async () => {
    const {clients} = await window.launcher.options();
    showClients(clients);
    showPage('clients','Connect MCP clients','Cancel','Connect');
    byId('install').disabled = !checked('client-list').length;
};
byId('client-list').onchange = () => {
    if (page === 'clients') byId('install').disabled = !checked('client-list').length;
};
byId('install').onclick = async () => {
    if (page === 'connected') return setup.close();
    if (page === 'installed') return window.launcher.openInstalled();
    if (page === 'complete') {
        setup.close();
        window.launcher.start(agentProfile);
        return;
    }
    if (page === 'choices' && !destination.reportValidity()) return;
    const options = page === 'choices' ? {parent:destination.value.trim(),device:hardware.value} :
        ['application','clients'].includes(page) ? {action:page,clients:checked('client-list')} :
        {action:'agent',profile:agentProfile,choices:agentChoices()};
    installing = true;
    const heading = byId('setup-title').textContent;
    byId('cancel').hidden = byId('cancel').disabled = steps.hidden = false;
    byId('logs').hidden = page === 'application' && !options.clients.length;
    byId('clients').hidden = true;
    byId(page).hidden = byId('back').hidden = byId('install').hidden = true;
    byId('setup-title').textContent = page === 'choices' ? 'Installing ComfyUI' :
        page === 'application' ? (updatingApp ? 'Updating ' : 'Installing ') + document.title : page === 'clients' ? 'Connecting MCP clients' : 'Installing the Agent';
    message.className = '';
    steps.max = page === 'choices' ? 7 : 100;
    steps.value = 0;
    try {
        const result = await window.launcher.install(options);
        if (result.error) throw Error(result.error);
        if (page === 'application') {
            showPage('installed',document.title + (updatingApp ? ' updated' : ' is installed'),'','Continue in ' + document.title);
            message.textContent = [result.connections,updatingApp ? 'Select “Use existing build” to reopen your current ComfyUI installation.' : 'Next, select your ComfyUI build and configure the Agent.'].filter(Boolean).join('\n\n');
        } else if (page === 'clients') {
            showPage('connected','Spaces MCP','','Done');
            message.textContent = result.connections;
        } else if (page === 'choices') {
            await openAgent(result.profile);
        } else {
            agentProfile = {...agentProfile,setupAgent:true,agent:byId('agent-start').checked};
            showPage('complete','Agent setup complete','','Launch ' + document.title);
            message.textContent = (result.pending ? 'Some tools require additional setup. ' : '') +
                'Finish authorization in Settings → Spaces Agent → MCP servers.';
        }
    } catch (e) {
        if (page === 'application') byId('clients').hidden = false;
        byId('setup-title').textContent = heading;
        message.className = 'error';
        message.textContent = e.message;
        byId('back').hidden = byId(page).hidden = byId('install').hidden = false;
        steps.hidden = true;
        byId('install').textContent = 'Try again';
    } finally {
        installing = false;
        byId('cancel').hidden = true;
    }
};
window.launcher.options().then(({parent,devices,node,first,application,wizard,clients,installed,revision,checkout}) => {
    const running = byId('running-version');
    running.textContent = [document.title, revision || 'Revision unavailable', checkout].join(' · ');
    running.hidden = false;
    destination.value = parent;
    offerAgent = first || wizard;
    for (const [value,name] of Object.entries(devices)) hardware.add(new Option(name,value));
    byId('runtime').textContent = '✓  Node.js ' + (node || '') + ' ready';
    if (application) {
        showClients(clients);
        byId('app-folder').textContent = application;
        updatingApp = !!installed;
        if (updatingApp) byId('app-summary').textContent =
            'Copy this checkout into your installed app. “Run from checkout” opens it once and leaves the installed app unchanged.';
        const version = byId('app-version');
        version.textContent = [installed && 'Installed · ' + installed, revision && 'Checkout · ' + revision].filter(Boolean).join('   →   ');
        version.hidden = !version.textContent;
        const action = (updatingApp ? 'Update ' : 'Install ') + document.title;
        showPage('application',action,'Run from checkout',action);
    } else if (first) openSetup();
});

function settingsPage(name) {
    if (setup.open) return;
    for (const button of document.querySelectorAll('nav [data-page]'))
        button.setAttribute('aria-pressed',String(button.dataset.page === name));
    byId('engine').hidden = name !== 'engine';
    byId('connect-note').hidden = name === 'engine';
    window.launcher.select(name);
}
for (const button of document.querySelectorAll('nav [data-page]'))
    button.onclick = () => settingsPage(button.dataset.page);
byId('go-engine').onclick = () => settingsPage('engine');
window.launcher.onPage(settingsPage);
