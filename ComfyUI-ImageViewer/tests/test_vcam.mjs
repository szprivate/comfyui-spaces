import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../vendor/three/three.core.js";
import {shotFormat,shotRatios,makeTake,tracker,validPose,splitPasses} from "../js/imageViewer_vcamData.js";
import {makeScene,parseScene,serializeScene} from "../js/imageViewer_scene3d.js";

const pose=(x,angle=0)=>({p:[x,0,0],q:new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),angle*Math.PI/180).toArray()});
const start={position:[1,2,3],rotation:[0,0,0]};
test("device origin is relative, scaled, axis locked and can be reset without a jump",()=>{
    const track=tracker(T,start);
    const sample=(x,locks=[])=>track.sample(pose(x),2,0,locks,16);
    assert.deepEqual(sample(5).position,start.position);
    assert.deepEqual(sample(7).position,[5,2,3]);
    track.reset();
    assert.deepEqual(sample(-2).position,[5,2,3]);
    assert.deepEqual(sample(-1,[true]).position,[5,2,3]);
    assert.equal(validPose({p:[0,0,NaN],q:[0,0,0,1]}),false);
    assert.equal(validPose({p:[0,0,0],q:[0,0,0,0]}),false);
    assert.ok(track.sample(pose(0),1,100,[],16).position[0]<7);
});
test("camera-space walking and continuous yaw across a half turn",()=>{
    const track=tracker(T,{...start,rotation:[0,90,0]});
    for(const angle of [0,5,45,91,100,177,185]) {
        const sample=track.sample(pose(0,angle),1,0,[],16);
        assert.ok(Math.abs(sample.rotation[1]-90-angle)<.001);
    }
    const p=track.sample(pose(1,185),1,0,[],16);
    assert.ok(Math.abs(p.position[2]-2)<1e-6);
});
test("takes resample to scene FPS and survive reopening as independent camera tracks",()=>{
    const scene=makeScene({fps:24,items:[]});
    const frames=[{...start,time:50,fov:35},{...start,position:[5,4,3],time:550,fov:55}];
    const take=makeTake(scene,{},frames,17,{focusDistance:6,fStop:2.8,previewEV:-1.5});
    scene.items.push(take);
    const saved=parseScene(serializeScene(scene)).items.find(i=>i.id===take.id);
    assert.equal(saved.tracks.position.length,13);
    assert.deepEqual(saved.tracks.position[6].v,[3,3,3]);
    assert.equal(saved.tracks.fov[6].v,45);
    assert.equal(saved.tracks.rotation[0].f,17);
    assert.equal(saved.focusDistance,6);
    assert.equal(saved.fStop,2.8);
    assert.equal(saved.previewEV,-1.5);
    assert.deepEqual(makeTake(scene,{},frames,0,{},true).tracks,{});
});

import {buildRig,levelPose,presets} from "../js/imageViewer_cameraRig.js";
import {makeGroupItem,evaluateIn} from "../js/imageViewer_scene3d.js";

test("rig layers survive serialization and follow with a frame delay",()=>{
    const target=makeGroupItem("Car");
    target.tracks.position=[{f:0,v:[0,0,0],ease:"linear"},{f:10,v:[10,0,0],ease:"linear"}];
    const scene=makeScene({fps:10,length:11,items:[target]});
    for(const type of presets.slice(1)){
        const rig=buildRig(T,scene,{type,target,offset:[0,1,4],travel:[0,0,-1],
            head:[0,0,0],lag:.2,length:4,swing:25,elevation:10,aim:true,fov:45});
        const restored=parseScene(serializeScene({...scene,items:[target,...rig]}));
        for(const node of rig) assert.equal(restored.items.find(i=>i.id===node.id).parent,node.parent);
        if(type==="Follower car") assert.ok(Math.abs(evaluateIn(scene,rig[0],6).position[0]-4)<1e-6);
    }
});

test("horizon lock cancels platform roll in local camera space",()=>{
    const pose={rotation:[0,0,15]};
    levelPose(T,pose,new T.Matrix4().makeRotationZ(Math.PI/6));
    assert.ok(Math.abs(pose.rotation[2]+30)<1e-6);
});

