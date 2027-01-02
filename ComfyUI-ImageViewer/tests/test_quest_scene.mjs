import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../vendor/three/three.core.js";
import {questScene, transferScene} from "../js/imageViewer_questScene.js";
import {sceneReceiver, buildScene, followCamera, roomCrop} from "../vcam/scene.js";

function fixture() {
    const scene=new T.Scene(), camera=new T.PerspectiveCamera();
    const group=new T.Group();
    group.name="/private/assets/secret.fbx";
    group.userData.private="DO NOT EXPORT";
    const g=new T.BoxGeometry(), material=new T.MeshStandardMaterial({roughness:.45,metalness:.3});
    const mesh=new T.Mesh(g,material);
    const copies=new T.InstancedMesh(g,material,2);
    copies.setMatrixAt(1,new T.Matrix4().makeTranslation(3,0,1));
    copies.setColorAt(1,new T.Color(0x1199ee));
    group.add(mesh,copies);
    const key=new T.DirectionalLight(0xffcc00,2);
    key.position.set(1,2,3);
    scene.add(group,key,key.target);
    const view={scene,activeCameraObject:()=>camera,sceneFrame:5,_ptContent:()=>[mesh,copies],
        applyFrame(f,sampling){
            assert.equal(sampling,true);
            this.sceneFrame=f;
            group.position.set(f,0,0);
            mesh.position.set(0,f*2,0);
            key.position.x=f;
            camera.position.y=f;
        }};
    const options={range:{start:3,end:9,fps:24},textureSize:0,moveId:()=>-1,progress(){}};
    return {scene,view,options,group,mesh,camera};
}

test("animated transfer preserves indexed geometry, hierarchy, instances, materials and light motion",async()=>{
    const {view,options,camera}=fixture();
    const packet=await questScene(view,null,options);
    assert.equal(view.sceneFrame,5);
    assert.equal(camera.position.y,0);
    assert.equal(packet.geometries.length,1);
    assert.equal(packet.header.triangles,36);
    assert.doesNotMatch(JSON.stringify(packet),/secret.fbx|DO NOT EXPORT/);
    const receive=sceneReceiver();
    let data;
    const cache=await transferScene(packet,null,msg=>{data=receive(JSON.parse(JSON.stringify(msg)));},()=>0,()=>{});
    const world=buildScene(T,data,[]);
    const [mesh,instances]=world.objects;
    assert.equal(mesh.geometry,instances.geometry);
    assert.equal(mesh.material.roughness,.45);
    assert.equal(mesh.geometry.index.count,36);
    assert.ok(instances.isInstancedMesh);
    const m=new T.Matrix4();
    instances.getMatrixAt(1,m);
    assert.equal(m.elements[12],3);
    assert.equal(world.root.getObjectByProperty("isDirectionalLight",true).intensity,2);
    for(const frame of [3,7,9,5,0,100]) {
        const f=Math.max(3,Math.min(frame,9));
        world.seek(frame);
        world.root.updateMatrixWorld(true);
        assert.deepEqual(mesh.getWorldPosition(new T.Vector3()).toArray(),[f,2*f,0]);
        assert.equal(world.root.getObjectByProperty("isDirectionalLight",true).matrixWorld.elements[12],f);
    }
    const changed=[];
    packet.meshes[0].materials[0].roughness=.8;
    await transferScene(packet,cache,msg=>{if(msg.key) changed.push(msg.key);data=receive(msg);},()=>0,()=>{});
    assert.deepEqual(changed,["meshes/0"]);
    assert.equal(data.geometries.length,1);
    assert.equal(data.meshes[0].materials[0].roughness,.8);
    world.dispose();
});

test("a car and its mounted camera share one frame despite delayed poses and loop wraps",async()=>{
    const {view,options}=fixture();
    const world=buildScene(T,await questScene(view,null,options),[]);
    const content=new T.Group();
    content.add(world.root);
    for(const [predicted,mountFrame] of [[5,3],[8,5],[3,9],[6,3]]) {
        const pose={mountFrame,rawP:[0,0,0],p:[mountFrame+2,0,0],q:[0,0,0,1],rawQ:[0,0,0,1]};
        world.seek(predicted,pose);
        followCamera(T,content,pose);
        assert.equal(world.objects[0].getWorldPosition(new T.Vector3()).x,-2);
    }
    world.dispose();
});

