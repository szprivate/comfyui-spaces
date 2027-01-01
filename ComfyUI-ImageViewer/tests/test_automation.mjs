import {trackSet,relativeSolve,addCameras} from "../js/imageViewer_automationMatchmove.js";
import {makeScene,parseScene} from "../js/imageViewer_scene3d.js";
import test from "node:test";
import assert from "node:assert/strict";
import {blank, make, mediaSource, ports, materialize, connect, invalidate, copy, order} from "../js/imageViewer_automationModel.js";
import {comboChoices} from "../js/imageViewer_automationValues.js";
import {loopScopes} from "../js/imageViewer_automationLoops.js";
import {execute, approve, planRun} from "../js/imageViewer_automationRun.js";

const link = (g,a,b,input="file",output="result") => connect(g,{from:a.id,to:b.id,in:input,out:output});
const workflow = () => make("workflow",{
    ui:{extra:{linearData:{inputs:[["uuid:3:image","Plate"],[4,"strength"]], outputs:[5]}}},
    graph:{3:{class_type:"LoadImage",inputs:{image:"input.png"}},
        4:{class_type:"Relight",inputs:{image:["3",0],strength:.5,seed:42}},
        5:{class_type:"SaveImage",inputs:{images:["4",0]}}}
});

test("App controls, typed ports, locked values and snapshot isolation",()=>{
    const n=workflow(), p=ports(n), g=blank(), text=make("text");
    assert.deepEqual(p.inputs.map(i=>i.type),["media","number"]);
    assert.equal(p.outputs[0].id,"5");
    const fresh=materialize(n,{[p.inputs[1].id]:"0.25"});
    assert.equal(fresh.graph[4].inputs.strength,.25);
    assert.equal(n.data.graph[4].inputs.strength,.5);
    g.nodes=[text,n];
    assert.throws(()=>link(g,text,n,p.inputs[0].id),/Cannot connect/);
    n.locked.push(p.inputs[1].id);
    assert.throws(()=>link(g,text,n,p.inputs[1].id),/locked/);
    assert.equal(g.wires.length,0);
    assert.throws(()=>link(g,text,text,"text"),/Circular/);
    assert.throws(()=>make("workflow",{graph:{1:{class_type:"Provider",inputs:{api_key:"do not export"}}}}),/credentials/);
});

test("Legacy Text / brief inputs still feed String nodes",async()=>{
    const source=make("text"),target=make("string"),g=blank();
    source.values.text="a\nb";
    g.nodes=[source,target];
    link(g,source,target,"value");
    assert.equal(await execute(g,{}),"Complete");
    assert.equal(g.runs[target.id][0].out.result,"a\nb");
});

test("Comp, Motion and 3D expose editable document values",()=>{
    for (const [kind,data,expected] of [
        ["scene",{activeCamera:"c",items:[{id:"l",light:{intensity:3}}]},["text","number"]],
        ["comp",{nodes:[{id:"A",type:"read",file:"a"},{id:"G",type:"grade",gain:.3},{id:"S",type:"scenefile3d",file:"s"}]},["media","number","scene"]],
        ["motion",{comp:{},layers:[{id:"t",text:"Title"}],assets:{img:{src:"a"}}},["media","text"]]
    ]) {
        const node=make(kind,data);
        node.exposed.push(JSON.stringify(["items",0,"light","intensity"]));
        const p=ports(node);
        assert.deepEqual(p.inputs.map(i=>i.type),expected);
        const first=p.inputs[0].id;
        assert.notDeepEqual(materialize(node,{[first]:"updated"}),data);
        assert.deepEqual(node.data,data);
    }
});

test("Media batches stay ordered and one file broadcasts like a legacy Reference",async()=>{
    for (const ref of [mediaSource(["look.png"]),make("image")]) {
        if (ref.kind==="image") ref.values.file="look.png";
        const g=blank(), plates=mediaSource(["b.mov","a.mov"]), qa=make("qa");
        qa.values.brief="Match";
        g.nodes=[plates,ref,qa];
        link(g,plates,qa); link(g,ref,qa,"reference");
        const reviews=[];
        await execute(copy(g),{review:async(files,brief,reference)=>{
            reviews.push([files,reference]); return {state:"passed"};
        }});
        assert.deepEqual(reviews,[[["b.mov"],"look.png"],[["a.mov"],"look.png"]]);
    }
});

