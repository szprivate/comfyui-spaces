// Sensor coordinates are right-handed, Y up, looking down -Z (WebXR and ARKit).
import { FILMBACK_PRESETS } from "./imageViewer_cameraLens.js";
import { cameraResolution, makeCameraItem, uniqueName } from "./imageViewer_scene3d.js";

export const shotRatios=["16:9","2.39:1","2.35:1","2:1","1.85:1","21:9","3:2","4:3","1:1","4:5","9:16"];

// Index zero keeps the source format, including custom camera dimensions.
// Fit the requested ratio to the long edge without stretching the image.
export function shotFormat(base,ratioIndex,filmIndex) {
    const ratio=shotRatios[ratioIndex-1], film=FILMBACK_PRESETS[filmIndex-1];
    if(!ratio && !film) return base;
    const item={...base};
    if(ratio) {
        const [x,y]=ratio.split(":").map(Number);
        const edge=Math.max(...cameraResolution(base));
        const short=Math.max(2,2*Math.round(edge*Math.min(x,y)/Math.max(x,y)/2));
        item.resolution=x===y ? [edge,edge] : x>y ? [edge,short] : [short,edge];
    }
    if(film) item.filmback=film.slice(1);
    return item;
}

export function validPose(data) {
    const vector = (a, n, limit) => Array.isArray(a) && a.length === n &&
        a.every(v => Number.isFinite(v) && Math.abs(v) <= limit);
    return vector(data?.p, 3, 10000) && vector(data.q, 4, 1.01) && Math.abs(Math.hypot(...data.q)-1) < .02;
}

// Keep the initial world-space framing when attaching to an existing rig.
// Rotation is kept separate from scale, including for nested locators.
export function mountLocal(T,position,orientation,mount) {
    const rotation=new T.Quaternion();
    mount.decompose(new T.Vector3(),rotation,new T.Vector3());
    position.applyMatrix4(mount.clone().invert());
    orientation.premultiply(rotation.invert()).normalize();
}

export function tracker(T, start) {
    const q = a => new T.Quaternion().fromArray(a).normalize();
    const vec = a => new T.Vector3().fromArray(a);
    const radians = Math.PI/180;
    let origin, align, base, previous = start.rotation, pos = vec(start.position);
    let rotation = new T.Quaternion().setFromEuler(new T.Euler(...previous.map(v=>v*radians)));
    const nearest = (a,i) => a + 360*Math.round((previous[i]-a)/360);
    return {
        // Automatic recalibration keeps the shot. An explicit recenter restores
        // the original mount-local camera pose before sampling a fresh origin.
        reset() { origin = null; },
        recenter({orientationOnly=false}={}) {
            origin = null;
            if(!orientationOnly) pos.fromArray(start.position);
            previous = start.rotation.slice();
            rotation.setFromEuler(new T.Euler(...previous.map(v=>v*radians)));
        },
        sample(data, scale, smoothing, locks, dt, placed=false, mount=null) {
            if (!validPose(data)) return null;
            const target=vec(data.p), facing=q(data.q), first=!origin;
            if (first) {
                origin = target.clone();
                base = pos.clone();
                align = rotation.clone().multiply(facing.clone().invert());
            }
            if (placed) {
                // In Passthrough the headset already mapped metres into the
                // placed scene. Store parented takes in the rig's local space.
                if (mount) mountLocal(T,target,facing,mount);
            } else {
                target.sub(origin).applyQuaternion(align).multiplyScalar(scale).add(base);
                facing.premultiply(align);
            }
            const alpha = smoothing && !(first && placed) ? 1-Math.exp(-dt/smoothing) : 1;
            pos.lerp(target, alpha);
            rotation.slerp(facing, alpha);
            const angles = new T.Euler().setFromQuaternion(rotation, "XYZ").toArray().slice(0,3).map(v=>v/radians);
            // Pick the equivalent XYZ solution closest to the last frame, including across ±90° yaw.
            const options = [angles, [angles[0]+180,180-angles[1],angles[2]+180]].map(a=>a.map(nearest));
            const delta = a => Math.hypot(...a.map((v,i)=>v-previous[i]));
            const result = delta(options[0]) <= delta(options[1]) ? options[0] : options[1];
            for (let i=0;i<3;i++) {
                if (locks[i]) pos.setComponent(i, base.getComponent(i));
                if (locks[3+i]) result[i]=previous[i];
            }
            previous=result;
            rotation.setFromEuler(new T.Euler(...result.map(v=>v*radians)));
            return {position:pos.toArray(), rotation:result};
        },
    };
}

