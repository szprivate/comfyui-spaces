import {copyNodes,pasteNodes} from "../js/imageViewer_automationClipboard.js";
import test from "node:test";
import assert from "node:assert/strict";
import {graphHistory} from "../js/imageViewer_automationHistory.js";
import {inputCanvas} from "../js/imageViewer_automationWorkflow.js";
import {palette,paletteEntry,searchEntries,changeMode} from "../js/imageViewer_automationPalette.js";
import {connectionChoices,editWires} from "../js/imageViewer_automationConnect.js";
import {swapInputs} from "../js/imageViewer_automationEdges.js";
import {builtins,materialize,order,make,copy,mediaSource,ports,blank,connect,invalidate} from "../js/imageViewer_automationModel.js";
import {taskPacket} from "../js/imageViewer_automationOperations.js";
import {compile,collapse,expand,published,upgradeClips} from "../js/imageViewer_automationGroups.js";
import {execute,planRun,approve,cachedRuns} from "../js/imageViewer_automationRun.js";
import {viewerOperations,compFor} from "../js/imageViewer_automationViewer.js";
import {storyboardGroup,backgroundGroup,cameraGroup,starter,environmentGroup,reviewGroup} from "../js/imageViewer_automationTemplates.js";
import {presets,presetData} from "../js/imageViewer_automationRegistry.js";
import {normalizeComp} from "../js/imageViewer_compModel.js";
import {parseScene} from "../js/imageViewer_scene3d.js";
const graph=(...nodes)=>({...blank(),nodes});
const wire=(g,a,b,input,out="result")=>connect(g,{from:a.id,to:b.id,out,in:input});
const typed=(kind,type)=>make(kind,{type});
const value=(g,n,i=0)=>g.runs[n.id][i].out.result;

test("Group a graph during review, expand and retain every live wire, parameter and decision",async()=>{
    const src=make("variants"), edit=make("case"),join=make("join"), cache=typed("cache","text"), end=typed("gate","text");
    src.values.lines="a\nb";join.values.b="!";end.values.pass=false;
    const g=graph(src,edit,join,cache,end);
    wire(g,src,edit,"string");wire(g,edit,join,"a");wire(g,join,cache,"item");wire(g,cache,end,"item");
    assert.equal(await execute(g,{}),"Needs attention");
    approve(g,end,0);
    const group=collapse(g,new Set([edit.id,join.id]),"Label");
    const inner=compile(g);
    const last=inner.nodes.find(n=>n.kind==="join");
    assert.equal(value(g,last,1),"B!");
    assert.equal(g.runs[end.id][0].state,"done");
    assert.equal(ports(group).outputs.length,1);
    const publishedCopy=published(group,4);
    assert.equal(publishedCopy.node.data.version,4);
    const id=JSON.stringify([join.id,"b"]);
    group.exposed.push(id);group.values[id]="?";
    invalidate(g,last.id);
    assert.ok(!g.runs[end.id]);
    assert.equal(await execute(g,{}),"Needs attention");
    assert.equal(value(g,end,1),"B?");
    const keep=cachedRuns(g);
    assert.ok(keep[cache.id]);assert.ok(!keep[end.id]);
    const members=expand(g,group);
    assert.equal(members.find(n=>n.kind==="join").values.b,"?");
    assert.equal(g.wires.length,4);
    assert.equal(value(g,members[1],1),"B?");
    assert.equal(publishedCopy.node.data.nodes[1].values.b,"!");
});

test("Nested copies stay independent and grouping across a cycle is rejected atomically",async()=>{
    const src=make("string"), a=make("case"), b=make("case");
    src.values.value="alpha";
    const g=graph(src,a,b);
    wire(g,src,a,"string");wire(g,a,b,"string");
    assert.throws(()=>collapse(g,new Set([src.id,b.id])),/Circular/);
    const inner=collapse(g,new Set([a.id]));
    const group=collapse(g,new Set([inner.id,b.id]));
    const clone={...copy(group),id:"clone"};
    g.nodes.push(clone); wire(g,src,clone,clone.exposed[0]);
    assert.equal(await execute(g,{}),"Complete");
    const before=Object.keys(g.runs);
    assert.equal(before.length,5);
    invalidate(g,clone.id);
    assert.equal(Object.keys(g.runs).length,3);
    const bad=copy(group);
    bad.data.nodes[0].id="__proto__";
    assert.throws(()=>compile(graph(bad)),/Invalid/);
});