test("explicit recenter restores the starting mount pose and uses the next sensor origin",()=>{
    const track=tracker(T,{position:[1,2,3],rotation:[0,30,0]});
    const sample=(x,a)=>track.sample(pose(x,a),1,60,[],100);
    sample(0,0);
    const moved=sample(2,50);
    assert.ok(moved.position[0]>2 && moved.rotation[1]>45);
    track.recenter();
    const back=sample(4,110);
    assert.deepEqual(back.position,[1,2,3]);
    assert.ok(Math.abs(back.rotation[1]-30)<1e-8);
    assert.ok(sample(4,120).rotation[1]>30);
});

test("orientation calibration keeps the current camera location",()=>{
    const track=tracker(T,start);
    const sample=(x,yaw)=>track.sample(pose(x,yaw),1,0,[],16);
    sample(0,0);
    const moved=sample(4,45);
    track.recenter({orientationOnly:true});
    const centred=sample(5,60);
    assert.deepEqual(centred.position,moved.position);
    assert.ok(centred.rotation.every(a=>Math.abs(a)<1e-6));
    assert.ok(Math.abs(sample(5,75).rotation[1]-15)<1e-6);
});

test("take names advance per original camera, including reopened takes and gaps",()=>{
    const scene=makeScene({items:[]});
    const save=name=>makeTake(scene,{name},[{...start,time:0,fov:35}],0,{});
    const one=save("Car 2");
    assert.equal(one.name,"Car 2_take001");
    scene.items.push(one);
    assert.equal(save(one.name).name,"Car 2_take002");
    scene.items.push(save("Car 2"),{name:"Car 2_take009"});
    assert.equal(save("Car 2").name,"Car 2_take010");
    assert.equal(save("Car").name,"Car_take001");
});

test("loop takes keep the playhead start, wrap at the exact boundary and clip the final partial pass",()=>{
    const scene=makeScene({fps:10,length:40,items:[]});
    const sample=time=>({time,position:[time,0,0],rotation:[0,time/10,0],fov:30+time/10});
    const s={scene,loop:{start:3,end:6},first:5,samples:[sample(0)]};
    const store=({samples,first})=>scene.items.push(makeTake(scene,{},samples,first,{},false,s.loop.end));
    for (const t of [50,265,580,600,955,1150]) {
        const pose=sample(t);
        splitPasses(s,pose).forEach(store);
        s.samples.push(pose);
    }
    store(s);
    assert.deepEqual(scene.items.map(i=>i.name),["Camera_take001","Camera_take002","Camera_take003","Camera_take004"]);
    assert.deepEqual(scene.items.map(i=>i.tracks.position.map(k=>k.f)),[[5,6],[3,4,5,6],[3,4,5,6],[3,4,5]]);
    assert.deepEqual(scene.items.map(i=>i.tracks.position[0].v[0]),[0,200,600,1000]);
    assert.equal(scene.items[1].tracks.fov[0].v,50);
    assert.equal(scene.items[3].tracks.rotation[0].v[1],100);
    assert.equal(scene.length,40);
});

test("non-loop recording stays continuous and a late sensor packet can cross multiple wraps",()=>{
    const pose=time=>({...start,time,fov:35});
    const s={scene:{fps:25},first:0,samples:[pose(0)]};
    assert.deepEqual(splitPasses(s,pose(450)),[]);
    s.loop={start:0,end:4};
    assert.equal(splitPasses(s,pose(450)).length,2);
    assert.equal(s.samples[0].time,400);
});

import {aimBoundary,projectBoundary,roomFilm,roomProjection,placeMonitor,placeFrame,adjustControl,handCamera,localViewfinder,scoutObject} from "../vcam/monitor.js";
import {viewfinderRect,previewMesh,previewTextures} from "../js/imageViewer_vcamData.js";

