// Launched by test_automation_media.py with the synthetic Matchmove fixture.
// The placement reply is fixed. Tracking, solving, saving and rendering use
// the viewer HTTP handlers and real documents.
import assert from "node:assert/strict";
import {stat} from "node:fs/promises";
import {execute} from "../js/imageViewer_automationRun.js";
import {viewerOperations,compFor} from "../js/imageViewer_automationViewer.js";
import {makeScene,parseScene} from "../js/imageViewer_scene3d.js";
import {cameraGroup} from "../js/imageViewer_automationTemplates.js";
import {blank,mediaSource,connect,make} from "../js/imageViewer_automationModel.js";
import {compile} from "../js/imageViewer_automationGroups.js";
import {cameraPreviews} from "../js/imageViewer_automationMatchmove.js";

const [base,...plates]=process.argv.slice(2);
if (base) await run();

async function run() {
    const request=async (url,data)=>{
        const response=await fetch(base+url,data ? {
            method:"POST",body:JSON.stringify(data),headers:{"Content-Type":"application/json"}
        } : {});
        const text=await response.text();
        assert.ok(response.ok,url+" "+text);
        return JSON.parse(text);
    };
    const post=(route,data)=>request("/imageviewer/"+route,data);
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const ops=viewerOperations({request,post,wait,environmentScene:makeScene,
        documentPath:async(kind,scene,name)=>(await post("scene",{format:"json",rule:true,scene,name})).path});
    const host={
        operation:ctx=>ops[ctx.n.kind](ctx),
        previews:(cams,stop)=>cameraPreviews(cams,stop,async url=>{
            const frame=await fetch(base+url);
            assert.ok(frame.ok);
            return Buffer.from(await frame.arrayBuffer()).toString("base64");
        }),
        enqueue:async data=>{
            assert.equal(data.plates.length,1);
            assert.equal(data.plates[0].images.length,2);
        },
        collect:async()=>({scene:{placements:[{plate:1,position:[0,1.6,4],target:[0,1.6,0],roll:0,scale:2}]}}),
    };
    const g=blank(), media=mediaSource(plates), group=cameraGroup();
    g.nodes=[media,group];
    connect(g,{from:media.id,out:"result",to:group.id,in:group.exposed[0]});
    const status=await execute(g,host);
    assert.equal(status,"Complete",Object.values(g.runs).map(rows=>rows[0]?.note).join(" "));
    const last=compile(g).nodes.at(-1);
    const path=g.runs[last.id][0].out.result;
    const scene=parseScene((await request("/imageviewer/scene?path="+encodeURIComponent(path))).scene);
    const camera=scene.items.find(i=>i.id===scene.activeCamera);
    assert.equal(camera.tracks.rotation.length,plates.length);

    const cut=blank(), timeline=make("timeline"), append=make("append");
    cut.nodes.push(timeline,append);
    const wire=(from,to,input)=>connect(cut,{from:from.id,out:"result",to:to.id,in:input});
    wire(timeline,append,"timeline");
    for (let i=0;i<4;i++) {
        const clip=make("createClip");
        clip.values={file:plates[i],length:0.5};
        cut.nodes.push(clip);
        wire(clip,i<2?timeline:append,i%2?"clip2":"clip");
    }
    assert.equal(await execute(cut,host),"Complete");
    const saved=cut.runs[append.id][0].out.result;
    const {edit:combined}=await request("/imageviewer/timeline?external=1&path="+encodeURIComponent(saved));
    assert.deepEqual(combined.clips.map(c=>c.file),plates.slice(0,4));
    const edit=await ops.arrange({row:{attempt:"testingEdits"},n:{kind:"arrange"},v:{timeline:saved,order:"4,3,2,1"}});
    const otio=await ops.exportTimeline({v:{timeline:edit.result}});
    const movie=await ops.renderTimeline({v:{timeline:otio.result},row:{attempt:"render"}});
    assert.ok((await stat(movie.result)).size>0);
    for (const kind of ["colorMatch","applyGrade","composite"]) {
        const data=compFor(kind,{file:plates[0],reference:plates[1],foreground:plates[1],width:160,height:120,
            frames:1,fps:24,amount:0.6,settings:{gamma:1,gain:0.8,offset:0}});
        const {path}=await post("automation",{action:"comp",data});
        const r=await post("comp_render",{path,name:"verify"+kind,format:"png"});
        let item;
        for (let i=0;i<200;i++) {
            await wait(100);
            item=await post("comp_render?job="+r.job);
            if (["done","error"].includes(item.state)) break;
        }
        assert.equal(item.state,"done",JSON.stringify(item));
        assert.ok((await stat(item.result.path)).size>0);
    }
}