test("character skin and morph weights survive recording-range scrubbing under the XR origin",async()=>{
    const {scene,view,options}=fixture();
    const g=new T.PlaneGeometry();
    g.setAttribute("skinIndex",new T.Uint16BufferAttribute(new Uint16Array(16),4));
    g.setAttribute("skinWeight",new T.Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],4));
    g.morphAttributes.position=[g.attributes.position.clone()];
    const joint=new T.Bone(), skin=new T.SkinnedMesh(g,new T.MeshStandardMaterial());
    skin.add(joint);
    skin.bind(new T.Skeleton([joint]));
    scene.add(skin);
    view._ptContent=()=>[skin];
    view.applyFrame=f=>{joint.position.y=f;skin.morphTargetInfluences[0]=f/10;};
    const packet=await questScene(view,null,options);
    const world=buildScene(T,JSON.parse(JSON.stringify(packet)),[]);
    world.root.position.set(3,0,0);
    const copy=world.objects[0];
    for(const f of [9,3,7]) {
        world.seek(f);world.root.updateMatrixWorld(true);
        assert.ok(copy.isSkinnedMesh && copy.skeleton.bones[0].isBone);
        assert.ok(Math.abs(copy.morphTargetInfluences[0]-f/10)<1e-6);
        const point=copy.getVertexPosition(0,new T.Vector3());
        assert.ok(point.distanceTo(new T.Vector3(-.5,.5+f,0))<1e-5);
    }
    world.dispose();
});

test("interrupted bake restores the playhead and camera, and oversized scenes fail explicitly",async()=>{
    const {view,options,camera,mesh}=fixture();
    const apply=view.applyFrame;
    view.applyFrame=function(f,mode){apply.call(this,f,mode);if(f===4) throw Error("cancel");};
    await assert.rejects(questScene(view,null,options),/cancel/);
    assert.equal(view.sceneFrame,5);
    assert.equal(camera.position.y,0);
    mesh.count=100000;
    mesh.isInstancedMesh=true;
    await assert.rejects(questScene(view,null,options),/1M triangles/);
});

test("bypass lifts scene limits per transfer without opting into texture sharing",async()=>{
    const {view,options,mesh}=fixture();
    const instances=new T.InstancedMesh(new T.PlaneGeometry(1,1,100,100),mesh.material,51);
    view.scene.add(instances);
    view._ptContent=()=>[instances];
    await assert.rejects(questScene(view,null,options),/1M triangles/);
    const packet=await questScene(view,null,{...options,unlimited:true});
    assert.equal(packet.header.triangles,1020000);
    assert.deepEqual(packet.textures,[]);
    await assert.rejects(questScene(view,null,options),/1M triangles/);
});

test("only explicit unlimited animated transfers can include more than 32 maps",async()=>{
    const {view,options,mesh}=fixture();
    const doc={createElement:()=>({getContext:()=>({drawImage(){}}),toDataURL:()=>"data:image/webp;base64,AAAA"})};
    mesh.material=Array.from({length:33},()=>new T.MeshStandardMaterial({
        map:new T.Texture({width:1,height:1})
    }));
    options.textureSize=256;
    assert.equal((await questScene(view,doc,options)).textures.length,32);
    assert.equal((await questScene(view,doc,{...options,unlimited:true})).textures.length,33);
});

test("chunked resources reassemble after wire serialization and shrink on update",async()=>{
    const packet={header:{},nodes:[],geometries:[],meshes:[],lights:[],textures:[{data:"u".repeat(900000)}]};
    const receive=sceneReceiver();
    let result,parts=0;
    const send=msg=>{
        assert.ok(JSON.stringify(msg).length<300000);
        if(msg.key==="textures/0") parts++;
        result=receive(JSON.parse(JSON.stringify(msg)));
    };
    const cache=await transferScene(packet,null,send,()=>0,()=>{});
    assert.equal(parts,4);
    assert.deepEqual(result,packet);
    packet.textures=[];
    await transferScene(packet,cache,send,()=>0,()=>{});
    assert.deepEqual(result,packet);
});