test("test one, resume, shot gates, ordered collection, selective invalidation",async()=>{
    const g=blank(), files=make("files"), n=workflow(), qa=make("qa"), gate=make("approval"), seq=make("sequence"), edit=make("edit");
    g.nodes=[edit,n,files,seq,gate,qa];
    files.values.files="a\nb\nc";
    qa.values.brief="correct"; seq.values.brief="continuity";
    link(g,files,n,ports(n).inputs[0].id);
    link(g,n,qa,"file","5"); link(g,qa,gate); link(g,gate,seq); link(g,seq,edit);
    const calls=[];
    const host={
        run:async (node,values,row,checkpoint,i)=>{
            calls.push([node.kind,i]);
            return node.kind==="edit"?{result:values.files.join(",")}:{"5":"r"+i};
        },
        review:async list=>({state:list.length===1 && list[0]==="r1"?"failed":"passed",summary:"issue"})
    };
    assert.deepEqual(order(g),[files,n,qa,gate,seq,edit]);
    await execute(g,host,{test:true});
    assert.equal(calls.length,1);
    await execute(g,host);
    assert.equal(calls.length,3);
    assert.equal(g.runs[gate.id][1],undefined);
    approve(g,qa,1);
    await execute(g,host);
    for(let i=0;i<3;i++) approve(g,gate,i);
    assert.equal(await execute(g,host),"Complete");
    assert.equal(g.runs[edit.id][0].out.result,"r0,r1,r2");
    const saved=copy(g);
    invalidate(saved,n.id,1);
    assert.deepEqual(Object.keys(saved.runs[n.id]),["0","2"]);
    assert.equal(saved.runs[edit.id],undefined);
    await execute(saved,host);
    assert.deepEqual(calls.slice(3),[["edit",0],["workflow",1]]);
    assert.equal(planRun(g)[0].count,3);
});

test("unavailable is never a pass and resume never repeats an uncertain submission",async()=>{
    const g=blank(), files=make("files"), qa=make("qa");
    files.values.files="a"; qa.values.brief="brief";
    g.nodes=[files,qa]; link(g,files,qa);
    const host={review:async()=>{throw Error("offline")}};
    await execute(g,host);
    assert.equal(g.runs[qa.id][0].state,"unavailable");
    g.runs[qa.id][0]={state:"running"};
    await execute(g,host);
    assert.equal(g.runs[qa.id][0].state,"running");
});


test("opt-in correction is confined to the failed shot and stops at one",async()=>{
    const g=blank(), files=make("files"), qa=make("qa");
    const n=make("workflow",{graph:{1:{class_type:"LoadImage",inputs:{image:""}},
        2:{class_type:"Text",inputs:{prompt:"sunset"}},3:{class_type:"SaveImage",inputs:{}}}});
    g.nodes=[files,n,qa];
    files.values.files="a\nb"; qa.values.brief="grade";
    const [image,prompt]=ports(n).inputs;
    link(g,files,n,image.id); link(g,n,qa,"file","3");
    qa.repair=prompt.id;
    const calls=[];
    const host={
        run:async (node,values)=>{calls.push(values);return {"3":values[image.id]};},
        review:async ([f])=>({state:f==="b"?"failed":"passed",summary:"too blue",windows:[{checks:[]}]})
    };
    assert.equal(await execute(g,host),"Needs attention");
    assert.equal(calls.length,3);
    assert.deepEqual(calls.map(c=>c[image.id]),["a","b","b"]);
    assert.match(calls[2][prompt.id],/sunset.*\nt?.*too blue/);
    assert.equal(g.runs[qa.id][1].state,"failed");
    assert.equal(g.runs[n.id][1].repair.original.out[3],"b");
    n.locked.push(prompt.id);
    assert.throws(()=>planRun(g),/unlocked/);
});

