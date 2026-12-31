import test from "node:test";
import assert from "node:assert/strict";
import { followComfyOutputs } from "../js/imageViewer_comfyOutputs.js";

function listener() {
    const listeners = {}, calls = [], batches = [];
    const panel = {
        _stateContext: { key: "shot1" },
        takeRendersInViewer: (shots, options) => batches.push({ shots, options }),
    };
    const api = {
        addEventListener(name, fn) { listeners[name] = fn; },
        async fetchApi(url, opts) {
            assert.equal(url, "/imageviewer/browse_frames");
            const { paths } = JSON.parse(opts.body);
            calls.push(paths);
            return { ok: true, json: async () => ({ frames: paths.map(f => ({ path: f.filename })) }) };
        },
    };
    let enabled = true;
    followComfyOutputs(api, panel, () => enabled);
    const emit = (output, prompt_id = "p1") => listeners.executed({ detail: { output, node: "12", prompt_id } });
    return { listeners, calls, batches, emit, panel, api, disable() { enabled = false; } };
}
const file = filename => ({ filename, type: "output", subfolder: "my shot" });

test("collect every output list, deduplicate a run, and allow the same path in a later run", async () => {
    const { emit, calls, batches } = listener();
    const output = { gifs: [file("film.mp4")], audio: [file("mix.wav")], "3d": [file("scene.glb")],
        custom: [file("still.png"), file("film.mp4"), null], text: ["notes"] };
    await emit(output);
    await emit(output);
    await emit(output, "p2");
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], ["film.mp4", "mix.wav", "scene.glb", "still.png"].map(file));
    assert.deepEqual(batches[1].shots[0], [{ path: "film.mp4", prompt_id: "p2" }]);
    assert.deepEqual(batches[1].options, { nodeId: "12", group: "ComfyUI", passive: true });
});

test("no requests for previews, inputs, Spaces Save, cached outputs or disabled tracking", async () => {
    const { emit, calls, listeners, disable } = listener();
    await emit({ images: ["temp", "input"].map(type => ({ ...file("a.png"), type })) });
    await emit({ images: [file("save.png")], spaces_save: [true] });
    listeners.execution_cached({ detail: { nodes: [12], prompt_id: "p1" } });
    await emit({ images: [file("cache.png")] });
    disable();
    await emit({ images: [file("disabled.png")] }, "p2");
    assert.equal(calls.length, 0);
});

test("a context change during a probe cannot leak files into another shot", async () => {
    const { emit, api, batches, panel } = listener();
    api.fetchApi = async () => {
        panel._stateContext = { key: "shot2" };
        return { ok: true, json: async () => ({ frames: [{ path: "old.mp4" }] }) };
    };
    await emit({ images: [file("old.mp4")] });
    assert.equal(batches.length, 0);
});

test("batches larger than the resolver limit are split", async () => {
    const { emit, calls } = listener();
    await emit({ images: Array.from({ length: 501 }, (_, i) => file(i + ".png")) });
    assert.deepEqual(calls.map(c => c.length), [500, 1]);
});