test("Collection operators broadcast, preserve types and expand dynamically on resume",async()=>{
    const src=make("variants"),collect=typed("collect","text"),sort=typed("sortList","text"),spread=typed("spread","text"), each=typed("each","text");
    src.values.lines="clip20\nclip1\nclip2";
    const g=graph(src,collect,sort,spread,each);
    wire(g,src,collect,"item");wire(g,collect,sort,"items");wire(g,sort,spread,"items");wire(g,spread,each,"item");
    assert.equal(await execute(g,{}),"Complete");
    assert.deepEqual(value(g,sort),["clip1","clip2","clip20"]);
    assert.equal(value(g,each,2),"clip20");
    assert.equal(planRun(g).at(-1).count,3);
    invalidate(g,src.id,1); assert.ok(!g.runs[spread.id]);
    const cam=typed("collect","camera");g.nodes.push(cam);
    assert.throws(()=>wire(g,src,cam,"item"),/Cannot connect/);
});

test("Bounded While supports zero iterations and rejects infinite loops",async()=>{
    const loop=make("whileLoop"),g=graph(loop);
    loop.values={start:1,step:2,limit:8};
    assert.equal(await execute(g,{}),"Complete");assert.equal(value(g,loop,3),7);
    loop.values.step=0;assert.throws(()=>planRun(g),/positive step/);
    loop.values.step=1;loop.values.max=2;assert.throws(()=>planRun(g),/iteration limit/);
    loop.values.limit=0;g.runs={};assert.equal(await execute(g,{}),"Complete");
    assert.equal(g.runs[loop.id][0].state,"skipped");
});

test("A typed task authorises only selected capabilities and bounded retries use fresh attempts",async()=>{
    const src=mediaSource(["/shot.png"]),a=make("structured"),r=typed("retry","report");
    a.data.outputs.push({id:"pass",name:"Pass",type:"boolean"});a.outputs.push("pass");
    const g=graph(src,a,r);wire(g,src,a,"source");wire(g,a,r,"item");wire(g,a,r,"pass","pass");
    const seen=[];
    const host={enqueue:async data=>seen.push(data),collect:async()=>({values:{result:{summary:"inspect",pass:false},pass:false}})};
    a.data.permissions=[];
    await assert.rejects(execute(g,host),/Inspect attached/); assert.equal(seen.length,0);
    a.data.permissions=["inspect"];
    assert.equal(await execute(g,host),"Needs attention");
    assert.equal(seen.length,2);assert.notEqual(seen[0].id,seen[1].id);
    assert.deepEqual(seen[0].contract.inputs.source,{image:1});
    assert.deepEqual(seen[0].files,["/shot.png"]);
    assert.equal(g.runs[r.id][0].state,"waiting");
    approve(g,r,0);
    assert.equal(await execute(g,host),"Complete");assert.equal(seen.length,2);
});

test("Storyboard asks before expanding extra generation calls and resumes without another plan",async()=>{
    const g=starter("boards");g.nodes[0].values.value="Screenplay";
    let calls=0,plans=0,reviews=0;
    const host={enqueue:async data=>{plans++;assert.equal(data.contract.inputs.source,"Screenplay");},
        collect:async()=>({values:{result:["One","Two"]}}),confirmBatch:()=>false,
        review:async(files,brief)=>{
            reviews++;
            assert.deepEqual(files,["One.png","Two.png"]);
            assert.match(brief,/screen direction/);
            return {state:"passed",summary:"Cut reads well"};
        },
        run:async(n,v)=>{assert.ok(n.data.panel);calls++;return {result:v.brief+".png"};},
        operation:ctx=>viewerOperations({post:async(route,data)=>{
            assert.equal(route,"timeline");assert.deepEqual(data.edit.clips.map(c=>c.file),["One.png","Two.png"]);
            return {otio:"/cut.otio"};
        }})[ctx.n.kind](ctx)};
    assert.match(await execute(g,host),/Paused/);assert.equal(calls,0);
    assert.equal(await execute(g,host),"Complete");assert.equal(plans,1);assert.equal(calls,2);assert.equal(reviews,1);
    assert.equal(value(g,compile(g).nodes.at(-1)),"/cut.otio");
});