test("native image blueprint adapters leave the source intact", async()=>{
    const {wrapBlueprint}=await import("../js/imageViewer_automationModel.js");
    const ui={nodes:[{id:2,type:"def",inputs:[{type:"IMAGE",name:"plate"}],outputs:[{type:"IMAGE",name:"matte"}]}],
        definitions:{subgraphs:[{id:"def"}]},links:[]};
    const wrapped=wrapBlueprint(ui);
    assert.deepEqual(wrapped.nodes.map(n=>n.type),["def","LoadImage","SaveImage"]);
    assert.equal(wrapped.links.length,2);
    assert.equal(ui.nodes.length,1);
});


test("a whole batch can reach an artist and a cut without any model calls",async()=>{
    const g=blank(), files=make("files"), gate=make("approval"), edit=make("edit");
    g.nodes=[files,gate,edit];
    files.values.files="first\nsecond";
    link(g,files,gate); link(g,gate,edit);
    const calls=[];
    const host={
        run:async (n,values)=>{calls.push(n.kind);return {result:values.files.join(",")};},
        review:async ()=>{calls.push("review");}
    };
    assert.equal(await execute(g,host),"Needs attention");
    assert.deepEqual(calls,[]);
    approve(g,gate,0); approve(g,gate,1);
    assert.equal(await execute(g,host),"Complete");
    assert.deepEqual(calls,["edit"]);
    assert.equal(g.runs[edit.id][0].out.result,"first,second");
});

test("sequence notes follow their cuts, with one stored review and one decision",async()=>{
    const g=blank(), files=make("files"), seq=make("sequence"), gate=make("approval");
    files.values.files="a\nb\nc";
    seq.values.brief="lighting";
    g.nodes=[files,seq,gate];
    link(g,files,seq); link(g,seq,gate); link(g,seq,gate,"note","report");
    let reviews=0;
    const host={review:async ()=>{
        reviews++;
        return {state:"failed",summary:"two cuts", windows:[
            {first:1,last:2,summary:"warm",checks:[]},
            {first:2,last:3,summary:"cool",checks:[]}
        ]};
    }};
    await execute(g,host);
    assert.equal(Object.values(g.runs[seq.id]).filter(r=>r.review).length,1);
    approve(g,seq,2);
    await execute(g,host);
    assert.equal(reviews,1);
    assert.deepEqual(Object.values(g.runs[gate.id]).map(r=>r.note),["warm","warm\ncool","cool"]);
});

test("a paused generation resumes with its saved job id",async()=>{
    const g=blank(), n=workflow();
    g.nodes=[n];
    g.runs[n.id]={0:{state:"running",job:{prompt:"queued"},attempt:"a"}};
    const host={run:async (_,values,row)=>({5:row.job.prompt})};
    assert.equal(await execute(g,host,{stop:()=>true}),"Paused");
    assert.equal(await execute(g,host),"Complete");
    assert.equal(g.runs[n.id][0].out[5],"queued");
});

test("role routing publishes a batch before collection, resumes once and never uses Spaces as fallback",async()=>{
    const g=blank(), lines=make("variants"), n=make("agent");
    g.nodes=[lines,n]; lines.values.lines="a\nb"; n.provider="director";
    link(g,lines,n,"brief");
    const jobs=[];
    let internal=0, stop=false;
    const host={
        run:async()=>{internal++;},
        enqueue:async job=>jobs.push(job),
        collect:async id=>{
            assert.equal(jobs.length,2);
            if(stop) return;
            return {reply:jobs.find(j=>j.id===id).brief.toUpperCase()};
        }
    };
    await assert.rejects(execute(g,host),/Assign Creative Director/);
    const first={...host,collect:async()=>{ stop=true; }};
    assert.match(await execute(g,first,{mappings:{director:"codex"},stop:()=>stop}),/Paused/);
    assert.deepEqual(jobs.map(j=>[j.brief,j.provider,j.role]),[["a","codex","Creative Director"],["b","codex","Creative Director"]]);
    stop=false;
    assert.equal(await execute(g,host,{mappings:{director:"spaces"}}),"Complete");
    assert.equal(jobs.length,2);
    assert.equal(internal,0);
    assert.equal(g.runs[n.id][1].out.result,"B");
});

