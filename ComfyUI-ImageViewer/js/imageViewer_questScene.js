// A data-only projection of the visible render tree. Never serialise arbitrary
// Object3D/userData, project files, paths, shaders or external resource URLs.
import {packed, previewTextures} from "./imageViewer_vcamData.js";

const MiB=1024*1024;
const limitError=reason=>Error(reason+" Reduce the scene or enable Bypass size limits in Quest scene and retry.");
const yieldUI=()=>new Promise(resolve=>setTimeout(resolve,0));

function attribute(a) {
    // Includes interleaved attributes and normalised integer colours/weights.
    const values=new Float32Array(a.count*a.itemSize);
    for(let i=0;i<a.count;i++) for(let c=0;c<a.itemSize;c++) values[i*a.itemSize+c]=a.getComponent(i,c);
    return {size:a.itemSize,data:packed(values)};
}

function geometry(g) {
    const attributes={}, morph={};
    for(const key of ["position","normal","uv","color","skinIndex","skinWeight","tangent"]) {
        if(g.attributes[key]) attributes[key]=attribute(g.attributes[key]);
    }
    for(const key of ["position","normal","color"]) {
        if(g.morphAttributes[key]) morph[key]=g.morphAttributes[key].map(attribute);
    }
    return {attributes,morph,relative:g.morphTargetsRelative,
        index:g.index && packed(Uint32Array.from(g.index.array)),
        groups:g.groups.map(({start,count,materialIndex})=>({start,count,materialIndex})),
        start:g.drawRange.start,count:Number.isFinite(g.drawRange.count)?g.drawRange.count:null};
}

function material(m,maps) {
    if(!m?.visible) return {visible:false};
    const result={color:m.color.getHex(),emissive:m.emissive?.getHex()??0,
        emissiveIntensity:m.emissiveIntensity??1,roughness:m.roughness??1,metalness:m.metalness??0,
        side:m.side,flatShading:!!m.flatShading,vertexColors:m.vertexColors,
        opacity:m.opacity,alphaTest:m.alphaTest,transparent:m.transparent,unlit:!!m.isMeshBasicMaterial};
    if(maps) for(const key of ["map","normalMap","roughnessMap","metalnessMap","emissiveMap","alphaMap"]) {
        const index=maps.add(m[key]);
        if(index!=null) result[key]=index;
    }
    return result;
}

// A panorama is shared only with texture sharing enabled and the full scene.
// HDRLoader / EXRLoader provide raw RGBA samples instead of a canvas image.
function sky(view,maps,size) {
    const {background:tex,environment,backgroundIntensity,environmentIntensity}=view.scene;
    if(!maps || !tex?.isTexture || !view.libs) return;
    const T=view.libs.THREE;
    if(tex.mapping!==T.EquirectangularReflectionMapping) return;
    const info={backgroundIntensity,environmentIntensity,lighting:!!environment};
    if(!tex.isDataTexture) {
        const index=maps.add(tex);
        if(index!=null) return {...info,index};
        return;
    }
    const {width:w,height:h,data}=tex.image;
    if(!w || !h || data?.length!==4*w*h || ![T.HalfFloatType,T.FloatType].includes(tex.type)) return;
    const width=Math.min(size,w),height=Math.max(1,Math.round(h*width/w));
    if(height>size) return;
    const pixels=new Uint16Array(width*height*4);
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
        const src=(Math.floor(y*h/height)*w+Math.floor(x*w/width))*4;
        for(let i=0;i<4;i++) pixels[4*(y*width+x)+i]=tex.type===T.HalfFloatType ?
            data[src+i] : T.DataUtils.toHalfFloat(data[src+i]);
    }
    return {...info,width,height,flipY:tex.flipY,half:packed(pixels)};
}

// Capture the result of Spaces' actual frame evaluator (constraints, sequencer,
// imported clips, control rigs). Restore the desktop before every event-loop yield.
async function bake(view,objects,nodes,range,progress,unlimited) {
    const total=range.end-range.start+1;
    if(total<2) return;
    if(!unlimited && total>18000) throw limitError("Playback range exceeds 18,000 frames.");
    const tracks=new Map();
    let remaining=16*MiB, frame=range.start;
    const pose=o=>o.morphTargetInfluences?.length ? [...o.matrix.elements,...o.morphTargetInfluences] : o.matrix.elements;
    while(frame<=range.end) {
        const restore=view.sceneFrame??0, start=performance.now();
        const cam=view.activeCameraObject(), pos=cam.position.clone(), rot=cam.quaternion.clone();
        const projection=cam.projectionMatrix.clone(), fov=cam.fov;
        try {
            do {
                view.applyFrame(frame,true);
                for(let i=0;i<objects.length;i++) {
                    const o=objects[i];
                    if(o.matrixAutoUpdate) o.updateMatrix();
                    const values=pose(o), node=nodes[i];
                    let track=tracks.get(i);
                    if(frame===range.start) {node.initial=Array.from(values);continue;}
                    if(!track) {
                        if(!values.some((v,j)=>Math.abs(v-node.initial[j])>1e-7)) continue;
                        remaining-=values.length*total*4;
                        if(!unlimited && remaining<0) throw limitError("Motion exceeds 16 MiB.");
                        track=new Float32Array(values.length*total);
                        for(let f=0;f<frame-range.start;f++) track.set(node.initial,f*values.length);
                        tracks.set(i,track);
                    }
                    track.set(values,(frame-range.start)*values.length);
                }
                frame++;
            } while(frame<=range.end && performance.now()-start<15);
        } finally {
            view.applyFrame(restore,true);
            cam.position.copy(pos);cam.quaternion.copy(rot);cam.fov=fov;
            cam.projectionMatrix.copy(projection);
            cam.projectionMatrixInverse.copy(projection).invert();
            view.scene.updateMatrixWorld(true);
        }
        progress("Preparing motion", (frame-range.start)/total);
        await yieldUI();
    }
    for(const [i,track] of tracks) nodes[i].motion=packed(track);
}

