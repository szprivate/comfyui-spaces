// Templates are plain graph snapshots built with the same functions used
// when an artist groups a selection. Every inner node stays editable.
import {blank,make,connect,mediaSource} from "./imageViewer_automationModel.js";
import {collapse} from "./imageViewer_automationGroups.js";
import {presetData} from "./imageViewer_automationRegistry.js";

function builder() {
    const doc=blank();
    function node(kind,data={},name) {
        const n=make(kind,data,name);
        n.x=doc.nodes.length*310; n.y=0;
        doc.nodes.push(n);
        return n;
    }
    const wire=(a,b,input,out="result")=>connect(doc,{from:a.id,to:b.id,in:input,out});
    function wrap(name,inputs,outputs) {
        const n=collapse(doc,new Set(doc.nodes.map(c=>c.id)),name);
        const label=([child,id,title])=>{
            const key=JSON.stringify([child.id,id]);
            (n.data.labels??={})[key]=title;
            return key;
        };
        n.exposed=inputs.map(label);
        n.outputs=outputs.map(label);
        return n;
    }
    return {node,wire,wrap};
}
export function cameraGroup() {
    const {node,wire,wrap}=builder();
    const plates=node("plateSet"), spread=node("spread"), tracks=node("trackFeatures"),
        camera=node("solveCamera"), quality=node("evaluateSolve"), collect=node("collect",{type:"camera"}),
        agent=node("reconstruct"), create=node("newScene"), align=node("alignCameras");
    // Separate the per-plate solve from the shared layout and scene.
    [quality,collect,agent,create,align].forEach((n,i)=>{
        n.x=[0,310,620,930,930][i]; n.y=i<4?330:620;
    });
    agent.values.brief="Build one environment from these plates. Match the cameras using shared landmarks and ground level.";
    wire(plates,spread,"items"); wire(spread,tracks,"file"); wire(tracks,camera,"tracks");
    wire(camera,quality,"camera"); wire(quality,collect,"item");
    wire(collect,agent,"cameras"); wire(agent,create,"layout"); wire(create,align,"scene");
    wire(collect,align,"cameras"); wire(agent,align,"placements","placements");
    return wrap("Matchmove plates",[[plates,"file","Plates"],[plates,"images","Numbered images"],
        [camera,"motion","Camera motion"],[agent,"brief","Brief"]],
        [[align,"result","3D scene"],[collect,"result","Cameras"],[align,"report","Report"]]);
}
export function environmentGroup() {
    const {node,wire,wrap}=builder();
    const draft=node("draftScene"), create=node("newScene");
    wire(draft,create,"layout");
    return wrap("Build 3D scene",[[draft,"file","Concept image"],[draft,"brief","Brief"]],[[create,"result","3D scene"]]);
}
export function reviewGroup(grade=false) {
    const {node,wire,wrap}=builder();
    const look=grade && node("image",{},"Look frame"), match=grade && node("colorMatch");
    const qa=node("sequence"), human=node("approval");
    qa.values.brief=grade?"Check the grade against the reference across shots.":"Check continuity, eyelines, lighting and geography across cuts.";
    if (match) {
        wire(look,match,"reference"); wire(look,qa,"reference"); wire(match,qa,"file");
        look.y=370;
    }
    wire(qa,human,"file"); wire(qa,human,"note","report");
    const inputs=grade ? [[match,"file","Plates"],[look,"file","Look frame"],[match,"amount","Amount"]] :
        [[qa,"file","Media"],[qa,"reference","Reference"]];
    return wrap(grade?"Grade and review":"Continuity and approval",[...inputs,[qa,"brief","Brief"]],
        [[human,"result","Approved"],[qa,"report","Report"]]);
}
export function storyboardGroup() {
    const {node,wire,wrap}=builder();
    const plan=node("structured",presetData("storyboard"),"Storyboard Artist");
    const unpack=node("spread",{type:"text"}), generate=node("concept",{panel:true},"Generate panel");
    const review=node("sequence",{},"Review edit continuity"), clip=node("createClip"), cut=node("timeline");
    review.values.brief="Review the panels in cut order. Flag jumps in action, screen direction, geography, eyelines, character or lighting continuity. Give a shot number and a specific editing suggestion for each issue.";
    [review,clip,cut].forEach((n,i)=>{ n.x=i*310; n.y=310; });
    wire(plan,unpack,"items"); wire(unpack,generate,"brief"); wire(generate,review,"file"); wire(review,clip,"file"); wire(clip,cut,"clip");
    return wrap("Storyboard to edit",[[plan,"source","Screenplay"],[plan,"brief","Instructions"],[clip,"length","Seconds per clip"]],
        [[review,"result","Panels"],[review,"report","Review"],[cut,"result","Timeline"]]);
}
export function backgroundGroup() {
    const {node,wire,wrap}=builder();
    const mask=node("mask"), comp=node("composite"), qa=node("sequence"), human=node("approval");
    wire(mask,comp,"mask");
    qa.values.brief="Check the matte edges, ground lighting and background continuity in cut order.";
    wire(comp,qa,"file"); wire(qa,human,"file"); wire(qa,human,"note","report");
    return wrap("DMP composite and review",[[comp,"file","Background"],[comp,"foreground","Plates"],[mask,"file","Foreground mask"],
        [comp,"frames","Frames"],[qa,"brief","Brief"]],[[human,"result","Approved"],[comp,"document","Comp"]]);
}
export function starter(kind) {
    const group=kind==="boards" ? storyboardGroup() : backgroundGroup();
    const nodes=kind==="boards" ? [make("string",{},"Screenplay")] :
        [mediaSource([],"Background"),mediaSource([],"Plates"),mediaSource([],"Mattes")];
    const g=blank();
    g.name=group.name;
    group.x=330; group.y=100;
    g.nodes=[...nodes,group];
    nodes.forEach((n,i)=>{
        n.x=0; n.y=i*190;
        connect(g,{from:n.id,out:"result",to:group.id,in:group.exposed[i]});
    });
    return g;
}
