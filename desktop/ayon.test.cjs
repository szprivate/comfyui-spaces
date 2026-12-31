const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {AyonSession} = require('./ayon.cjs');

function session(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaces-ayon-test-'));
    t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
    fs.writeFileSync(path.join(dir, 'context.json'), JSON.stringify({
        project:'Reel', folder:'/shots/sh010', task:'ai', unrelated:'ignored',
    }));
    return new AyonSession(dir);
}

test('Launcher exposes only context fields and named menu actions', t => {
    const s = session(t);
    assert.deepEqual(s.context, {project:'Reel',folder:'/shots/sh010',task:'ai'});
    assert.throws(() => s.action('run'));
    s.action('loader');
    const file = fs.readdirSync(s.root).find(name => name.startsWith('action-'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.root,file))), 'loader');
});

test('each request runs once and unknown operations stay out of the renderer', async t => {
    const s = session(t);
    let count = 0;
    for (const [op,id] of [['open','a'.repeat(32)],['unknown','b'.repeat(32)]]) {
        const request = 'request-' + id + '.json';
        s.send(request,{op,payload:{name:'workflow'}});
        const run = async (method,payload) => { count++; return [method,payload.name]; };
        await s.step(run);
        await s.step(run);
        const result = JSON.parse(fs.readFileSync(path.join(s.root,'result-' + id + '.json')));
        if (op === 'open') assert.deepEqual(result.value,['open','workflow']);
        else assert.match(result.error,/Unknown/);
        fs.unlinkSync(path.join(s.root,request));
    }
    assert.equal(count,1);
});
