// Consume only the paired desktop's numeric scene format. No project parser,
// script execution, filesystem access or arbitrary network loads.
export function sceneReceiver() {
    let previous=new Map(), incoming, counts;
    return msg=>{
        if(msg.type==="beginScene") {
            incoming=new Map();
            counts=msg.counts;
        } else if(msg.type==="scenePart") {
            if(msg.first) incoming.set(msg.key,[]);
            incoming.get(msg.key).push(msg.data);
        } else if(msg.type==="endScene") {
            const packet={}, next=new Map();
            for(const key of ["header","geometries","nodes","meshes","lights","textures"]) {
                const rows=[];
                for(let i=0;i<counts[key];i++) {
                    const id=key+"/"+i;
                    const parts=incoming.get(id);
                    const value=parts ? JSON.parse(parts.join("")) : previous.get(id);
                    incoming.delete(id); // Release chunks as each resource is decoded.
                    if(!value) throw Error("Incomplete transfer. Send the scene again.");
                    rows.push(value);
                    next.set(id,value);
                }
                packet[key]=key==="header"?rows[0]:rows;
            }
            previous=next;
            incoming=null;
            return packet;
        }
    };
}

function unpack(data,Type=Float32Array) {
    if(Uint8Array.fromBase64) return new Type(Uint8Array.fromBase64(data).buffer);
    const s=atob(data), bytes=new Uint8Array(s.length);
    for(let i=0;i<s.length;i++) bytes[i]=s.charCodeAt(i);
    return new Type(bytes.buffer);
}

function geometry(T,record) {
    const g=new T.BufferGeometry();
    const attr=a=>new T.BufferAttribute(unpack(a.data),a.size);
    for(const [key,a] of Object.entries(record.attributes)) g.setAttribute(key,attr(a));
    if(record.index) g.setIndex(new T.BufferAttribute(unpack(record.index,Uint32Array),1));
    for(const [key,list] of Object.entries(record.morph)) g.morphAttributes[key]=list.map(attr);
    g.morphTargetsRelative=record.relative;
    if(!g.attributes.normal) g.computeVertexNormals();
    for(const group of record.groups) g.addGroup(group.start,group.count,group.materialIndex);
    g.setDrawRange(record.start,record.count??Infinity);
    return g;
}

function material(T,m,textures) {
    const out=m.unlit?new T.MeshBasicMaterial():new T.MeshStandardMaterial();
    for(const k of ["color","emissive"]) if(out[k] && m[k]!=null) out[k].setHex(m[k]);
    for(const k of ["visible","emissiveIntensity","metalness","roughness","vertexColors","flatShading",
        "transparent","alphaTest","side","opacity"]) if(k in out && k in m) out[k]=m[k];
    for(const k of ["map","normalMap","roughnessMap","metalnessMap","emissiveMap","alphaMap"]) {
        if(k in out && m[k]!=null) out[k]=textures[m[k]];
    }
    return out;
}