test("Quest monitor centers between grips, rolls and keeps a fixed screen width",()=>{
    const monitor=new T.Object3D();
    const head={position:new T.Vector3(),orientation:new T.Quaternion()};
    const grip=(x,y)=>({position:new T.Vector3(x,y,-.6)});
    const a=grip(-.2,-.1), b=grip(.2,.1);
    assert.ok(placeMonitor(T,monitor,head,a,b,2.4));
    assert.deepEqual(monitor.position.toArray(),[0,0,-.6]);
    assert.ok(Math.abs(monitor.scale.x/monitor.scale.y-2.4)<1e-6);
    assert.equal(monitor.scale.x,.32);
    assert.ok(placeMonitor(T,monitor,head,grip(-.3,0),grip(.3,0),2.4));
    assert.equal(monitor.scale.x,.32);
    assert.ok(placeMonitor(T,monitor,head,b,a,9/16));
    assert.ok(monitor.rotation.z>0 && monitor.rotation.z<Math.PI/2);
    assert.equal(monitor.scale.x/monitor.scale.y,9/16);
    assert.ok(placeMonitor(T,monitor,head,null,b,1));
    assert.equal(monitor.position.x,b.position.x);
    assert.equal(placeMonitor(T,monitor,head,null,null,1),false);
});

test("viewfinder isolates the active camera gate in a high DPI split view",()=>{
    const view={stage:{clientWidth:800,clientHeight:600},canvas:{width:1600,height:1200},
        _paneActiveBox:()=>({x:400,y:300,w:400,h:300}),
        _paneGateRect:()=>({x:40,y:60,w:320,h:180})};
    assert.deepEqual(viewfinderRect(view,{}),{x:880,y:720,w:640,h:360,aspect:16/9});
    assert.deepEqual(viewfinderRect(view,null),{x:800,y:600,w:800,h:600,aspect:4/3});
});

test("pointed camera adjustments accelerate, clamp and keep format fixed during recording",()=>{
    const state={mm:35,focus:5,aperture:0,ratioIndex:0,ratios:["Camera","16:9"],
        moveSpeed:1,turnSpeed:.25,speeds:[.25,1,2]};
    assert.deepEqual(adjustControl(0,1,state),{mm:36});
    assert.deepEqual(adjustControl(0,1,state,1500),{mm:40});
    assert.deepEqual(adjustControl(1,-1,state),{focus:4.9});
    assert.equal(adjustControl(2,-1,state),undefined);
    assert.deepEqual(adjustControl(2,1,state),{aperture:.1});
    assert.deepEqual(adjustControl(4,1,state),{action:"format",ratioIndex:1});
    state.recording=true;
    assert.equal(adjustControl(4,1,state),undefined);
    assert.deepEqual(adjustControl(6,-1,state),{action:"tracking",moveSpeed:.25});
    assert.deepEqual(adjustControl(7,1,state),{action:"tracking",turnSpeed:1});
    assert.equal(adjustControl(7,-1,state),undefined);
    assert.equal(adjustControl(6,1,state,1500),undefined);
});

test("two-handed camera is independent of head pose, hand separation and wrist rest angles",()=>{
    const rig=handCamera(T), monitor=new T.Object3D();
    function pair(x,rotation=new T.Quaternion(),offset=new T.Vector3(0,0,-.5)) {
        return [-1,1].map(side=>({
            position:new T.Vector3(x*side,0,0).applyQuaternion(rotation).add(offset),
            orientation:rotation.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(.2,side,.4)))
        }));
    }
    const a=rig.sample(...pair(.15)), b=rig.sample(...pair(.32));
    assert.ok(a.position.equals(b.position));
    assert.ok(a.orientation.angleTo(b.orientation)<1e-6);
    assert.ok(a.orientation.angleTo(new T.Quaternion())<1e-6);
    assert.equal(rig.sample(pair(.2)[0],null),null);
    assert.equal(rig.sample(...pair(.01)),null);
    const q=new T.Quaternion().setFromEuler(new T.Euler(.4,-.7,.25));
    const offset=new T.Vector3(.1,.3,-.6);
    const c=rig.sample(...pair(.2,q,offset));
    assert.ok(c.orientation.angleTo(q)<1e-6);
    assert.ok(c.position.distanceTo(offset)<1e-6);
    for(const x of [-.3,.3]) {
        assert.ok(placeMonitor(T,monitor,{position:new T.Vector3(x,0,0)},null,null,16/9,c));
        assert.ok(monitor.position.distanceTo(offset)<1e-6);
        assert.ok(monitor.quaternion.angleTo(q)<1e-6);
        assert.equal(monitor.scale.x,.32);
    }
    rig.reset();
    const tilt=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),.5);
    assert.ok(rig.sample(...pair(.2,tilt)).orientation.angleTo(new T.Quaternion())<1e-6);
});

