// Which context the viewer's saved state belongs to (js/imageViewer_stateContext.js).
// Run: node --test tests/test_state_context.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { matchAyonHistory, viewerContext, stateContextFromNodes, contextQuery, contextStorageKey, stateHasContent } from "../js/imageViewer_stateContext.js";

// What the AYON add-on writes into an "AYON Context" node (as in agentY's tests/test_output_context.py).
const ayonInfo = (extra = {}) => JSON.stringify({
    context: { publish_attributes: {} },
    instances: [{ productType: "image", folderPath: "/03_sequences/spec/spec_0210", task: "comp", active: true, ...extra }],
    containers: [],
});
const AYON = { type: "AYON Context", mode: 0, widgets: { ayon_context_info: ayonInfo() } };
const OURS = { type: "AgentYContext", mode: 0, widgets: { sequence: "characters", shot: "male lead" } };

test("no context node: the shared state", () => {
    assert.equal(stateContextFromNodes([{ type: "KSampler", widgets: { seed: 1 } }]), null);
    assert.equal(stateContextFromNodes([{ type: "AYON Context", widgets: { ayon_context_info: "" } }]), null);
    assert.equal(stateContextFromNodes([{ type: "AgentYContext", widgets: { sequence: " ", shot: "" } }]), null);
    assert.equal(contextQuery(null), "");
    assert.equal(contextStorageKey("k", null), "k");
});

test("the agentY context node names sequence and shot", () => {
    const c = stateContextFromNodes([OURS]);
    assert.equal(c.key, "agenty:characters|male lead");
    assert.equal(c.label, "characters / male lead");
    assert.equal(contextQuery(c), "?context=agenty%3Acharacters%7Cmale%20lead");
    assert.equal(contextStorageKey("k", c), "k:ctx:agenty:characters|male lead");
});

test("an AYON context wins and carries folder and task (and a project where it has one)", () => {
    const c = stateContextFromNodes([OURS, AYON]);
    assert.equal(c.source, "AYON Context");
    assert.equal(c.key, "ayon:|/03_sequences/spec/spec_0210|comp");
    assert.equal(c.label, "spec / spec_0210 · comp");
    const p = stateContextFromNodes([{ ...AYON, widgets: { ayon_context_info: ayonInfo({ projectName: "promo", task: { name: "lighting" } }) } }]);
    assert.equal(p.key, "ayon:promo|/03_sequences/spec/spec_0210|lighting");
});

test("a muted or bypassed node names nothing", () => {
    assert.equal(stateContextFromNodes([{ ...OURS, mode: 4 }]), null);
    assert.equal(stateContextFromNodes([{ ...AYON, mode: 2 }, OURS]).key, "agenty:characters|male lead");
});

test("whether a state holds anything", () => {
    assert.equal(stateHasContent(null), false);
    assert.equal(stateHasContent({ history: { all: [] }, allTabs: {} }), false);
    assert.equal(stateHasContent({ history: { all: [[{}]] } }), true);
});

test("workflow task persists and reopens the original AYON key without a live node", () => {
    const manual = {sequence:"rel", shot:"rel_0050"};
    const graph = {extra:{imageViewerContext: manual}};
    assert.equal(viewerContext(graph).key, "agenty:rel|rel_0050");
    manual.task = "ai";
    assert.equal(viewerContext(graph).key, "agenty:rel|rel_0050|ai");
    manual.ayonKey = "ayon:Reel|/03_sequences/rel/rel_0050|ai";
    const reopened = viewerContext(JSON.parse(JSON.stringify(graph)));
    assert.equal(reopened.key, manual.ayonKey);
    assert.equal(reopened.label, "Reel · rel / rel_0050 · ai");
    manual.taskOverride = {key:manual.ayonKey, task:"lighting"};
    graph._nodes = [{type:"AYON Context",widgets_values:[ayonInfo()]}];
    assert.equal(viewerContext(graph).parts.task, "comp");
});

test("desktop matches only a unique AYON folder and task", () => {
    const manual = {sequence:"rel", shot:"rel_0050", base:"out"};
    const ctx = () => viewerContext({extra:{imageViewerContext: manual}});
    const ai = "ayon:Reel|/rel/rel_0050|ai", comp = "ayon:Reel|/rel/rel_0050|comp";
    assert.equal(matchAyonHistory(ctx(), [ai]).key, ai);
    assert.equal(matchAyonHistory(ctx(), [ai]).parts.base, "out");
    assert.equal(matchAyonHistory(ctx(), [ai,comp]).ambiguous, true);
    manual.task = "ai";
    assert.equal(matchAyonHistory(ctx(), [ai,comp]).key, ai);
    assert.equal(matchAyonHistory(ctx(), [ai, "ayon:Other|/rel/rel_0050|ai"]).ambiguous, true);
    assert.equal(matchAyonHistory(ctx(), [comp,"ayon:Reel|/other/rel_0050|ai"]).key, ctx().key);
});
