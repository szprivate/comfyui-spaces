import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../js/szCanvasMultiConnect.js", import.meta.url), "utf8")
    .replace('import { app } from "../../scripts/app.js";', "");

function canvas(inputs, sources, enabled = true) {
    const origin = { id: 1, outputs: [{ type: inputs[0] }] };
    const target = { id: 2, inputs: inputs.map(type => ({ type, link: null })),
        outputs: [{ type: inputs[0] }] };
    target.inputs[0].link = 10;
    const calls = [];
    const selected = { 1: origin, 2: target };
    sources.forEach((types, i) => {
        const id = i + 3;
        selected[id] = {
            id, pos: [0, i], outputs: types.map(type => ({ type })),
            connect(output, node, index) {
                assert.equal(node, target);
                assert.equal(node.inputs[index].link, null);
                calls.push([id, output, index]);
                node.inputs[index].link = id;
                node.grow?.(index);
            },
        };
    });
    let drop;
    const events = { addEventListener(name, fn) {
        assert.equal(name, "link-created");
        drop = () => fn({ detail: { origin_id: 1, target_id: 2, target_slot: 0 } });
    } };
    const app = {
        registerExtension(ext) { ext.setup(); },
        canvas: { selected_nodes: selected, linkConnector: { events }, setDirty() {} },
        graph: { getNodeById: id => selected[id] },
        ui: { settings: { getSettingValue: () => enabled } },
    };
    const LiteGraph = { isValidConnection: (a, b) => a === "*" || b === "*" || b.split(",").includes(a) };
    runInNewContext(script, { app, window: { LiteGraph } });
    return { drop, calls, selected, target };
}

test("fixed sockets follow canvas order and skip occupied slots, including link zero", () => {
    const { drop, calls, selected, target } = canvas(Array(4).fill("IMAGE"), Array(3).fill(["IMAGE"]));
    target.inputs[1].link = 0;
    selected[5].pos = [0, -1];
    drop();
    assert.deepEqual(calls, [[5, 0, 2], [3, 0, 3]]);
});

test("mixed sources use the right output index and prefer dedicated sockets", () => {
    const { drop, calls } = canvas(["IMAGE", "*", "IMAGE", "VIDEO"],
        [["MASK", "VIDEO"], ["IMAGE"], ["AUDIO"]]);
    drop();
    assert.deepEqual(calls, [[3, 1, 3], [4, 0, 2], [5, 0, 1]]);
});

test("a flexible source leaves room for an image-only source", () => {
    const { drop, calls } = canvas(["IMAGE", "IMAGE", "VIDEO"], [["IMAGE", "VIDEO"], ["IMAGE"], ["MASK"]]);
    drop();
    assert.deepEqual(calls, [[3, 1, 2], [4, 0, 1]]);
});

test("Autogrow inserts inputs before a fixed video input and stops at capacity", () => {
    const { drop, calls, target } = canvas(["IMAGE", "IMAGE", "VIDEO"],
        [["IMAGE"], ["VIDEO"], ["IMAGE"], ["IMAGE"]]);
    target.comfyDynamic = { autogrow: { images: {} } };
    target.inputs[0].name = "images.0";
    target.inputs[1].name = "images.1";
    target.grow = index => {
        if (index === 1) target.inputs.splice(2, 0, { name: "images.2", type: "IMAGE", link: null });
    };
    drop();
    assert.deepEqual(calls, [[3, 0, 1], [4, 0, 3], [5, 0, 2]]);
});

test("the setting disables extra wires", () => {
    const { drop, calls } = canvas(["IMAGE", "IMAGE"], [["IMAGE"]], false);
    drop();
    assert.deepEqual(calls, []);
});

test("a wildcard source cannot displace an exact source when space is limited", () => {
    const { drop, calls } = canvas(["VIDEO", "IMAGE"], [["*"], ["IMAGE"]]);
    drop();
    assert.deepEqual(calls, [[4, 0, 1]]);
});

test("union input accepts a compatible type and leaves an incompatible source out", () => {
    const { drop, calls } = canvas(["IMAGE", "IMAGE,VIDEO"], [["MASK"], ["VIDEO"]]);
    drop();
    assert.deepEqual(calls, [[4, 0, 1]]);
});