export function buildScene(T,packet,textures) {
    const root=new T.Group(), objects=[], moving=[], skeletons=[];
    const resources=packet.geometries.map(g=>geometry(T,g));
    const nodes=[];
    for(const item of packet.nodes) {
        const node=item.bone?new T.Bone():new T.Group();
        node.matrixAutoUpdate=false;
        node.matrix.fromArray(item.initial);
        (nodes[item.parent]||root).add(node);
        nodes.push(node);
        if(item.motion) moving.push({node,data:unpack(item.motion),stride:item.initial.length});
    }
    for(const m of packet.meshes) {
        const g=resources[m.geometry], materials=m.materials.map(item=>material(T,item,textures));
        const mat=m.multi?materials:materials[0];
        let mesh;
        if(m.instances) {
            const matrices=unpack(m.instances);
            mesh=new T.InstancedMesh(g,mat,matrices.length/16);
            mesh.instanceMatrix.array.set(matrices);
            if(m.colors) mesh.instanceColor=new T.InstancedBufferAttribute(unpack(m.colors),3);
        } else if(m.skin) {
            mesh=new T.SkinnedMesh(g,mat);
            const skeleton=new T.Skeleton(m.skin.bones.map(i=>nodes[i]),
                m.skin.inverses.map(a=>new T.Matrix4().fromArray(a)));
            mesh.bind(skeleton,new T.Matrix4().fromArray(m.skin.bind));
            skeletons.push(skeleton);
            mesh.frustumCulled=false;
        } else mesh=new T.Mesh(g,mat);
        if(mesh.morphTargetInfluences) {
            const initial=packet.nodes[m.node].initial;
            for(let i=0;i<mesh.morphTargetInfluences.length;i++) mesh.morphTargetInfluences[i]=initial[16+i]||0;
            nodes[m.node].userData.weights=mesh.morphTargetInfluences;
        }
        mesh.userData.id=m.id;
        nodes[m.node].add(mesh);
        objects.push(mesh);
    }
    const kinds={PointLight:T.PointLight,SpotLight:T.SpotLight,DirectionalLight:T.DirectionalLight,
        HemisphereLight:T.HemisphereLight,AmbientLight:T.AmbientLight};
    for(const l of packet.lights) {
        const light=new kinds[l.type]();
        light.color.setHex(l.color);
        if(light.groundColor) light.groundColor.setHex(l.ground);
        for(const k of ["intensity","distance","decay","angle","penumbra"]) if(k in l) light[k]=l[k];
        if(l.target>=0) light.target=nodes[l.target];
        nodes[l.node].add(light);
    }
    const sky=packet.header.panorama;
    let panorama;
    if(sky) {
        if(sky.half) {
            panorama=new T.DataTexture(unpack(sky.half,Uint16Array),sky.width,sky.height,T.RGBAFormat,T.HalfFloatType);
            panorama.flipY=sky.flipY;
            panorama.minFilter=panorama.magFilter=T.LinearFilter;
            panorama.needsUpdate=true;
        } else panorama=textures[sky.index];
        panorama.mapping=T.EquirectangularReflectionMapping;
    }
    let last;
    function seek(frame,pose) {
        // A predicted playhead can be several frames ahead of an arriving
        // rig transform. Use the same sample for the car and the camera.
        if(Number.isFinite(pose?.mountFrame)) frame=pose.mountFrame;
        const {start,end}=packet.header;
        const f=Math.max(start,Math.min(end,Math.round(frame)))-start;
        if(last===f) return;
        last=f;
        for(const {node,data,stride} of moving) {
            const p=f*stride;
            node.matrix.fromArray(data,p);
            node.matrixWorldNeedsUpdate=true;
            const weights=node.userData.weights;
            if(weights) for(let j=0;j<weights.length;j++) weights[j]=data[p+16+j];
        }
    }
    function dispose() {
        root.removeFromParent();
        if(sky?.half) panorama.dispose();
        for(const g of resources) g.dispose();
        for(const o of objects) {
            if(o.isInstancedMesh) o.dispose();
            for(const m of [o.material].flat()) m.dispose();
        }
        for(const skeleton of skeletons) skeleton.dispose();
        for(const map of textures) map.dispose();
    }
    return {root,objects,seek,dispose,panorama};
}

// Only send the camera in production scene units. The room placement (a
// translation, rotation and uniform scale) stays on the headset.
export function sceneCameraPose(T,world,pose) {
    const inverse=world.quaternion.clone().invert();
    return {
        p:new T.Vector3().subVectors(pose.position,world.position)
            .applyQuaternion(inverse).divideScalar(world.scale.x).toArray(),
        q:inverse.multiply(pose.orientation).normalize().toArray()
    };
}