test("dropped connection reuses the same attempt, external failure holds the sequence",async()=>{
    const g=blank(), files=make("files"), qa=make("sequence"), gate=make("approval");
    files.values.files="a\nb"; qa.provider="codex"; qa.values.brief="grade";
    g.nodes=[files,qa,gate]; link(g,files,qa); link(g,qa,gate);
    const attempts=[];
    const host={
        enqueue:async j=>{attempts.push(j.id);if(attempts.length===1)throw Error("offline");},
        collect:async ()=>({state:"failed",summary:"problem",windows:[
            {first:1,last:2,checks:[{criterion:"grade",result:"fail",note:"cool"}]}]})
    };
    await assert.rejects(execute(g,host),/offline/);
    assert.equal(await execute(g,host),"Needs attention");
    assert.equal(attempts.length,2);
    assert.equal(attempts[0],attempts[1]);
    assert.equal(g.runs[qa.id][1].state,"failed");
    assert.equal(g.runs[gate.id][0],undefined);
    approve(g,qa,1);
    await execute(g,host);
    assert.equal(g.runs[gate.id][1].state,"waiting");
});

test("For and For Each expand in order, resume after test one and reject unbounded counts",async ()=>{
    const g=blank(), range=make("for",{start:5,count:3,step:-2}), each=make("each",{type:"text",count:2});
    const task=make("agent");
    g.nodes=[range,each,task];
    link(g,range,each,"item");
    link(g,each,task,"brief");
    const calls=[], host={run:async (_,v)=>{ calls.push(v.brief); return {result:v.brief}; }};
    await execute(g,host,{test:true});
    assert.deepEqual(calls,["5"]);
    assert.equal(await execute(g,host),"Complete");
    assert.deepEqual(calls,["5","5","3","3","1","1"]);
    assert.equal(g.runs[each.id][3].out.repeat,2);
    assert.equal(await execute(g,host),"Complete");
    assert.equal(calls.length,6);
    for(const count of [0,-1,0.5,10001]) {
        range.data.count=count;
        assert.throws(()=>planRun(g),/count/);
    }
});

test("loop brackets follow both branches and rejoin, excluding shared inputs and batch stages",()=>{
    const g=blank(), shots=make("files"), each=make("each"), gate=make("if"), ref=make("image");
    const a=make("qa"), b=make("approval"), merge=make("merge"), seq=make("sequence"), edit=make("edit"), after=make("qa");
    g.nodes=[after,merge,a,gate,b,ref,each,shots,seq,edit];
    link(g,shots,each,"item"); link(g,each,gate,"item");
    link(g,gate,a,"file","then"); link(g,ref,a,"reference"); link(g,gate,b,"file","else");
    link(g,a,merge,"then"); link(g,b,merge,"else");
    link(g,merge,seq); link(g,seq,after); link(g,merge,edit);
    const snapshot=copy(g);
    const [scope]=loopScopes(g);
    assert.deepEqual(scope.members,new Set([each.id,gate.id,a.id,b.id,merge.id]));
    assert.deepEqual(g,snapshot);
});

test("nested and converging loops have separate brackets even while wiring an incomplete graph",()=>{
    const g=blank(), outer=make("for"), other=make("for"), inner=make("each",{type:"float"}), sum=make("math");
    g.nodes=[sum,inner,other,outer];
    assert.ok(loopScopes(g).every(s=>s.members.size===1));
    link(g,outer,inner,"item","index");
    link(g,inner,sum,"a"); link(g,other,sum,"b");
    const scopes=loopScopes(g), scope=n=>scopes.find(s=>s.root===n);
    assert.deepEqual(scope(outer).members,new Set([outer.id,inner.id,sum.id]));
    assert.deepEqual(scope(inner).members,new Set([inner.id,sum.id]));
    assert.deepEqual(scope(other).members,new Set([other.id,sum.id]));
    assert.ok(scope(outer).pad > scope(inner).pad);
    assert.equal(new Set(scopes.map(s=>s.pad)).size,3);
});

