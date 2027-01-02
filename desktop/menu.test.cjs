const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {installMenu} = require('./menu.cjs');

function desktop(platform) {
    const calls = [];
    const app = new EventEmitter();
    app.getName = () => 'Spaces';
    app.quit = () => calls.push('quit');
    const win = {close:() => calls.push('close')};
    const Menu = {buildFromTemplate:items => items, setApplicationMenu:value => {Menu.current = value;}};
    installMenu({Menu,app,BrowserWindow:{getFocusedWindow:()=>win}}, () => calls.push('settings'),platform);
    const contents = new EventEmitter();
    contents.isFocused = () => true;
    app.emit('web-contents-created',{},contents);
    function press(key, extra = {}) {
        let handled = false;
        contents.emit('before-input-event',{preventDefault:()=>{handled=true;}},{key,type:'keyDown',control:true,...extra});
        return handled;
    }
    return {menu:Menu.current,calls,contents,press};
}

for (const platform of ['win32','linux']) {
    test(platform + ' has no native menu and keeps window shortcuts local', () => {
        const {menu,calls,press,contents} = desktop(platform);
        assert.equal(menu,null);
        assert.equal(press(','),true);
        assert.equal(press('W'),true);
        assert.equal(press('q'),platform === 'linux');
        assert.deepEqual(calls,platform === 'linux' ? ['settings','close','quit'] : ['settings','close']);
        for (const key of ['a','x','c','v','z','y','r','+']) assert.equal(press(key),false);
        for (const extra of [{type:'keyUp'},{control:false},{meta:true},{alt:true},{isComposing:true},{shift:true},{isAutoRepeat:true}])
            assert.equal(press('w',extra),false);
        contents.isFocused = () => false;
        assert.equal(press('w'),false);
    });
}

test('macOS exposes one short app menu and keeps native editing roles', () => {
    const {menu,calls,press} = desktop('darwin');
    assert.deepEqual(menu.map(item => item.label),['Spaces']);
    const items = menu[0].submenu;
    assert.deepEqual(items.filter(i => i.visible !== false).map(i => i.role || i.type || i.label),
        ['Engine settings…','separator','close','quit']);
    assert.equal(items[0].accelerator,'Cmd+,');
    items[0].click();
    assert.deepEqual(calls,['settings']);
    for (const role of ['undo','redo','cut','copy','paste','pasteAndMatchStyle','selectAll','hide','hideOthers','minimize'])
        assert.ok(items.some(i=>i.role === role && i.visible === false && i.acceleratorWorksWhenHidden));
    assert.equal(press('w'),false);
});