test("local monitor renders the current pose, respects the film gate and restores XR on errors",()=>{
    const feed=localViewfinder(T), monitor={visible:true}, beam={visible:true};
    const xrTarget={}, tracked={position:new T.Vector3(1,2,3),orientation:new T.Quaternion()};
    const settings={mm:40,filmHeight:20,aspect:2,clip:[.1,100],scale:2,shift:[.25,-.1]};
    const renderer={
        target:xrTarget,xr:{enabled:true},
        getRenderTarget(){return this.target;},
        setRenderTarget(t){this.target=t;},
        render(scene,lens){
            assert.equal(beam.visible || monitor.visible || this.xr.enabled,false);
            assert.equal(this.target.texture,feed.texture);
            assert.equal(this.target.width/this.target.height,2);
            assert.ok(lens.position.equals(tracked.position));
            assert.equal(lens.near,.05);
            assert.equal(lens.far,50);
            assert.ok(Math.abs(lens.projectionMatrix.elements[5]-4)<1e-6);
            assert.equal(lens.projectionMatrix.elements[8],.5);
            assert.equal(lens.projectionMatrix.elements[9],-.2);
        }
    };
    const draw=()=>feed.draw(renderer,{},monitor,beam,tracked,settings);
    draw();
    renderer.render=()=>{throw Error("broken");};
    assert.throws(draw,/broken/);
    assert.equal(renderer.target,xrTarget);
    assert.ok(renderer.xr.enabled && monitor.visible && beam.visible);
    feed.dispose();
});

test("scout snapshot preserves transformed smooth normals, materials, UVs and vertex colours",()=>{
    const g=new T.SphereGeometry(1,12,8), m=new T.MeshStandardMaterial({roughness:.31,metalness:.2,
        emissive:0x155577,vertexColors:true,transparent:true,opacity:.6});
    g.setAttribute("color",new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count*3).fill(.7),3));
    const mesh=new T.Mesh(g,m);
    mesh.scale.set(-1,2,1);
    mesh.position.x=2;
    mesh.updateMatrixWorld();
    const packet=previewMesh(T,mesh,m,0,g.index.count,4,0);
    const map=new T.Texture();
    const copy=scoutObject(T,JSON.parse(JSON.stringify(packet)),[map]);
    assert.equal(copy.userData.id,4);
    assert.equal(copy.material.roughness,.31);
    assert.equal(copy.material.opacity,.6);
    assert.equal(copy.material.map,map);
    assert.equal(copy.material.emissive.getHex(),0x155577);
    const attrs=copy.geometry.attributes;
    assert.ok(Math.abs(attrs.color.getX(0)-.7)<.005);
    for(let i=0;i<3;i++) {
        const index=g.index.getX([0,2,1][i]);
        assert.equal(attrs.uv.getX(i),g.attributes.uv.getX(index));
        const p=new T.Vector3().fromBufferAttribute(g.attributes.position,index).applyMatrix4(mesh.matrixWorld);
        const n=new T.Vector3().fromBufferAttribute(g.attributes.normal,index).applyNormalMatrix(new T.Matrix3().getNormalMatrix(mesh.matrixWorld));
        assert.ok(p.distanceTo(new T.Vector3().fromBufferAttribute(attrs.position,i))<1e-6);
        assert.ok(n.distanceTo(new T.Vector3().fromBufferAttribute(attrs.normal,i))<.01);
    }
    const blocked=previewTextures({createElement(){throw Error("unreadable");}});
    assert.equal(blocked.add(new T.Texture({width:8,height:8})),undefined);
    assert.equal(blocked.textures.length,0);
});