// Continue the original camera's sequence even if a take is used as the
// next source or earlier takes were deleted.
function takeName(scene,source) {
    const base=source.name?.trim().replace(/_take\d{3,}$/i,"") || "Camera";
    const prefix=base+"_take";
    let last=0;
    for(const {name} of scene.items) {
        if(!name?.startsWith(prefix)) continue;
        const suffix=name.slice(prefix.length);
        if(/^\d{3,}$/.test(suffix) && Number.isSafeInteger(+suffix)) last=Math.max(last,+suffix);
    }
    return prefix+String(last+1).padStart(3,"0");
}

// Resample irregular network arrivals on the shot's frame grid. Times in milliseconds.
export function makeTake(scene, source, samples, first, lens, still=false, lastFrame=Infinity) {
    const initial = samples[0];
    const camera = makeCameraItem(still ? uniqueName(scene,"Virtual camera") : takeName(scene,source), {
        position:initial.position.slice(), rotation:initial.rotation.slice(), fov:initial.fov, ...lens,
    });
    for (const k of ["filmback","filmFit","resolution","clip","shift"]) {
        if (source[k] != null) camera[k]=structuredClone(source[k]);
    }
    if (still) return camera;
    const count=Math.min(18000, lastFrame-first+1, 1+Math.round((samples.at(-1).time-initial.time)*scene.fps/1000));
    const tracks = camera.tracks = {position:[], rotation:[], fov:[]};
    let j=0;
    for (let i=0;i<count;i++) {
        const t=initial.time+i*1000/scene.fps;
        while (j+1<samples.length && samples[j+1].time<=t) j++;
        const a=samples[j], b=samples[j+1] || a;
        const w=b===a ? 0 : (t-a.time)/(b.time-a.time);
        const mix=(x,y)=>x+(y-x)*w;
        for (const key of Object.keys(tracks)) {
            const v=key==="fov" ? mix(a.fov,b.fov) : a[key].map((x,k)=>mix(x,b[key][k]));
            tracks[key].push({f:first+i,v,ease:"linear"});
        }
    }
    return camera;
}

// Keep the time left over after a wrap. Sensor packets need not arrive on the
// frame boundary, so interpolate the first pose of each new pass there.
export function splitPasses(session, pose) {
    const {loop,scene} = session;
    const complete=[];
    if (!loop) return complete;
    while (true) {
        const {samples,first}=session;
        const boundary=samples[0].time+(loop.end-first+1)*1000/scene.fps;
        if (!(boundary>samples[0].time && boundary<=pose.time)) break;
        const last=samples.at(-1);
        const t=(boundary-last.time)/(pose.time-last.time);
        const mix=(a,b)=>a+(b-a)*t;
        const next={time:boundary,fov:mix(last.fov,pose.fov)};
        for(const k of ["position","rotation"]) next[k]=last[k].map((v,i)=>mix(v,pose[k][i]));
        samples.push(next);
        complete.push({samples,first});
        session.samples=[next];
        session.first=loop.start;
    }
    return complete;
}

// Pane coordinates are CSS pixels. Copy only the camera gate from the
// drawing buffer, excluding overscan and neighboring panes.
export function viewfinderRect(view, item) {
    const w=view.stage.clientWidth, h=view.stage.clientHeight;
    if (!w || !h) return null;
    const pane=view._paneActiveBox() || {x:0,y:0,w,h};
    if (!pane.w || !pane.h) return null;
    const gate=item ? view._paneGateRect(item,pane.w,pane.h) : {x:0,y:0,w:pane.w,h:pane.h};
    const sx=view.canvas.width/w, sy=view.canvas.height/h;
    return {x:(pane.x+gate.x)*sx,y:(pane.y+gate.y)*sy,
        w:gate.w*sx,h:gate.h*sy,aspect:gate.w/gate.h};
}