import {roomPlacement,sceneCameraPose} from "../vcam/scene.js";

test("Outliner scope includes descendants and excludes other models and their resources",async()=>{
    const {view,group,mesh,options}=fixture();
    group.userData.imageViewerItemId="group";
    mesh.userData.imageViewerItemId="child";
    options.selection=new Set(["group"]);
    assert.equal((await questScene(view,null,options)).meshes.length,2);
    options.selection=new Set(["child"]);
    const selected=await questScene(view,null,options);
    assert.equal(selected.meshes.length,1);
    assert.equal(selected.meshes[0].instances,undefined);
    options.selection.clear();
    await assert.rejects(questScene(view,null,options),/Select visible objects/);
});

test("passthrough model fits in front, stays anchored, moves with one grip and scales with two",()=>{
    const root=new T.Group(), model=new T.Mesh(new T.BoxGeometry(4,2,2));
    model.position.set(6,0,0);
    root.add(model);
    const placement=roomPlacement(T,root);
    const head={position:new T.Vector3(0,1.7,0),orientation:new T.Quaternion()};
    const left={},right={}, positions=new Map([[left,new T.Vector3(-.2,0,0)],[right,new T.Vector3(.2,0,0)]]);
    const tick=()=>placement.update(head,[left,right],input=>positions.get(input),.01);
    tick();
    const centre=()=>model.getWorldPosition(new T.Vector3());
    assert.ok(centre().distanceTo(new T.Vector3(0,1.35,-1.3))<1e-6);
    assert.equal(root.scale.x,.2);
    head.position.x=2;
    tick();
    assert.ok(Math.abs(centre().x)<1e-6);
    placement.select(right,true);tick();
    positions.get(right).x+=.2;tick();
    assert.ok(Math.abs(centre().x-.2)<1e-6);
    placement.select(left,true);tick();
    positions.get(right).x+=.6;tick();
    assert.ok(Math.abs(root.scale.x-.4)<1e-6);
    positions.get(right).set(-.2,0,-1.2);tick();
    assert.ok(Math.abs(root.rotation.y-Math.PI/2)<1e-5);
    assert.deepEqual(model.position.toArray(),[6,0,0]);
    placement.reset();tick();
    assert.ok(Math.abs(centre().x-2)<1e-6);
});

test("HDR environments require explicit texture sharing and stay out of object-only transfers",async()=>{
    const {view,options,group}=fixture();
    group.userData.imageViewerItemId="house";
    view.libs={THREE:T};
    const hdr=new T.DataTexture(new Float32Array(4*2*4).fill(1.5),4,2,T.RGBAFormat,T.FloatType);
    hdr.mapping=T.EquirectangularReflectionMapping;
    view.scene.background=view.scene.environment=hdr;
    assert.equal((await questScene(view,null,options)).header.panorama,undefined);
    options.textureSize=256;
    const packet=await questScene(view,null,options);
    const world=buildScene(T,packet,[]);
    assert.equal(world.panorama.mapping,T.EquirectangularReflectionMapping);
    assert.equal(T.DataUtils.fromHalfFloat(world.panorama.image.data[0]),1.5);
    world.dispose();
    options.selection=new Set(["house"]);
    assert.equal((await questScene(view,null,options)).header.panorama,undefined);
});

test("placed camera reverses room rotation, translation and scale without changing the model",()=>{
    const world=new T.Group();
    world.position.set(1.7,-.5,-1.3);
    world.rotation.y=1.2;
    world.scale.setScalar(.04);
    world.updateMatrixWorld(true);
    const eye=new T.Vector3(-3,4,10), aim=new T.Quaternion().setFromEuler(new T.Euler(.1,-.8,.4));
    const grip={position:eye.clone().applyMatrix4(world.matrixWorld),
        orientation:world.quaternion.clone().multiply(aim)};
    const {p,q}=sceneCameraPose(T,world,grip);
    assert.ok(new T.Vector3().fromArray(p).distanceTo(eye)<1e-8);
    assert.ok(new T.Quaternion().fromArray(q).angleTo(aim)<1e-6);
    assert.equal(world.scale.x,.04);
    assert.equal(world.rotation.y,1.2);
});