test("Native Comp and 3D nodes build editable editor documents",async()=>{
    const v={width:1920,height:1080,fps:24,frames:18,scene:"/a.json",label:"View",file:"/a.png",foreground:"/b.png",
        reference:"/c.png",amount:1,settings:{gain:1,gamma:1,offset:0}};
    for (const kind of ["renderScene","colorMatch","applyGrade","composite"]) {
        const c=compFor(kind,v);
        assert.deepEqual(normalizeComp(c).errors,[],kind);
        if (kind==="renderScene") assert.equal(c.nodes.find(n=>n.type==="camera3d").from_scene,"View");
    }
    const scenes=[],ops=viewerOperations({environmentScene:()=>({items:[],version:1}),
        documentPath:async(kind,s)=>{scenes.push(s);return "/s"+scenes.length;},
        request:async()=>({scene:scenes.at(-1)})});
    const host={operation:ctx=>ops[ctx.n.kind](ctx)};
    const create=make("newScene"),object=make("addObject"),camera=make("addCamera"),light=make("addLight");
    const g=graph(create,object,camera,light);
    wire(g,create,object,"scene");wire(g,object,camera,"scene");wire(g,camera,light,"scene");
    assert.equal(await execute(g,host),"Complete");
    const s=parseScene(scenes.at(-1));
    assert.equal(scenes.length,4);
    assert.ok(s.items.some(i=>i.kind==="light"));
    assert.ok(s.items.some(i=>i.kind==="primitive"));
    assert.ok(s.items.some(i=>i.id===s.activeCamera));
});

test("All supplied groups expand to native or agent operations with real typed connections",()=>{
    for (const group of [environmentGroup(),reviewGroup(),reviewGroup(true),cameraGroup()]) {
        const doc=compile(graph(group));
        assert.ok(doc.nodes.length>=2);
        assert.ok(doc.nodes.every(n=>n.kind!=="group"));
    }
    assert.equal(compile(starter("dmp")).nodes.length,7);
    assert.equal(make("structured",presetData("storyboard")).outputs.length,1);
});

test("An agent report can hold an entire collection at a review gate",async()=>{
    const media=mediaSource(["a.png","b.png"]),task=make("structured",presetData("continuity"));
    const read=make("readReport"), gate=make("gate"),g=graph(media,task,read,gate);
    wire(g,media,task,"source");wire(g,task,read,"data");wire(g,read,gate,"pass","pass");
    wire(g,read,gate,"note");wire(g,media,gate,"item");
    const host={enqueue:async data=>{
        assert.deepEqual(data.contract.inputs.source,[{image:1},{image:2}]);
    },collect:async()=>({values:{result:{summary:"Direction changes",pass:false}}})};
    assert.equal(await execute(g,host),"Needs attention");
    assert.equal(g.runs[gate.id][1].note,"Direction changes");
    assert.equal(g.runs[gate.id][0].state,"waiting");
});

test("Fixed parameters remain unwireable through multiple group boundaries",()=>{
    const node=make("whileLoop"), number=make("float"),g=graph(node,number);
    const group=collapse(g,new Set([node.id]));
    group.exposed=[JSON.stringify([node.id,"step"])];
    const parent=collapse(g,new Set([group.id]));
    parent.exposed=[JSON.stringify([group.id,group.exposed[0]])];
    assert.throws(()=>wire(g,number,parent,parent.exposed[0]),/invalid or locked/);
});

test("Editing and regrouping preserves the public ports and snapshot name",()=>{
    const group=cameraGroup(), g=graph(group);
    const visible=n=>Object.values(ports(n)).flat().map(p=>p.name).sort();
    const before=visible(group);
    const nodes=expand(g,group);
    const restored=collapse(g,new Set(nodes.map(x=>x.id)));
    assert.equal(restored.name,group.name);
    assert.deepEqual(visible(restored),before);
});