// Keep the one-time scout snapshot within the bridge's 12 MiB message limit.
// Pack numeric attributes rather than serialising a decimal string per float.
export function packed(values) {
    const bytes=new Uint8Array(values.buffer);
    // Avoid an extra scene-sized binary string on newer Chromium builds.
    if(bytes.toBase64) return bytes.toBase64();
    let s="";
    for (let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(s);
}

export function previewMesh(T,o,m,start,count,id,texture) {
    const g=o.geometry, uv=g.attributes.uv;
    const pos=new Float32Array(count*3), pt=new T.Vector3();
    const normal=g.attributes.normal && !m.flatShading && !o.isSkinnedMesh && !g.morphAttributes.position;
    const normals=normal && new Int8Array(count*3);
    const matrix=normal && new T.Matrix3().getNormalMatrix(o.matrixWorld);
    const coords=texture!=null && uv && new Float32Array(count*2);
    const colours=m.vertexColors && g.attributes.color && new Uint8Array(count*3);
    const mirrored=o.matrixWorld.determinant()<0;
    for(let i=0;i<count;i++) {
        const j=start+i+(mirrored ? [0,1,-1][i%3] : 0);
        const k=g.index ? g.index.getX(j) : j;
        o.getVertexPosition(k,pt).applyMatrix4(o.matrixWorld).toArray(pos,3*i);
        if (normal) {
            pt.fromBufferAttribute(g.attributes.normal,k).applyNormalMatrix(matrix).multiplyScalar(127).round().toArray(normals,3*i);
        }
        if (coords) {coords[i*2]=uv.getX(k);coords[i*2+1]=uv.getY(k);}
        if (colours) pt.fromBufferAttribute(g.attributes.color,k).clampScalar(0,1).multiplyScalar(255).round().toArray(colours,3*i);
    }
    return {id,position:packed(pos),normal:normals ? packed(normals) : undefined,
        uv:coords ? packed(coords) : undefined,texture,colors:colours ? packed(colours) : undefined,
        color:m.color.getHex(),roughness:m.roughness,metalness:m.metalness,
        emissive:m.emissive?.getHex(),emissiveIntensity:m.emissiveIntensity,
        opacity:m.opacity,transparent:m.transparent,alphaTest:m.alphaTest};
}

// Only explicitly shared base colour thumbnails. Never send source files,
// resource URLs, metadata or scripts. Unreadable/GPU-only maps fall back to colour.
export function previewTextures(doc, size=256, unlimited=false) {
    const textures=[], cache=new Map();
    let remaining=unlimited ? Infinity : (size>256 ? 10 : 2)*1024*1024;
    function add(map) {
        if (!map?.image || map.channel) return;
        if (cache.has(map)) return cache.get(map);
        if ((!unlimited && textures.length>=32) || remaining<=0) return;
        cache.set(map,undefined);
        try {
            const img=map.image, canvas=doc.createElement("canvas");
            const scale=Math.min(1,size/Math.max(img.width,img.height));
            canvas.width=Math.max(1,Math.round(img.width*scale));
            canvas.height=Math.max(1,Math.round(img.height*scale));
            canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
            const data=canvas.toDataURL("image/webp",.82);
            if (!data.startsWith("data:image/") || data.length>remaining) return;
            remaining-=data.length;
            if(map.matrixAutoUpdate) map.updateMatrix();
            const index=textures.push({data,flipY:map.flipY,wrapS:map.wrapS,wrapT:map.wrapT,
                matrix:map.matrix.toArray(),colorSpace:map.colorSpace})-1;
            cache.set(map,index);
            return index;
        } catch { return; }
    }
    return {textures,add};
}