test("If only submits the chosen branch and Merge restores item order",async ()=>{
    const g=blank(), list=make("each",{type:"text"}), gate=make("if",{type:"text",operator:"contains",target:"night"});
    list.values.item="night 1\nday\nnight 2";
    const a=make("agent"), b=make("agent"), merge=make("merge",{type:"text"});
    g.nodes=[list,gate,a,b,merge];
    link(g,list,gate,"item");
    link(g,gate,a,"brief","then"); link(g,gate,b,"brief","else");
    link(g,a,merge,"then"); link(g,b,merge,"else");
    a.provider="codex";
    const jobs=[], calls=[];
    const host={enqueue:async j=>jobs.push(j),collect:async id=>({reply:"A "+jobs.find(j=>j.id===id).brief}),
        run:async (_,v)=>{calls.push(v.brief);return {result:"B "+v.brief};}};
    assert.equal(await execute(g,host),"Complete");
    assert.deepEqual(jobs.map(j=>j.shot),[1,3]);
    assert.deepEqual(calls,["day"]);
    assert.equal(g.runs[a.id][1].state,"skipped");
    assert.deepEqual(Object.values(g.runs[merge.id]).map(r=>r.out.result),["A night 1","B day","A night 2"]);
    await execute(g,host);
    assert.equal(jobs.length,2);
});

test("inactive media branches never bypass a pending manual approval",async ()=>{
    const g=blank(), list=make("files"), gate=make("if",{operator:"ends",target:".png"});
    list.values.files="a.png\nb.jpg";
    const human=make("approval"), merge=make("merge"), cut=make("edit");
    g.nodes=[list,gate,human,merge,cut];
    link(g,list,gate,"item"); link(g,gate,human,"file","then");
    link(g,human,merge,"then"); link(g,gate,merge,"else","else"); link(g,merge,cut);
    const calls=[], host={run:async (_,v)=>{ calls.push(v.files); return {result:"cut"}; }};
    assert.equal(await execute(g,host),"Needs attention");
    assert.deepEqual(calls,[]);
    approve(g,human,0);
    assert.equal(await execute(g,host),"Complete");
    assert.deepEqual(calls,[["a.png","b.jpg"]]);
});

test("Resetting an upstream item only invalidates its own repeated jobs",async ()=>{
    const g=blank(), list=make("variants"), loop=make("each",{type:"text",count:2}), task=make("agent");
    list.values.lines="a\nb";
    g.nodes=[list,loop,task];
    link(g,list,loop,"item"); link(g,loop,task,"brief");
    const calls=[], host={run:async (_,v)=>{calls.push(v.brief);return {result:v.brief};}};
    await execute(g,host);
    invalidate(g,list.id,0);
    await execute(g,host);
    assert.deepEqual(calls,["a","a","b","b","a","a"]);
});

test("An entirely inactive sequence is skipped, including its external requests",async ()=>{
    const g=blank(), list=make("files"), gate=make("if",{operator:"ends",target:".png"}), review=make("sequence");
    list.values.files="a.png\nb.png";
    review.values.brief="Check continuity";
    review.provider="codex";
    g.nodes=[list,gate,review];
    link(g,list,gate,"item"); link(g,gate,review,"file","else");
    assert.equal(await execute(g,{}),"Complete");
    assert.deepEqual(Object.values(g.runs[review.id]).map(r=>r.state),["skipped","skipped"]);
});

test("ComfyUI definitions distinguish integer, float, combo, string and Boolean widgets",()=>{
    const old = globalThis.LiteGraph;
    globalThis.LiteGraph={registered_node_types:{Sample:{nodeData:{input:{
        required:{seed:["INT"],strength:["FLOAT"],mode:[["A","B"]],flag:["BOOLEAN"]},
        optional:{model:["COMBO",{options:["M"]}]}
    }}}}};
    try {
        const node=make("workflow",{ui:{nodes:[{id:1,inputs:[{name:"label",type:"STRING"}]}]},
            graph:{1:{class_type:"Sample",inputs:{seed:0,strength:1,mode:"A",flag:false,model:"M",label:""}}}});
        node.exposed=Object.keys(node.data.graph[1].inputs).map(k=>JSON.stringify(["1",k]));
        const p=ports(node).inputs;
        assert.deepEqual(p.map(x=>x.type),["int","float","combo","boolean","combo","text"]);
        assert.deepEqual(comboChoices(node,p[2],globalThis.LiteGraph.registered_node_types),["A","B"]);
        assert.deepEqual(comboChoices(node,p[4],globalThis.LiteGraph.registered_node_types),["M"]);
        assert.throws(()=>materialize(node,{[p[0].id]:2.5}),/integer/);
        const g=blank(), real=make("float"), integer=make("int");
        g.nodes=[real,integer,node];
        assert.throws(()=>link(g,real,node,p[0].id),/Round to Int/);
        link(g,integer,node,p[1].id);
        assert.equal(materialize(node,{[p[1].id]:"0.25"}).graph[1].inputs.strength,0.25);
    } finally {globalThis.LiteGraph=old;}
});

