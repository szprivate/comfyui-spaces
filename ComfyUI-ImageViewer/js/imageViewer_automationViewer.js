// Production operations use the same local render, edit, scene and matchmove
// APIs as the editors. A graph may select an operation, never an endpoint.
import {newComp,makeNode,addNode} from "./imageViewer_compModel.js";
import {makePrimitiveItem,makeCameraItem,parseScene,newId} from "./imageViewer_scene3d.js";
import {makeLightItem} from "./imageViewer_worldData.js";
import {nativeJob,relativeSolve,sameSequence,addCameras} from "./imageViewer_automationMatchmove.js";
import {objectToItem,unwrapEuler,fovV} from "./imageViewer_matchmoveData.js";

const result=value=>({result:value});
const xyz=v=>[v.x,v.y,v.z];
function positive(...values) {
    if (values.some(x=>!Number.isFinite(x) || x<=0)) throw Error("Use positive dimensions, duration, scale and frame rate");
}
function colour(c) {
    if (!/^#[a-f\d]{6}$/i.test(c)) throw Error("Use a #RRGGBB colour");
    return c;
}
function find(scene,label) {
    const matches=scene.items.filter(k=>k.name===label || k.id===label);
    if (matches.length!==1) throw Error("Specify a unique scene item name or ID");
    return matches[0];
}

export function compFor(kind,v) {
    positive(v.width,v.height,v.frames,v.fps);
    const c=newComp(v);
    c.nodes=c.nodes.filter(n=>n.type!=="constant");
    const add=(type,x,y,data)=>addNode(c,makeNode(c,type,{x,y,...data})).id;
    const read=(file,x=0)=>add("read",x,0,{file,missing:"error"});
    let node;
    if (kind==="renderScene") {
        const source=add("scenefile3d",0,0,{file:v.scene});
        const cam=add("camera3d",260,150,{from_scene:v.label,inputs:[source]});
        node=add("render3d",0,310,{renderer:"3D space",inputs:[source,cam]});
    } else if (kind==="colorMatch") {
        node=add("colormatch",120,180,{inputs:[read(v.file),read(v.reference,280)],amount:v.amount});
    } else if (kind==="applyGrade") {
        const {gain,offset,gamma}=v.settings;
        if (![gain,offset,gamma].every(Number.isFinite) || gamma<=0) throw Error("Invalid grade");
        node=add("grade",0,180,{inputs:[read(v.file)],gain,offset,gamma});
    } else {
        node=add("merge",150,180,{inputs:[read(v.file),read(v.foreground,280),v.mask?read(v.mask,560):null]});
    }
    Object.assign(c.nodes.find(n=>n.id===c.output),{inputs:[node],y:530});
    return c;
}

export function viewerOperations({request,post,wait,documentPath,environmentScene,render}) {
    const get=(route,path)=>request("/imageviewer/"+route+"?"+new URLSearchParams({path,external:1}));
    const plate=async (path,single="1")=>{
        const p=await request("/imageviewer/mm_plate?"+new URLSearchParams({path,single}));
        positive(p.width,p.height,p.frames);
        return p;
    };
    const sceneFor=async path=>parseScene((await get("scene",path)).scene);
    const comp=async path=>(await get("comp",path)).comp;
    const saveScene=(s,row)=>documentPath("scene",s,"scene_"+row.attempt.slice(0,12));
    const native=(stage,body,ctx)=>nativeJob(stage,body,ctx.job,ctx.save,ctx.stop,{request,wait});
    async function pixels({n,v,batch}) {
        const {batchRows,...values}=v;
        return post("automation",{action:"pixels",op:n.kind,values,files:batch?.map(x=>x.file)});
    }
    async function draw({n,v,row,job,save}) {
        if (n.kind==="renderScene" && !v.label) {
            const s=await sceneFor(v.scene);
            v.label=s.items.find(x=>x.id===s.activeCamera)?.name;
            if (!v.label) throw Error("Choose a scene camera");
        }
        const data=n.kind==="renderComp" ? await comp(v.source) : compFor(n.kind,v);
        if (!job.path) {
            job.path=v.source || await documentPath("comp",data);
            await save();
        }
        const path=await render("comp",data,job,save,"auto_"+row.attempt.slice(0,12));
        return {result:path,document:job.path};
    }
    async function mutate({n,v,row}) {
        const s=await sceneFor(v.scene);
        let item;
        if (n.kind==="insertObject") {
            const {shape,name,position,rotation,scale,color}=v.item;
            if (!["box","sphere","plane","cylinder","cone","torus"].includes(shape)) throw Error("Provide a primitive object");
            const obj=makePrimitiveItem(shape,name);
            delete obj.offset;
            s.items.push(Object.assign(obj,{position,rotation,scale,color:colour(color)}));
        } else if (n.kind==="addObject") {
            item=makePrimitiveItem(v.shape,v.label);
            delete item.offset;
            item.color=colour(v.color);
        } else if (n.kind==="addLight") {
            item=makeLightItem(newId("light"),v.light);
            item.name="Light "+s.items.length;
            Object.assign(item.light,{color:colour(v.color),intensity:v.power});
        } else if (n.kind==="addCamera") {
            positive(v.fov,v.width,v.height);
            if (v.fov>175) throw Error("Camera FOV must be at most 175°");
            item=makeCameraItem(v.label,{rotation:[0,0,0],resolution:[v.width,v.height],fov:v.fov});
            s.activeCamera=item.id;
        } else if (n.kind==="setTransform") {
            const target=find(s,v.label);
            for (const k of ["position","rotation","scale"]) {
                if (target.tracks?.[k]?.length) throw Error("Set the parent transform of an animated item");
                if (!Array.isArray(v.pose[k]) || v.pose[k].length!==3 || !v.pose[k].every(Number.isFinite)) throw Error("Invalid transform");
                target[k]=v.pose[k];
            }
        } else if (n.kind==="setMotion") {
            const target=find(s,v.label);
            const keys=v.motion.keys;
            if (!keys?.length) throw Error("Provide an object solve");
            for (const k of ["position","rotation"]) target.tracks[k]=keys.map(key=>({f:key.f,v:key[k],ease:"linear"}));
            s.length=Math.max(s.length,keys.at(-1).f+1);
        } else if (n.kind==="alignCameras") {
            row.note=addCameras(s,v.cameras,v.placements);
        }
        if (item) { item.position=xyz(v); s.items.push(item); }
        return {result:await saveScene(s,row),...(item && {item}),...(row.note && {report:{summary:row.note}})};
    }
    async function timeline({n,v,batch,row}) {
        const edit=v.timeline ? (await get("timeline",v.timeline)).edit : {clips:[],settings:{fps:v.fps}};
        if (!Array.isArray(edit?.clips)) throw Error("Expected an editable timeline");
        if (n.kind==="arrange") {
            const order=v.order.split(",").map(x=>Number(x.trim())-1);
            if (new Set(order).size!==edit.clips.length || order.length!==edit.clips.length || order.some(i=>!edit.clips[i]))
                throw Error("List every clip number exactly once");
            edit.clips=order.map(i=>edit.clips[i]);
        } else {
            if (n.kind==="timeline") positive(v.fps);
            for (const {clip} of batch) {
                positive(clip.length);
                if (!clip.file || !(clip.in>=0)) throw Error("Invalid clip");
                edit.clips.push({file:clip.file,in:clip.in,length:clip.length});
            }
        }
        const r=v.timeline ? await post("automation",{action:"editCopy",source:v.timeline,edit}) :
            await post("timeline",{new:true,name:"cut_"+row.attempt.slice(0,12),edit});
        if (!r.otio) throw Error("Timeline save failed");
        return result(r.otio);
    }
    const ops={
        metadata:async({v})=>{
            const {name,width,height,fps,frames,kind,first}=await plate(v.file);
            return {result:{name,width,height,fps,frames,kind,first},width,height,fps,frames};
        },
        extract:pixels,sample:pixels,proxy:pixels,sheet:pixels,mask:pixels,applyLayer:pixels,
        inpaint:pixels,outpaint:pixels,difference:pixels,
        saveCopy:({v})=>post("automation",{action:"copy",source:v.file}),
        exportTimeline:({v})=>post("automation",{action:"copy",source:v.timeline}),
        plateSet:async({v,batch,stop})=>{
            const plates=[];
            for (const {file} of batch) {
                if (stop()) return;
                if (plates.some(p=>sameSequence(p,file))) continue;
                const p=await plate(file,v.images==="single"?"1":"0");
                if (plates.some(other=>other.path===p.path)) continue;
                const first=plates.find(other=>other.frames>1);
                if (p.frames>1 && first && Math.abs(first.fps-p.fps)>.001) throw Error("Conform moving plates to one frame rate");
                if (plates.length>=16) throw Error("Use up to 16 distinct plates per matchmove set");
                plates.push(p);
            }
            return result(plates.map(p=>p.path));
        },
        trackFeatures:async ctx=>{
            const {file,count,region}=ctx.v;
            const {path,name,width,height,frames,fps,kind,camera}=await plate(file);
            const p={path,name,width,height,frames,fps,kind,focal:camera?.fov_h>0?width/2/Math.tan(camera.fov_h*Math.PI/360):null};
            if (frames===1) return result({plate:p,tracks:[]});
            if (count<8 || count>1000) throw Error("Use 8–1,000 features");
            const r=await native("track",{path,mode:"auto",from:0,to:frames-1,n:count},ctx);
            if (!r) return;
            let tracks=r.tracks;
            if (region) {
                const [x,y,w,h]=region.split(",").map(Number);
                positive(w,h);
                tracks=tracks.filter(t=>{
                    const [,u,v]=t.keys[0];
                    return u>=x && u<x+w && v>=y && v<y+h;
                });
            }
            if (!tracks?.length) throw Error(name+" · no usable tracks");
            return result({plate:p,tracks});
        },
        solveCamera:async ctx=>{
            const {plate:p,tracks}=ctx.v.tracks;
            const {width,height,frames,focal}=p;
            if (ctx.v.focal<0) throw Error("Focal length must be non-negative");
            const lens=ctx.v.focal || focal;
            if (frames===1) return {result:{...p,mode:"static",fov:lens ? fovV(lens,height) : null},points:[]};
            const response=await native("solve",{width,height,tracks,focal_px:ctx.v.focal||focal,mode:ctx.v.motion,range:[0,frames-1]},ctx);
            if (!response) return;
            const raw=response.result;
            const solved=relativeSolve(p,raw);
            return {result:{...p,...solved,raw:{frames:raw.frames,focal_px:raw.focal_px,points:raw.points}},
                points:solved.landmarks.map(q=>q.xyz),error:raw.rms};
        },
        solveObject:async ctx=>{
            const {camera,tracks}=ctx.v;
            if (!camera.raw || tracks.plate.path!==camera.path) throw Error("Use object tracks and moving camera from the same plate");
            const response=await native("solve",{width:camera.width,height:camera.height,camera:camera.raw,object:"object",
                tracks:tracks.tracks.map(t=>({...t,group:"object"}))},ctx);
            if (!response) return;
            let prev;
            const keys=Object.entries(response.result.frames).map(([f,c])=>{
                const pose=objectToItem(c.R,c.t);
                prev=unwrapEuler(pose.rotation,prev);
                return {f:+f,position:pose.position,rotation:prev};
            });
            return result({keys,rms:response.result.rms});
        },
        evaluateSolve:({v,row})=>{
            const {name,mode,rms}=v.camera;
            const pass=Number.isFinite(rms) && rms<=v.limit;
            row.note=name+" · "+mode+" · "+(rms==null?"Static pose, no measured error":rms+" px RMS");
            return {result:v.camera,pass,report:{summary:row.note,pass}};
        },
        combinePlacements:({batch})=>result(batch.flatMap(({item})=>item).map((p,i)=>({...p,plate:i+1}))),
        placeCamera:({v})=>result([{plate:v.plate,position:v.pose.position,rotation:v.pose.rotation,
            scale:v.pose.scale[0],fov:v.camera.fov || 45}]),
        newScene:async({v,row})=>{
            positive(v.fps,v.frames);
            const s=environmentScene(v.layout || {objects:[],lights:[]},v.layout?.reference);
            s.fps=v.fps; s.length=v.frames;
            return result(await saveScene(s,row));
        },
        loadScene:async({v})=>{await sceneFor(v.path);return result(v.path);},
        insertObject:mutate,addObject:mutate,addCamera:mutate,addLight:mutate,setTransform:mutate,setMotion:mutate,alignCameras:mutate,
        renderScene:draw,renderComp:draw,colorMatch:draw,applyGrade:draw,composite:draw,
        loadComp:async({v})=>{await comp(v.path);return result(v.path);},
        applyComp:async({v})=>{
            const c=await comp(v.source);
            const read=c.nodes.find(n=>n.type==="read" && (!v.label || n.id===v.label || n.name===v.label));
            if (!read) throw Error("Choose a Read node in the Comp");
            read.file=v.file;
            return result(await documentPath("comp",c));
        },
        createClip:({v})=>{
            positive(v.length);
            if (v.start<0) throw Error("In must be non-negative");
            return result({file:v.file,id:v.label || v.file.split(/[\\/]/).pop(),in:v.start,length:v.length});
        },
        trim:({v})=>{
            positive(v.length);
            if (v.start<0 || v.start+v.length>v.clip.length) throw Error("Trim must stay inside the clip");
            return result({...v.clip,in:v.clip.in+v.start,length:v.length});
        },
        clipFile:({v})=>result(v.clip.file),
        timeline,append:timeline,arrange:timeline,
        renderTimeline:async({v,row})=>result((await post("timeline_render",{path:v.timeline,external:1,name:"cut_"+row.attempt.slice(0,12)})).path),
    };
    return ops;
}
