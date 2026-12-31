import {app} from "../../scripts/app.js";
import {VIEWER_ACTIONS, VIEWER_CMD_PREFIX, VIEWER_TARGET_ID, comboKey, keybindingStore,
    USER_BINDINGS_SETTING as NEW, UNSET_BINDINGS_SETTING as UNSET, effectiveMap,
    invalidateKeymapCache} from "./imageViewer_keymap.js";

const plain = a => JSON.parse(JSON.stringify(a));
const values = a => Object.values(a || {}).filter(Boolean);
const viewer = new Map(VIEWER_ACTIONS.map(a=>[a.id,a]));
const matches = (a,b) => a.commandId === b.commandId && comboKey(a.combo) === comboKey(b.combo);
const original = a => ({commandId:a.id,combo:a.combo,targetElementId:VIEWER_TARGET_ID});

// Include scoped actions even when ComfyUI registered a different owner for
// that key (e.g. R in Viewer and 3D). Never collapse them into one shortcut.
export function readBindings() {
    const em = app.extensionManager;
    const store = keybindingStore();
    const registry = em._p?._s?.get("command") || em.command;
    const commands = new Map();
    function add(id,label) {
        if (!id || commands.has(id)) return;
        const spaces = id.startsWith(VIEWER_CMD_PREFIX) || id.startsWith("sztoolset.");
        const title = String(label || id).replace(/^Spaces:\s*/,"");
        commands.set(id,{id,label:title,spaces,bindings:[],defaults:[]});
    }
    for (const a of VIEWER_ACTIONS) add(a.id,a.label);
    for (const c of values(registry?.commands)) {
        try { add(c.id,typeof c.label === "function" ? c.label() : c.label); }
        catch { add(c.id); }
    }
    const saved = plain({[NEW]:em.setting.get(NEW) || [],[UNSET]:em.setting.get(UNSET) || []});
    const live = values(store?.keybindings);
    if (!live.length) for (const id of commands.keys()) {
        const hit = store?.getKeybindingByCommandId?.(id);
        if (hit) live.push(hit);
    }
    const put = (b,field) => {
        if (!b?.commandId || !b.combo?.key) return;
        add(b.commandId);
        const list = commands.get(b.commandId)[field];
        if (!list.some(x=>matches(x,b))) list.push(b);
    };
    for (const a of VIEWER_ACTIONS) if (a.combo) put(original(a),"defaults");
    for (const b of saved[UNSET]) put(b,"defaults");
    for (const b of live) if (!saved[NEW].some(x=>matches(x,b))) put(b,"defaults");
    for (const b of [...live,...saved[NEW]]) if (!viewer.has(b.commandId)) put(b,"bindings");
    for (const hits of effectiveMap().values()) for (const {action,combo} of hits)
        put({commandId:action.id,combo},"bindings");
    const Binding = live.find(b=>typeof b.equals === "function")?.constructor;
    return {commands:[...commands.values()], saved, store, Binding};
}

export function conflicts(snapshot, id, combo) {
    return snapshot.commands.filter(c=>c.id !== id && c.bindings.some(b=>comboKey(b.combo) === comboKey(combo)));
}

// Edit one binding at a time. Reset restores the defaults of just this action.
// Re-read on save so edits in ComfyUI's native editor cannot be overwritten.
export async function writeBinding(id, old, combo, reset = false) {
    const snapshot = readBindings();
    const {saved,store,Binding} = snapshot;
    const action = snapshot.commands.find(c=>c.id === id);
    if (!action || (old && !action.bindings.some(b=>matches(b,old))))
        throw Error("Bindings changed. Select the command again.");
    // Current frontends expose setMany on the backing setting store only.
    const em = app.extensionManager;
    const setting = em._p?._s?.get("setting") || em.setting;
    if (!store || !Binding || !(store.applySavedChoices || store.restoreSavedChoices))
        throw Error("This ComfyUI frontend lacks live keybinding support. Update the frontend to edit hotkeys.");
    if (combo && action.bindings.some(b=>comboKey(b.combo) === comboKey(combo)))
        throw Error("This command already has that shortcut.");
    const restored = reset ? action.defaults : [];
    for (const target of reset ? restored : combo ? [{combo}] : []) {
        const taken = conflicts(snapshot,id,target.combo);
        // Scoped factory assignments may legitimately share a default.
        if (taken.some(c=>!reset || !c.defaults.some(b=>comboKey(b.combo) === comboKey(target.combo))))
            throw Error("Already assigned to " + taken.map(c=>c.label).join(", ") + ".");
    }
    const keep = b=>reset ? b.commandId !== id : !old || !matches(old,b);
    const next = {[NEW]:saved[NEW].filter(keep),[UNSET]:saved[UNSET].filter(keep)};
    if (!reset) {
        if (old) {
            const def = action.defaults.find(b=>matches(b,old));
            if (def) next[UNSET].push(def);
        }
        if (combo) {
            const def = action.defaults.find(b=>comboKey(b.combo) === comboKey(combo));
            if (def) next[UNSET] = next[UNSET].filter(b=>!matches(def,b));
            else next[NEW].push({commandId:id, combo});
        }
    }
    function apply(data) {
        const choices = {newBindings:data[NEW].map(b=>new Binding(b)),unsetBindings:data[UNSET].map(b=>new Binding(b))};
        const result = store.applySavedChoices ? store.applySavedChoices(choices) : store.restoreSavedChoices(choices);
        if (result?.ok === false) throw Error("ComfyUI found conflicting bindings. No shortcut was changed.");
    }
    async function persist(data) {
        if (setting.setMany) await setting.setMany(plain(data));
        else for (const key of [NEW,UNSET]) await setting.set(key,plain(data[key]));
    }
    apply(next);
    try { await persist(next); }
    catch (e) {
        apply(saved);
        try { await persist(saved); } catch { /* The settings server may still be offline. */ }
        throw e;
    } finally { invalidateKeymapCache(); }
}