test("passthrough camera starts at its placed pose, follows a parent and retains smoothing and locks",()=>{
    const track=tracker(T,start);
    const mount=new T.Matrix4().makeRotationY(Math.PI/2).setPosition(5,2,3);
    const sample=(x,locks=[])=>track.sample({...pose(x,120),p:[x,2,3]},100,60,locks,16,true,mount);
    const first=sample(9);
    assert.ok(new T.Vector3().fromArray(first.position).distanceTo(new T.Vector3(0,0,4))<1e-6);
    assert.ok(Math.abs(first.rotation[1]-30)<1e-6);
    const second=sample(11);
    assert.ok(second.position[2]>4 && second.position[2]<6);
    track.reset();
    assert.equal(sample(12,[false,false,true]).position[2],second.position[2]);
    mount.setPosition(6,2,3);
    track.reset();
    assert.ok(Math.abs(sample(9).position[2]-3)<1e-6);
    track.reset();
    assert.ok(Math.abs(track.sample(pose(100),1,0,[],16).position[2]-3)<1e-6);
});

test("lens controls follow the headset and retain the camera aspect during inspection",()=>{
    const frame=new T.Object3D();
    const head={position:new T.Vector3(.2,1.7,-.3),
        orientation:new T.Quaternion().setFromEuler(new T.Euler(.2,.8,.1))};
    const offset=()=>frame.position.clone().sub(head.position).applyQuaternion(head.orientation.clone().invert());
    for(const aspect of [9/16,2.39]) {
        placeFrame(frame,head,aspect,false);
        assert.ok(offset().distanceTo(new T.Vector3(0,-.065,-1.15))<1e-6);
        assert.ok(frame.quaternion.equals(head.orientation));
        assert.ok(Math.abs(frame.scale.x/frame.scale.y-aspect)<1e-6);
        assert.ok(Math.abs(frame.scale.y-Math.min(.56,.88/aspect))<1e-6);
        const outline=new T.Object3D();
        const {centre}=projectBoundary(T,outline,head,head,frame);
        assert.ok(centre.distanceTo(new T.Vector3(0,-.065,-1.15))<1e-6);
        const width=frame.scale.x;
        placeFrame(frame,head,aspect,true);
        assert.ok(offset().distanceTo(new T.Vector3(0,0,-1.15))<1e-6);
        assert.ok(frame.scale.x>width);
        assert.ok(Math.abs(frame.scale.x/frame.scale.y-aspect)<1e-6);
    }
});

test("Touch controllers steer a transparent gate matching the captured frustum across zoom, roll and lens shift",()=>{
    const head={position:new T.Vector3(.2,1.65,-.4),orientation:new T.Quaternion().setFromEuler(new T.Euler(.1,.35,0))};
    const grip=(x,y)=>({position:new T.Vector3(x,y,-.6).applyQuaternion(head.orientation).add(head.position)});
    const frame=new T.Object3D(),gate=new T.Object3D();
    const neutral={},frames=new Map();
    const resting=aimBoundary(T,head,[grip(-.15,-.55),grip(.15,-.55)],neutral);
    assert.ok(resting.orientation.angleTo(head.orientation)<1e-6);
    assert.equal(aimBoundary(T,head,[null,grip(.15,-.55)],neutral),null);
    for(const mm of [12,28,85,200]) for(const expanded of [false,true]) {
        const settings={aspect:2,mm,filmHeight:18,shift:[.05,-.08],clip:[.1,100]};
        placeFrame(gate,head,settings.aspect,expanded);
        const shot=aimBoundary(T,head,[grip(-.05,-.65),grip(.25,-.51)],neutral);
        assert.ok(shot.position.equals(head.position));
        const forward=new T.Vector3(0,0,-1).applyQuaternion(shot.orientation).applyQuaternion(head.orientation.clone().invert());
        assert.ok(forward.x>0 && forward.y<0);
        const right=new T.Vector3(1,0,0).applyQuaternion(shot.orientation).applyQuaternion(head.orientation.clone().invert());
        assert.ok(right.y>0);
        const boundary=projectBoundary(T,frame,head,shot,gate);
        if(frames.has(expanded)) assert.deepEqual(frame.matrix.elements,frames.get(expanded));
        frames.set(expanded,frame.matrix.toArray());
        const native=new T.PerspectiveCamera(82,1,.1,100);
        native.projectionMatrix.elements[8]=.06;
        const room=new T.PerspectiveCamera();
        roomProjection(room,{projectionMatrix:native.projectionMatrix.elements},settings,.5,new T.Matrix4(),roomFilm(T,gate,settings,boundary));
        assert.equal(room.near,.05);
        assert.equal(room.far,50);
        for(const x of [-.5,.5]) for(const y of [-.5,.5]) {
            // Trace the saved camera's corner ray into the scene, then compare
            // its position in the room to the independently drawn boundary.
            const local=v=>v.applyQuaternion(head.orientation.clone().invert());
            const ray=new T.Vector3((x+.05)*36/mm,(y-.08)*18/mm,-1).applyQuaternion(shot.orientation);
            const scenePoint=local(ray).applyMatrix4(room.projectionMatrix);
            const edge=local(new T.Vector3(x,y,0).applyMatrix4(frame.matrix).sub(head.position))
                .applyMatrix4(native.projectionMatrix);
            assert.ok(Math.hypot(scenePoint.x-edge.x,scenePoint.y-edge.y)<1e-6);
        }
    }
});