test("Named placeholders bind native loaders independently for every item",()=>{
    assert.throws(()=>order(graph(make("workflow"))),/Double-click/);
    for (const [label,loader,key] of [
        ["Image","LoadImage","image"],["Video","LoadVideo","file"],
        ["Audio","LoadAudio","audio"],["Mask","LoadImageMask","image"],
    ]) {
        const type="SpacesAutomation"+label, data=inputCanvas(type);
        assert.throws(()=>order(graph(make("workflow",data))),/Apply workflow/);
        data.graph["1"].inputs.name="Plate";
        data.graph["2"]={class_type:"SaveImage",inputs:{images:["1",0]}};
        const n=make("workflow",data), [port]=ports(n).inputs;
        assert.equal(port.name,"Plate");
        assert.throws(()=>order(graph(n)),/needs Plate/);
        assert.throws(()=>materialize(n,{}),/Supply media/);
        for (const file of ["first","second"]) {
            const job=materialize(n,{[port.id]:file});
            assert.equal(job.graph["1"].class_type,loader);
            assert.deepEqual(job.graph["1"].inputs,label==="Mask"?{image:file,channel:"red"}:{[key]:file});
            assert.equal(job.ui.nodes[0].type,type);
            assert.deepEqual(job.graph["2"].inputs.images,["1",0]);
        }
        assert.deepEqual(n.data.graph,data.graph);
        n.exposed=[];
        assert.throws(()=>order(graph(n)),/Expose all/);
    }
});

test("Reconnecting a wire is atomic, including rejection, unchanged ends and swaps",async()=>{
    const src=make("string"), a=make("case"), b=make("case"), join=make("join");
    src.values.value="Shot";
    const g=graph(src,a,b,join);
    wire(g,src,a,"string");wire(g,a,b,"string");
    wire(g,src,join,"a");wire(g,b,join,"b");
    await execute(g,{});
    const before=copy(g.wires), row=g.runs[join.id];
    const original=g.wires[0];
    assert.throws(()=>editWires(g,[original],[{...original,from:b.id}]),/Circular/);
    editWires(g,[original],[{...original}]);
    assert.deepEqual(g.wires,before);
    assert.equal(g.runs[join.id],row);
    swapInputs(g,[join]);
    assert.equal(g.wires.find(w=>w.to===join.id && w.in==="a").from,b.id);
    assert.equal(g.wires.find(w=>w.to===join.id && w.in==="b").from,src.id);
    assert.ok(!g.runs[join.id]);
    assert.equal(value(g,b),"SHOT");
});

test("Undo keeps live jobs on moves, remaps grouped jobs and invalidates changed branches",async()=>{
    const src=make("string"), a=make("case"), other=make("string");
    src.values.value="a";other.values.value="keep";
    const g=graph(src,a,other);
    wire(g,src,a,"string");
    const h=graphHistory(g);
    src.x+=200;
    h.record();
    await execute(g,{});
    assert.ok(h.step());
    assert.equal(g.nodes[0],src);
    assert.equal(value(g,a),"A");
    assert.ok(h.step(true));
    const group=collapse(g,new Set([a.id]));
    h.record([[a.id,group.id+"~"+a.id]]);
    assert.ok(h.step());
    assert.equal(value(g,a),"A");
    assert.ok(h.step(true));
    assert.equal(g.runs[group.id+"~"+a.id][0].out.result,"A");
    h.step();
    g.nodes[0].values.value="b";
    invalidate(g,src.id);
    h.record();
    assert.equal(h.can(true),false);
    await execute(g,{});
    assert.equal(value(g,a),"B");
    h.step();
    assert.equal(g.nodes[0].values.value,"a");
    assert.ok(!g.runs[a.id]);
    assert.equal(value(g,other),"keep");
});

test("the compact library covers every public operation, preset and template",()=>{
    const entries=Object.entries(palette).flatMap(([group,items])=>items.map(row=>paletteEntry(row,group)));
    const publicKinds=Object.keys(builtins).filter(k=>!["group","image","text","buildScene","matchmove"].includes(k));
    const all=entries.flatMap(e=>e.variants.map(v=>v.get().kind));
    assert.deepEqual(all.sort(),[...publicKinds,...Object.keys(presets).map(()=>"structured")].sort());
    assert.ok(entries.length<publicKinds.length);
    for (const [name] of Object.values(presets)) {
        const match=searchEntries(entries,name).find(e=>e.name===name);
        assert.equal(match.get().data.role,name);
    }
    for (const kind of publicKinds) {
        const matches=searchEntries(entries,builtins[kind][0]);
        assert.ok(matches.some(e=>e.get().kind===kind),kind);
    }
    for (const group of [cameraGroup(),environmentGroup(),reviewGroup(),reviewGroup(true),storyboardGroup(),backgroundGroup()]) {
        for (const n of group.data.nodes) assert.ok(n.kind==="image" || all.includes(n.kind),n.kind);
    }
});