// Show the desktop-constrained camera on the headset without feeding
// its motion back into the next raw pose. Transform scene content by
// raw camera × inverse(displayed camera) below the placement root.
export function followCamera(T,content,pose) {
    if(!pose?.rawQ) {
        content.position.set(0,0,0);
        content.quaternion.identity();
        return;
    }
    content.quaternion.fromArray(pose.rawQ).multiply(new T.Quaternion().fromArray(pose.q).invert());
    content.position.fromArray(pose.p).applyQuaternion(content.quaternion).negate()
        .add(new T.Vector3().fromArray(pose.rawP));
}

// The model and the crop start together, then move independently in WebXR
// local coordinates. Neither the camera rig nor an animated parent owns the box.
function tabletopPose(T,head) {
    const forward=new T.Vector3(0,0,-1).applyQuaternion(head.orientation);
    forward.y=0;
    if(forward.lengthSq()<.001) forward.z=-1;
    forward.normalize();
    const center=forward.clone().multiplyScalar(1.3).add(head.position);
    center.y-=.35;
    return {center,yaw:Math.atan2(-forward.x,-forward.z)};
}

export function roomCrop(T) {
    const box=new T.BoxGeometry();
    const guide=new T.LineSegments(new T.EdgesGeometry(box),new T.LineBasicMaterial({
        color:0x83f0d7,transparent:true,opacity:.55,depthTest:false,depthWrite:false
    }));
    box.dispose();
    guide.visible=false;
    const planes=Array.from({length:6},()=>new T.Plane());
    const fields=[
        {label:"Width",initial:1.2,min:.1,max:10},
        {label:"Height",initial:1,min:.1,max:10},
        {label:"Depth",initial:1,min:.1,max:10},
        {label:"Rotation",initial:0,min:-180,max:180,step:5},
        {label:"Left / right",initial:0,min:-10,max:10},
        {label:"Down / up",initial:0,min:-10,max:10},
        {label:"Near / far",initial:0,min:-10,max:10},
        {label:"Show edges",initial:1,min:0,max:1,step:1,options:true}
    ];
    let anchor, values;
    function reset() {
        values=fields.map(field=>field.initial);
        anchor=null;
    }
    reset();
    function update(head) {
        anchor??=tabletopPose(T,head);
        const [width,height,depth,angle,x,y,distance,edges]=values;
        guide.visible=!!edges;
        guide.scale.set(width,height,depth);
        guide.rotation.y=anchor.yaw;
        guide.position.set(x,y,-distance).applyQuaternion(guide.quaternion).add(anchor.center);
        guide.rotation.y+=T.MathUtils.degToRad(angle);
        // Inward normals keep the positive half of each plane. Clipping is
        // performed on geometry before depth testing, including animated meshes.
        planes.forEach((plane,i)=>{
            const axis=i>>1;
            plane.normal.set(0,0,0).setComponent(axis,i%2?1:-1).applyQuaternion(guide.quaternion);
            plane.constant=guide.scale.getComponent(axis)/2-plane.normal.dot(guide.position);
        });
    }
    function adjust(index,dir,elapsed=0,apply=false) {
        const {min,max,step=.05}=fields[index];
        const value=T.MathUtils.clamp(+(values[index]+dir*step*(elapsed>=1200?4:1)).toFixed(2),min,max);
        if(value===values[index]) return false;
        if(apply) values[index]=value;
        return true;
    }
    function labels() {
        return values.map((value,i)=>i===7 ? (value?"On":"Off") : i===3 ? value+"°" : value.toFixed(2)+" m");
    }
    return {guide,planes,fields,update,adjust,labels,reset};
}