test("Typed values feed comparisons, conditional routing and arithmetic without a host",async ()=>{
    const g=blank(), each=make("each",{type:"float"}), compare=make("compare",{operator:"greater"});
    each.values.item="0\n1.5\n-2";
    const gate=make("if",{type:"float",target:"true"}), math=make("math",{operator:"multiply"});
    math.values.b=3;
    const merge=make("merge",{type:"float"}), round=make("round");
    g.nodes=[each,compare,gate,math,merge,round];
    link(g,each,compare,"a"); link(g,compare,gate,"test"); link(g,each,gate,"item");
    link(g,gate,math,"a","then"); link(g,math,merge,"then"); link(g,gate,merge,"else","else");
    link(g,merge,round,"value");
    assert.equal(await execute(g,{}),"Complete");
    const results=n=>Object.values(g.runs[n.id]).map(r=>r.out.result);
    assert.deepEqual(results(compare),[false,true,false]);
    assert.deepEqual(results(merge),[0,4.5,-2]);
    assert.deepEqual(results(round),[0,5,-2]);
});

test("Local string and Boolean operations, combo selection and invalid values",async ()=>{
    const g=blank(), combo=make("combo"), join=make("join"), replace=make("replace"), length=make("stringLength");
    combo.values={lines:"A\nB",index:2};
    join.values={separator:"-",b:"day"};
    replace.values={find:"day",replacement:"night"};
    const flag=make("boolean"), negated=make("not"), logic=make("logic",{operator:"xor"});
    g.nodes=[combo,join,replace,length,flag,negated,logic];
    link(g,combo,join,"a"); link(g,join,replace,"string"); link(g,replace,length,"string");
    link(g,flag,negated,"value"); link(g,negated,logic,"a");
    assert.equal(await execute(g,{}),"Complete");
    assert.equal(g.runs[replace.id][0].out.result,"B-night");
    assert.equal(g.runs[length.id][0].out.result,7);
    assert.equal(g.runs[logic.id][0].out.result,true);
    const bad=make("int"); bad.values.value=1.5;
    assert.throws(()=>planRun({...blank(),nodes:[bad]}),/integer/);
    const div=make("math",{operator:"divide"});
    g.nodes.push(div);
    assert.equal(await execute(g,{}),"Needs attention");
    assert.equal(g.runs[div.id][0].state,"error");
});

test("3D layout preflights the MCP provider and resumes without regenerating the concept",async()=>{
    const g=blank(), concept=make("concept"), scene=make("buildScene");
    concept.values.brief=scene.values.brief="A cliffside village";
    g.nodes=[concept,scene];
    link(g,concept,scene);
    const calls=[];
    const host={
        run:async()=>{calls.push("concept");return {result:"/out/concept.png"};},
        enqueue:async job=>{calls.push(job.provider);assert.deepEqual(job.files,["/out/concept.png"]);},
        collect:async()=>{throw Error("offline");},
        saveScene:async()=>{calls.push("unexpected save");}
    };
    scene.provider="codex-cli";
    await assert.rejects(execute(g,host),/connected MCP/);
    assert.deepEqual(calls,[]);
    scene.provider="claude";
    await assert.rejects(execute(g,host),/offline/);
    host.collect=async()=>({state:"unavailable",summary:"Image unreadable"});
    assert.equal(await execute(g,host),"Needs attention");
    assert.equal(g.runs[scene.id][0].note,"Image unreadable");
    assert.deepEqual(calls,["concept","claude"]);
});