test("mode edits preserve names, compatible inputs and providers, reject lost wires and allow cancellation",()=>{
    const input=mediaSource(["a.png","b.png"]), qa=make("qa",{},"Look review"), approval=make("approval");
    const g=graph(input,qa,approval);
    qa.provider="codex";
    qa.values.brief="Match reference";
    qa.locked=["brief"];
    wire(g,input,qa,"file");
    wire(g,qa,approval,"file");
    const seq=changeMode(g,qa,"sequence");
    assert.equal(seq.id,qa.id);
    assert.equal(seq.name,qa.name);
    assert.equal(seq.provider,"codex");
    assert.deepEqual(seq.values,qa.values);
    assert.deepEqual(seq.locked,qa.locked);
    const gate=changeMode(g,approval,"gate");
    assert.equal(g.wires.at(-1).in,"item");
    order(g,false);
    gate.values.pass=false;
    const original=copy(g);
    assert.equal(changeMode(g,gate,"approval",()=>false),undefined);
    assert.deepEqual(g,original);
    const extract=make("extract");
    g.nodes.push(extract);
    wire(g,gate,extract,"file");
    const sink=make("qa");
    g.nodes.push(sink);
    wire(g,extract,sink,"file");
    const connected=copy(g);
    assert.throws(()=>changeMode(g,extract,"sample"),/Disconnect/);
    assert.deepEqual(g,connected);
});

test("wire picker matches non-default modes with their actual sockets",()=>{
    const source=make("makeGrade");
    const entries=palette.Comp.map(row=>paletteEntry(row,"Comp"));
    const choices=connectionChoices(entries,{node:source,port:ports(source).outputs[0],output:true});
    const result=searchEntries(choices,"");
    assert.equal(result.length,1);
    assert.equal(result[0].get().kind,"applyGrade");
    assert.equal(result[0].port.id,"settings");
    assert.equal(searchEntries(choices,"Match colour").length,0);
    assert.equal(searchEntries(choices,"Grade")[0].get().kind,"applyGrade");
});

test("Clip values keep timing and redact source paths in agent inputs",async()=>{
    const media=mediaSource(["/plates/A.mov","/plates/B.mov"]), create=make("createClip"), trim=make("trim");
    const file=make("clipFile"), timeline=make("timeline"), g=graph(media,create,trim,file,timeline);
    create.values={start:4,length:8};
    trim.values={start:1,length:3};
    wire(g,media,create,"file");
    wire(g,create,trim,"clip");
    wire(g,trim,file,"clip");
    wire(g,trim,timeline,"clip");
    assert.equal(ports(create).outputs[0].type,"clip");
    assert.equal(ports(make("append")).inputs[1].type,"clip");
    let clips;
    const ops=viewerOperations({post:async(route,data)=>{
        assert.equal(route,"timeline");
        clips=data.edit.clips;
        return {otio:"/cut.otio"};
    }});
    assert.equal(await execute(g,{operation:ctx=>ops[ctx.n.kind](ctx)}),"Complete");
    assert.deepEqual(clips,["/plates/A.mov","/plates/B.mov"].map(file=>({file,in:5,length:3})));
    assert.equal(value(g,file,1),"/plates/B.mov");
    const task=make("structured");
    task.data.inputs[0].type="list:clip";
    const packet=taskPacket(task,{source:[value(g,trim)]});
    assert.deepEqual(packet.contract.inputs.source,[{id:"A.mov",in:5,length:3}]);
});