// Include descendants of an Outliner selection. No selection must never
// silently expand to the full scene.
export function selectedMeshes(view,selection) {
    const visible=view._ptContent(null);
    if(!selection) return visible;
    const matches=visible.filter(mesh=>{
        for(let o=mesh;o && o!==view.scene;o=o.parent) {
            if(selection.has(o.userData.imageViewerItemId)) return true;
        }
        return false;
    });
    if(!matches.length) throw Error("Select visible objects or groups in the Outliner and update the scene.");
    return matches;
}

export async function questScene(view,doc,{range,textureSize,moveId,progress,selection,unlimited=false}) {
    const textures=textureSize ? previewTextures(doc,textureSize,unlimited) : null;
    const objects=[], nodes=[], geometries=[], meshes=[], lights=[];
    const locators=new Map(), resources=new Map();
    let triangles=0, bytes=0;
    function node(o) {
        if(!o || o===view.scene) return -1;
        if(!locators.has(o)) {
            const parent=node(o.parent);
            if(!unlimited && nodes.length>=4096) throw limitError("Scene exceeds 4,096 transforms.");
            locators.set(o,nodes.length);
            objects.push(o);
            nodes.push({parent,bone:!!o.isBone,initial:[...o.matrix.elements,...(o.morphTargetInfluences||[])]});
        }
        return locators.get(o);
    }
    view.scene.updateMatrixWorld(true);
    const visible=selectedMeshes(view,selection);
    const panorama=selection ? undefined : sky(view,textures,textureSize);
    for(const o of visible) {
        const g=o.geometry, count=g.index?.count??g.attributes.position.count;
        if(!count || (o.isInstancedMesh && !o.count)) continue;
        triangles+=Math.ceil(count/3)*(o.isInstancedMesh?o.count:1);
        if(!unlimited && (triangles>1000000 || meshes.length>=1024))
            throw limitError("Scene exceeds 1M triangles or 1,024 meshes.");
        if(!resources.has(g)) {
            const attrs=[...Object.values(g.attributes),...Object.values(g.morphAttributes).flat()];
            bytes+=attrs.reduce((n,a)=>n+a.count*a.itemSize*4,0)+(g.index?.count||0)*4;
            if(!unlimited && bytes>32*MiB) throw limitError("Geometry exceeds 32 MiB.");
            resources.set(g,geometries.length);
            geometries.push(geometry(g));
        }
        const list=Array.isArray(o.material)?o.material:[o.material];
        const mesh={node:node(o),geometry:resources.get(g),multi:Array.isArray(o.material),
            materials:list.map(m=>material(m,textures)),id:moveId(o)};
        if(o.isInstancedMesh) {
            mesh.instances=packed(o.instanceMatrix.array.subarray(0,o.count*16));
            if(o.instanceColor) mesh.colors=packed(o.instanceColor.array.subarray(0,o.count*3));
        }
        if(o.isSkinnedMesh) mesh.skin={bones:o.skeleton.bones.map(node),
            inverses:o.skeleton.boneInverses.map(m=>m.toArray()),bind:o.bindMatrix.toArray()};
        meshes.push(mesh);
    }
    view.scene.traverseVisible(o=>{
        if(!o.isLight || !["PointLight","DirectionalLight","SpotLight","AmbientLight","HemisphereLight"].includes(o.type)) return;
        lights.push({type:o.type,node:node(o),color:o.color.getHex(),ground:o.groundColor?.getHex(),
            intensity:o.intensity,distance:o.distance,decay:o.decay,angle:o.angle,penumbra:o.penumbra,
            target:o.target ? node(o.target) : -1});
    });
    if(!unlimited && lights.length>16) throw limitError("Scene exceeds 16 lights.");
    if(meshes.length) await bake(view,objects,nodes,range,progress,unlimited);
    return {header:{...range,triangles,panorama,background:view.scene.background?.isColor ? view.scene.background.getHex() : null},
        nodes,geometries,meshes,lights,textures:textures?.textures||[]};
}

// Bound each WebSocket message independently of the size of an individual mesh.
// Unchanged resources stay on the device when the operator refreshes a shot.
export async function transferScene(packet,previous,send,buffered,progress,{unlimited=false}={}) {
    const next=new Map(), counts={};
    let size=0;
    for(const [key,list] of Object.entries(packet)) {
        const rows=key==="header"?[list]:list;
        counts[key]=rows.length;
        rows.forEach((value,i)=>{
            const data=JSON.stringify(value);
            size+=data.length;
            if(!unlimited && size>80*MiB) throw limitError("Scene exceeds 80 MiB.");
            next.set(key+"/"+i,data);
        });
    }
    send({type:"beginScene",counts});
    let sent=0;
    for(const [key,data] of next) {
        if(previous?.get(key)!==data) {
            for(let i=0;i<data.length;i+=262144) {
                while(buffered()>1024*1024) {progress("Sending scene",sent/size);await yieldUI();}
                send({type:"scenePart",key,first:i===0,data:data.slice(i,i+262144)});
            }
        }
        sent+=data.length;
    }
    send({type:"endScene"});
    return next;
}