test("AR starts at the active world camera, including tilt and roll, and retains the placement on travel",()=>{
    const world=new T.Group();
    const start={p:[3,-1,8],q:new T.Quaternion().setFromEuler(new T.Euler(.4,-.78,.2)).toArray()};
    const head={position:new T.Vector3(-.2,1.65,-.4),orientation:new T.Quaternion().setFromEuler(new T.Euler(-.1,.37,.14))};
    const placement=roomPlacement(T,world,start,2);
    const tick=()=>placement.update(head,[],()=>null,.01);
    tick();
    const pose=sceneCameraPose(T,world,head);
    assert.ok(new T.Vector3().fromArray(pose.p).distanceTo(new T.Vector3(...start.p))<1e-6);
    assert.ok(new T.Quaternion().fromArray(pose.q).angleTo(new T.Quaternion(...start.q))<1e-6);
    const forward=new T.Vector3(0,0,-.5).applyQuaternion(head.orientation);
    placement.travel(head.position,forward,0);
    tick();
    const next=sceneCameraPose(T,world,head);
    const expected=new T.Vector3(0,0,-1).applyQuaternion(new T.Quaternion(...start.q)).add(new T.Vector3(...start.p));
    assert.ok(expected.distanceTo(new T.Vector3(...next.p))<1e-6);
    head.orientation.setFromEuler(new T.Euler(.3,.1,-.4));
    placement.orient(head);
    tick();
    const calibrated=sceneCameraPose(T,world,head);
    assert.ok(expected.distanceTo(new T.Vector3(...calibrated.p))<1e-6);
    assert.ok(new T.Quaternion(...calibrated.q).angleTo(new T.Quaternion(...start.q))<1e-6);
});

test("a constrained camera moves the displayed scene without feeding back into the raw placement",()=>{
    const world=new T.Group(),content=new T.Group();
    world.add(content);
    world.rotation.y=.31;world.scale.setScalar(.6);world.position.set(1,2,3);
    const raw=new T.Object3D(),actual=new T.Object3D();
    raw.rotation.z=.25;raw.position.set(1,3,2);
    actual.rotation.y=.8;actual.position.set(-2,1,5);
    const pose={p:actual.position.toArray(),q:actual.quaternion.toArray(),
        rawP:raw.position.toArray(),rawQ:raw.quaternion.toArray()};
    const point=new T.Vector3(.2,.8,-5);
    const expected=raw.localToWorld(point.clone());
    for(let i=0;i<3;i++) {
        followCamera(T,content,pose);
        assert.ok(actual.localToWorld(point.clone()).applyQuaternion(content.quaternion).add(content.position)
            .distanceTo(expected)<1e-6);
    }
    assert.deepEqual(world.position.toArray(),[1,2,3]);
    followCamera(T,content,null);
    assert.deepEqual(content.position.toArray(),[0,0,0]);
});

test("the tabletop crop stays in room coordinates across head motion, rotation and edits",()=>{
    const crop=roomCrop(T);
    const head={position:new T.Vector3(1,2,3),orientation:new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/2)};
    crop.update(head);
    const center=crop.guide.position.clone();
    assert.ok(center.distanceTo(new T.Vector3(-.3,1.65,3))<1e-6);
    head.position.x+=2;
    head.orientation.identity();
    crop.adjust(3,1,0,true);
    crop.adjust(0,-1,0,true);
    crop.update(head);
    assert.deepEqual(crop.guide.position,center);
    assert.equal(crop.guide.scale.x,1.15);
    for(const [i,p] of crop.planes.entries()) {
        const half=crop.guide.scale.getComponent(i>>1)/2;
        assert.ok(Math.abs(p.distanceToPoint(center)-half)<1e-6);
        const point=center.clone().addScaledVector(p.normal,-half-.01);
        assert.equal(crop.planes.filter(plane=>plane.distanceToPoint(point)<0).length,1);
    }
    crop.reset();
    crop.update(head);
    assert.ok(crop.guide.position.distanceTo(new T.Vector3(3,1.65,1.7))<1e-6);
});