test("Matchmove resumes a local job, groups frames and publishes just one MCP scene task",async()=>{
    const g=blank(), files=mediaSource(["/shot.1001.exr","/shot.1002.exr"]), n=make("matchmove");
    g.nodes=[files,n]; link(g,files,n);
    const R=[[0,-1,0],[1,0,0],[0,0,1]];
    const solved={mode:"free",rms:.2,focal_px:400,frames:{
        0:{R,t:[2,0,0]},1:{R,t:[1,0,0]}}};
    const log=[];
    let pause=false, sent;
    const services={
        request:async(url,body)=>{
            if (url.startsWith("/imageviewer/mm_plate?"))
                return {kind:"sequence",name:"shot",path:"/shot.####.exr",width:800,height:400,frames:2,fps:24};
            log.push(url);
            if (url.endsWith("_track")) return {job:"a"};
            if (url.endsWith("job=a")) return {state:"done",tracks:[{}]};
            if (url.endsWith("_solve")) {
                assert.deepEqual(body.tracks,[{}]);
                pause=true;
                return {job:"b"};
            }
            if (url.endsWith("job=b")) return {state:"done",result:solved};
            throw Error(url);
        },preview:async url=>url,
    };
    const host={
        matchmove:(...args)=>trackSet(...args,services),
        enqueue:async data=>{sent=data;},
        collect:async()=>({scene:{placements:[{plate:1,position:[1,2,3],target:[1,2,2],scale:3,roll:2}]}}),
        saveMatchmove:async(layout,id,solves)=>{
            const scene=makeScene();
            const report=addCameras(scene,solves,layout.placements);
            const cam=parseScene(scene).items.find(x=>x.id===scene.activeCamera);
            assert.deepEqual(cam.tracks.position[1].v,[3,0,0]);
            assert.deepEqual(cam.tracks.rotation[1].v,[0,0,0]);
            return {path:"matched.scene.json",report};
        },
    };
    assert.equal(planRun(g)[1].sizes.get(n.id),1);
    assert.match(await execute(g,host,{test:true}),/skipped/);
    assert.equal(log.length,0);
    assert.equal(await execute(g,host,{stop:()=>pause}),"Paused");
    assert.equal(sent,undefined);
    assert.equal(g.runs[n.id][0].job.active.id,"b");
    pause=false;
    assert.equal(await execute(g,host),"Complete");
    assert.deepEqual(log,["/imageviewer/mm_track","/imageviewer/mm_job?job=a","/imageviewer/mm_solve","/imageviewer/mm_job?job=b"]);
    assert.equal(sent.plates.length,1);
    assert.equal(sent.files,undefined);
    assert.equal(sent.plates[0].images.length,2);
    assert.deepEqual(sent.plates[0].end.position,[1,0,0]);
    assert.match(g.runs[n.id][0].note,/0.20 px RMS/);
    invalidate(g,files.id,1);
    assert.equal(g.runs[n.id],undefined);
});

test("Matchmove requires complete solves and one shared timebase and brief",async()=>{
    const pose={R:[1,0,0,0,1,0,0,0,1],t:[0,0,0]};
    assert.throws(()=>relativeSolve({frames:2},{rms:.5,focal_px:100,frames:{0:pose}}),/Missing solve at frame 1/);
    const job={solves:[{frames:5,fps:24,path:"a.mov"}]};
    await assert.rejects(trackSet(["b.mov"],{},job,()=>{},()=>false,{
        request:async()=>({name:"b",path:"b.mov",frames:5,width:300,height:200,fps:25}),
    }),/frame rate/);
    const g=blank(), files=mediaSource(["a","b"]), n=make("matchmove"), briefs=make("variants");
    briefs.values.lines="x\ny";
    g.nodes=[files,n,briefs]; link(g,files,n); link(g,briefs,n,"brief");
    assert.throws(()=>planRun(g),/shared brief/);
    g.wires.pop();
    const host={matchmove:async()=>{throw Error("no camera solution");},enqueue:()=>assert.fail()};
    assert.equal(await execute(g,host),"Needs attention");
    assert.match(g.runs[n.id][0].note,/no camera solution/);
});