test("Existing Shot nodes and exposed group inputs upgrade without changing unrelated shot fields",()=>{
    const create=make("createClip"),trim=make("trim"),review=make("qa"),task=make("structured");
    const g=graph(create,trim,review,task);
    const group=collapse(g,new Set([trim.id]));
    const child=group.data.nodes[0];
    const old=JSON.stringify([child.id,"shot"]);
    child.exposed=["shot","start","length"];
    child.name="Trim shot";
    group.exposed=[old];
    group.data.labels={[old]:"My shot"};
    create.kind="makeShot";
    create.name="Make shot";
    task.data.inputs[0].type="list:shot";
    g.wires.push({from:create.id,out:"result",to:group.id,in:old});
    upgradeClips(g);
    upgradeClips(g);
    assert.equal(create.name,"Create clip");
    assert.equal(create.kind,"createClip");
    assert.equal(child.name,"Trim clip");
    assert.equal(review.name,"Shot QA");
    assert.equal(task.data.inputs[0].type,"list:clip");
    assert.equal(ports(group).inputs[0].name,"My shot");
    assert.equal(compile(g).wires[0].in,"clip");
});

test("Create timeline and Add clips concatenate unequal batches by socket, without repeating singles",async()=>{
    const timeline=make("timeline"), append=make("append");
    const g=graph(timeline,append);
    assert.throws(()=>planRun(g),/at least one clip/);
    const add=(...files)=>{
        const src=mediaSource(files),clip=make("createClip");
        g.nodes.push(src,clip);
        wire(g,src,clip,"file");
        return clip;
    };
    const opening=add("title"), scenes=add("a","b","c"), tail=add("d","e");
    wire(g,scenes,timeline,"clip2");
    wire(g,tail,timeline,"clip3");
    wire(g,opening,timeline,"clip");
    assert.deepEqual(ports(timeline).inputs.map(p=>p.id),["clip","clip2","clip3","clip4","fps"]);
    wire(g,timeline,append,"timeline");
    wire(g,opening,append,"clip2");
    wire(g,tail,append,"clip");
    wire(g,opening,append,"clip3");
    wire(g,scenes,append,"clip4");
    editWires(g,[g.wires.find(w=>w.to===append.id && w.in==="clip3")]);
    const cuts=[];
    const ops=viewerOperations({
        post:async(route,data)=>{
            cuts.push(data.edit.clips.map(c=>c.file));
            return {otio:"/cut"+cuts.length+".otio"};
        },
        request:async()=>({edit:{clips:cuts[0].map(file=>({file}))}}),
    });
    assert.equal(await execute(g,{operation:ctx=>ops[ctx.n.kind](ctx)}),"Complete");
    assert.deepEqual(cuts,[["title","a","b","c","d","e"],
        ["title","a","b","c","d","e","d","e","title","a","b","c"]]);
    editWires(g,[g.wires.find(w=>w.to===append.id && w.in==="clip4")]);
    assert.deepEqual(ports(append).inputs.map(p=>p.id),["timeline","clip","clip2","clip3"]);
    assert.equal(value(g,timeline),"/cut1.otio");
    assert.equal(g.runs[append.id],undefined);
    swapInputs(g,[append]);
    assert.ok(g.wires.some(w=>w.to===append.id && w.in==="timeline" && w.from===timeline.id));
    assert.ok(g.wires.some(w=>w.to===append.id && w.in==="clip" && w.from===opening.id));
    const switched=changeMode(g,timeline,"append");
    assert.equal(ports(switched).inputs.filter(p=>p.type==="clip").length,4);
});

test("Copies remap internal wires and isolate parameters, job history and external connections",()=>{
    const a=make("string"),b=make("join"),c=make("case"),g=graph(a,b,c);
    wire(g,a,b,"a");wire(g,b,c,"string");
    b.values.b=" ending";
    g.runs[b.id]={0:{state:"done"}};
    const fragment=copyNodes(g,[b,c]);
    const [d,e]=pasteNodes(g,fragment,40,120);
    assert.notEqual(d.id,b.id);
    assert.equal(d.y,b.y+120);
    assert.deepEqual(g.wires.at(-1),{from:d.id,to:e.id,out:"result",in:"string"});
    assert.equal(g.wires.length,3);
    assert.equal(g.runs[d.id],undefined);
    d.values.b="other";
    assert.equal(b.values.b," ending");
    const [outer]=pasteNodes(g,fragment,70,50,true);
    assert.ok(g.wires.some(w=>w.from===a.id && w.to===outer.id));
    const other=graph();
    pasteNodes(other,fragment,5,20,true);
    assert.equal(other.wires.length,1);
    assert.equal(other.nodes[0].values.b," ending");
});