test("grabbing a distant edge resizes its faces, fixes the opposite edge and releases on tracking loss",()=>{
    const crop=roomCrop(T), head={position:new T.Vector3(),orientation:new T.Quaternion()};
    const input={targetRaySpace:"pointer"};
    const transform={position:new T.Vector3(.6,-.35,0),orientation:new T.Quaternion()};
    const frame={getPose:()=>({transform})};
    const tick=()=>crop.update(head,[input],frame);
    tick();
    assert.ok(crop.handles.children[0].visible);
    assert.ok(crop.press(input));
    transform.position.set(.9,-.15,.2);
    tick();
    assert.deepEqual(crop.labels().slice(0,3),["1.50 m","1.00 m","1.20 m"]);
    assert.ok(crop.guide.position.clone().addScaledVector(crop.guide.scale,-.5)
        .distanceTo(new T.Vector3(-.6,-.85,-1.8))<1e-6);
    crop.update(head,[input],{getPose:()=>null});
    assert.equal(crop.grabbing,false);
    assert.equal(crop.handles.children[0].visible,false);
    crop.reset();
    crop.adjust(7,-1,0,true);
    transform.position.set(.6,-.35,0);
    tick();
    assert.equal(crop.press(input),false);
});

test("pinched edge and controller grip turn, move and scale about the midpoint without release jumps",()=>{
    const crop=roomCrop(T), head={position:new T.Vector3(),orientation:new T.Quaternion()};
    const left={hand:new Map([["index-finger-tip","finger"],["thumb-tip","thumb"]])};
    const right={gripSpace:"grip"};
    const a=new T.Vector3(-.6,-.35,-.8),b=new T.Vector3(.6,-.35,-.8);
    const frame={getJointPose:()=>({transform:{position:a}}),getPose:()=>({transform:{position:b}})};
    const tick=()=>crop.update(head,[right,left],frame);
    tick();
    assert.ok(crop.press(left));
    assert.ok(crop.press(right));
    a.set(.2,0,.1);b.set(.2,0,-1.7);
    tick();
    assert.deepEqual(crop.labels().slice(0,4),["1.80 m","1.50 m","1.50 m","90°"]);
    assert.ok(crop.guide.position.distanceTo(new T.Vector3(-.55,0,-.8))<1e-6);
    const before=crop.labels();
    crop.release(left);
    tick();
    assert.deepEqual(crop.labels(),before);
    b.z-=.1;
    tick();
    assert.equal(crop.labels()[0],"1.90 m");
    crop.update(head,[],frame);
    assert.equal(crop.grabbing,false);
});

test("recenter moves the edited box and the model together to the new head position and heading",()=>{
    const root=new T.Group();
    root.add(new T.Mesh(new T.BoxGeometry()));
    const placement=roomPlacement(T,root), crop=roomCrop(T,placement);
    const head={position:new T.Vector3(),orientation:new T.Quaternion()};
    const tick=()=>{placement.update(head,[],()=>null,.01);crop.update(head);};
    tick();
    for(const i of [0,3,4,5,6]) crop.adjust(i,1,0,true);
    placement.travel(head.position,new T.Vector3(.05,.02,0),.1);
    tick();
    const relative=()=>root.worldToLocal(crop.guide.position.clone());
    const before=relative(), labels=crop.labels().slice(0,4);
    head.position.set(3,1,2);
    head.orientation.setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/2);
    crop.recenter(head);
    tick();
    assert.ok(crop.guide.position.distanceTo(new T.Vector3(1.7,.65,2))<1e-6);
    assert.ok(relative().distanceTo(before)<1e-6);
    assert.deepEqual(crop.labels().slice(0,4),labels);
    assert.ok(Math.abs(crop.guide.rotation.y-Math.PI/2-T.MathUtils.degToRad(5))<1e-6);
});