test("canted asymmetric eyes share the frame plane and retain horizontal stereo across focal lengths",()=>{
    const head={position:new T.Vector3(),orientation:new T.Quaternion()};
    const gate=new T.Object3D(),frame=new T.Object3D();
    const shot={orientation:new T.Quaternion().setFromEuler(new T.Euler(.12,-.18,.4))};
    placeFrame(gate,head,2,false);
    const boundary=projectBoundary(T,frame,head,shot,gate);
    for(const mm of [12,35,85,200]) {
        const settings={mm,filmHeight:18,shift:[.03,-.05],clip:[.1,100]};
        const film=roomFilm(T,gate,settings,boundary);
        for(const depth of [.8,1.15,3]) {
            const points=[];
            for(const sign of [-1,1]) {
                const eye=new T.Matrix4().makeRotationY(sign*.09).setPosition(sign*.032,0,0);
                const native=new T.PerspectiveCamera(88,1,.1,100);
                native.projectionMatrix.elements[8]=sign*.11;
                native.projectionMatrix.elements[9]=sign*.02;
                const view={projectionMatrix:native.projectionMatrix.elements};
                const lens=new T.PerspectiveCamera();
                roomProjection(lens,view,settings,1,eye,film);
                const pixel=new T.Vector3(.13*36/mm,.15*18/mm,-1).multiplyScalar(depth)
                    .applyQuaternion(shot.orientation).applyMatrix4(eye.clone().invert()).applyMatrix4(lens.projectionMatrix);
                // Unproject through the actual headset optics to a common screen.
                const origin=new T.Vector3().setFromMatrixPosition(eye);
                const ray=pixel.applyMatrix4(native.projectionMatrix.clone().invert()).applyMatrix4(eye).sub(origin);
                points.push(origin.addScaledVector(ray,-1.15/ray.z));
            }
            const centre=new T.Vector3(.1,.2,0).applyMatrix4(frame.matrix);
            assert.ok(points[0].clone().lerp(points[1],.5).distanceTo(centre)<1e-6);
            assert.ok(Math.abs(points[0].y-points[1].y)<1e-6);
            const disparity=points[0].x-points[1].x;
            const native=.064*(1.15/depth-1);
            assert.ok(Math.abs(disparity)<=Math.abs(native)+1e-6);
            if(depth!==1.15) assert.ok(disparity*native>0);
        }
    }
});

test("virtual camera ratios preserve the long edge and leave the source aperture intact",()=>{
    const source={resolution:[3840,2160],filmback:[31,20],filmFit:"fill"};
    const portrait=shotFormat(source,shotRatios.indexOf("9:16")+1,2);
    assert.deepEqual(portrait.resolution,[2160,3840]);
    assert.deepEqual(portrait.filmback,[24.89,18.66]);
    assert.equal(portrait.filmFit,"fill");
    assert.deepEqual(shotFormat(portrait,shotRatios.indexOf("2.39:1")+1,0).resolution,[3840,1606]);
    assert.equal(shotFormat(source,0,0),source);
    assert.deepEqual(source,{resolution:[3840,2160],filmback:[31,20],filmFit:"fill"});
});
