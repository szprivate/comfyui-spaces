import test from "node:test";
import assert from "node:assert/strict";
import { viewerContext } from "../js/imageViewer_stateContext.js";
import { bindLaunch, desktopAyon } from "../js/imageViewer_ayon.js";

const context = {project:"Reel", folder:"/shots/rel/rel_0050", task:"ai"};
const key = "ayon:Reel|/shots/rel/rel_0050|ai";

function fixture(t) {
    globalThis.spacesAyon = {context};
    t.after(() => { delete globalThis.spacesAyon; delete globalThis.LiteGraph; });
    const panel = {
        _viewerStateRestored:true, _stateContextTick(){}, _setWidget(w,value){ w.value = value; },
        _setSequenceMode(n,value){ n.sequence = value; }, _afterNodeMediaChange(){},
    };
    const graph = {_nodes:[],extra:{other:123},add(n){ n.id=42; this._nodes.push(n); }};
    const app = {graph, loadGraphData(data, clean, restore, name){ this.tab = name; graph.extra = data.extra; },
        graphToPrompt: async () => ({workflow: {nodes:graph._nodes, extra:graph.extra}})};
    return {panel, app, graph, ...desktopAyon(app,panel)};
}

test("launch wins over stale AYON nodes, including after opening a workflow", async t => {
    const {app, graph, ayon, ayonReady} = fixture(t);
    graph._nodes.push({type:"AYON Context",widgets:[{value:{folderPath:"/old/shot"}}]});
    assert.equal(viewerContext(graph).key, key);
    assert.ok(ayonReady());
    await ayon("open", {name:"rel_v007",graph:{nodes:[],extra:{imageViewerContext:{base:"show",shot:"wrong"}}}});
    assert.equal(app.tab, "rel_v007");
    const settings = graph.extra.imageViewerContext;
    assert.equal(settings.ayonKey,key);
    assert.equal(settings.shot,"rel_0050");
    assert.equal(settings.sequence,"rel");
    assert.equal(settings.base,"show");
    const snapshot = await ayon("snapshot");
    assert.equal(snapshot.extra.imageViewerContext.launcher,undefined);
    assert.equal(settings.launcher,true);
    delete globalThis.spacesAyon;
    bindLaunch(graph);
    assert.equal(graph.extra.imageViewerContext.launcher,undefined);
    assert.equal(viewerContext(graph).parts.shot,undefined);
    assert.equal(viewerContext(graph).parts.folder,"/old/shot");
});

test("Loader uses Spaces Load and serializes the representation", async t => {
    const {graph,ayon} = fixture(t);
    globalThis.LiteGraph = {createNode: type => ({type,widgets:[{name:"image_path"}]})};
    const asset = {path:"/show/a/plate.1001.exr",sequence:true,representation:"r1",name:"plate"};
    const info = await ayon("load",asset);
    assert.equal(info.id,"ayon.load.container");
    assert.equal(graph._nodes[0].type,"SZImageLoad");
    assert.equal(graph._nodes[0].sequence,true);
    assert.equal(graph._nodes[0].widgets[0].value,asset.path);
    assert.equal((await ayon("containers"))[0].representation,"r1");
    assert.equal((await ayon("snapshot")).nodes[0].properties.spacesAyon.representation,"r1");
});

test("publish selection uses all original frames and refuses previews",async t=>{
    const {panel,ayon}=fixture(t);
    panel.agentHistorySelection=()=>({items:[{index:0}]});
    const frames=Array.from({length:640},(_,i)=>({path:'/out/'+i+'.png',type:'output'}));
    panel.historyStack=()=>[frames];
    assert.equal((await ayon("selection")).length,640);
    frames[0].type="temp";
    await assert.rejects(ayon("selection"),/Temporary/);
    await assert.rejects(ayon("shell"),/Unknown/);
});

test("ordinary desktops keep existing context behaviour",()=>{
    assert.deepEqual(desktopAyon({},{}),{});
    const graph={extra:{imageViewerContext:{shot:'A'}}};
    bindLaunch(graph);
    assert.equal(viewerContext(graph).parts.shot,'A');
});