// In passthrough the scene root is a virtual model in metres. Only this root
// moves. No transforms, gestures or room data are sent to the desktop.
export function roomPlacement(T,world,startCamera,unitsPerMetre=1) {
    const held=new Set(), up=new T.Vector3(0,1,0);
    const anchor=new T.Vector3(), pivot=new T.Vector3();
    const initial=new T.Quaternion();
    let ready=false, previous, scale=1, yaw=0, tabletop=false;
    function reset() { ready=false;previous=null;held.clear();tabletop=true; }
    function select(input,down) {
        if(down) held.add(input);
        else held.delete(input);
        previous=null;
    }
    function place(head) {
        if(startCamera && !tabletop) {
            // Invert the desktop camera at the first head pose, so sampling
            // the eye through sceneCameraPose returns that exact world pose.
            pivot.fromArray(startCamera.p);
            anchor.copy(head.position);
            initial.copy(head.orientation).multiply(new T.Quaternion().fromArray(startCamera.q).invert());
            yaw=0;
            scale=1/unitsPerMetre;
            ready=true;
            return;
        }
        initial.identity();
        world.position.set(0,0,0);
        world.quaternion.identity();
        world.scale.setScalar(1);
        world.updateMatrixWorld(true);
        const box=new T.Box3().setFromObject(world);
        if(box.isEmpty()) return;
        const size=box.getSize(new T.Vector3());
        scale=.8/Math.max(.001,size.x,size.y,size.z);
        box.getCenter(pivot);
        const pose=tabletopPose(T,head);
        yaw=pose.yaw;
        anchor.copy(pose.center);
        ready=true;
    }
    function update(head,inputs,positionOf,dt) {
        if(!ready) place(head);
        if(!ready) return;
        const grips=[];
        for(const input of inputs) {
            if(held.has(input)) {
                const position=positionOf(input);
                if(position) grips.push(new T.Vector3().copy(position));
            }
            const axes=input.gamepad?.axes;
            if(input.handedness==="left" && Math.abs(axes?.[2])>.25) yaw+=axes[2]*dt*1.6;
            if(held.size && input.handedness==="right" && Math.abs(axes?.[3])>.25) scale*=Math.exp(-axes[3]*dt);
        }
        if(grips.length && previous?.length===grips.length) {
            const centre=points=>points.length===2 ? points[0].clone().lerp(points[1],.5) : points[0];
            const before=centre(previous), after=centre(grips);
            anchor.sub(before);
            if(grips.length===2) {
                const line=points=>points[1].clone().sub(points[0]);
                const a=line(previous), b=line(grips);
                if(Math.min(a.length(),b.length())>.08) {
                    const ratio=b.length()/a.length();
                    const angle=Math.atan2(a.z,a.x)-Math.atan2(b.z,b.x);
                    scale*=ratio;yaw+=angle;
                    anchor.multiplyScalar(ratio).applyAxisAngle(up,angle);
                }
            }
            anchor.add(after);
        }
        previous=grips;
        scale=T.MathUtils.clamp(scale,1e-6,1e5);
        world.scale.setScalar(scale);
        world.quaternion.setFromAxisAngle(up,yaw).multiply(initial);
        world.position.copy(pivot).multiplyScalar(-scale).applyQuaternion(world.quaternion).add(anchor);
        world.visible=true;
    }
    // Move the scene inversely around the eye. Persist this in the placement
    // anchor so a subsequent grab still pivots at the controller.
    function travel(eye,delta,angle) {
        if(!ready) return;
        yaw+=angle;
        anchor.sub(eye).applyAxisAngle(up,angle).add(eye).sub(delta);
        world.quaternion.setFromAxisAngle(up,yaw).multiply(initial);
        world.position.copy(pivot).multiplyScalar(-scale).applyQuaternion(world.quaternion).add(anchor);
    }
    function startAt(camera,units) {
        startCamera=camera;
        unitsPerMetre=units;
        reset();
        tabletop=false;
    }
    function orient(head) {
        if(!ready || !startCamera) return;
        // Rotate the room around the current eye, preserving its scene position.
        pivot.fromArray(sceneCameraPose(T,world,head).p);
        anchor.copy(head.position);
        initial.copy(head.orientation).multiply(new T.Quaternion().fromArray(startCamera.q).invert());
        yaw=0;
    }
    return {reset,select,update,travel,startAt,orient};
}
