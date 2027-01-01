import {timelineHud} from "./timeline.js";
import {sceneReceiver,buildScene,roomPlacement,sceneCameraPose} from "./scene.js";
import {directorFrame,directorMaterial,updateFrame,placeFrame,placeMonitor,createLensHud,handCamera,localViewfinder,scoutTexture,scoutObject} from "./monitor.js";
import * as T from "./three.module.js";
const $=id=>document.getElementById(id);
const status=text=>$("status").textContent=text;
let ws, xr, settings={}, proxy=[], snapshots=[], origin, last=0, motion=false, elevation=0;
const receiveScene=sceneReceiver();
let packet, updateWorld, resetRoomCamera, constrainedPose, clock={frame:0,rate:0};
const position=new T.Vector3(), orientation=new T.Quaternion(), bias=new T.Quaternion();
const move=[0,0], look=[0,0];
// Drop stale tracking updates under load, but always queue camera controls.
// A preview switch must precede the first pose in the new coordinate system.
const controls=new Set(["preview","record","still","recenter","rebase"]);
const send=msg=>{
    if(ws?.readyState===1 && (ws.bufferedAmount<4096 || controls.has(msg.action))) ws.send(JSON.stringify(msg));
};
const root=document.documentElement;
const standalone=matchMedia("(display-mode: standalone)");
function fullState(){
    const active=document.fullscreenElement || document.webkitFullscreenElement;
    $("full").hidden=standalone.matches || !!navigator.standalone;
    $("full").textContent=active?"↙":"⛶";
    $("full").title=active?"Exit full screen":"Full screen";
    $("full").setAttribute("aria-label",$("full").title);
}
document.addEventListener("fullscreenchange",fullState);
document.addEventListener("webkitfullscreenchange",fullState);
fullState();
$("full").onclick=async()=>{
    try {
        if(document.fullscreenElement) return await document.exitFullscreen();
        if(document.webkitFullscreenElement) return await document.webkitExitFullscreen();
        if(document.fullscreenEnabled && root.requestFullscreen) return await root.requestFullscreen();
        if(document.webkitFullscreenEnabled && root.webkitRequestFullscreen) return await root.webkitRequestFullscreen();
    } catch { /* Safari may restrict full screen to video. */ }
    $("install").showModal();
};
let centerTimer;
function centered(){
    clearTimeout(centerTimer);
    $("reset").classList.add("centered");
    $("reset").textContent="Centered";
    centerTimer=setTimeout(()=>{
        $("reset").classList.remove("centered");
        $("reset").textContent="Recenter";
    },1200);
}
function connect(token) {
    $("login").hidden=true;
    ws=new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+"/control");
    ws.onopen=()=>ws.send(token);
    ws.onclose=e=>{
        if(settings.type) {
            status("Disconnected. Pair again in Image Viewer.");
            xr?.end();
            return;
        }
        $("login").hidden=false;
        $("prompt").textContent=e.reason==="wrong"?"Incorrect code. Try again.":e.reason==="locked"?
            "Too many attempts. Disconnect and pair again in Image Viewer.":
            "Connection unavailable. Check the pairing address and start a new session.";
        $("code").value="";
        $("code").focus();
    };
    ws.onmessage=e=>{
        if(e.data instanceof Blob) {
            const img=$("image"), prev=img.src;
            img.onload=img.onerror=()=>{ if (xr) send({action:"decoded"}); };
            img.src=URL.createObjectURL(e.data);
            if(prev.startsWith("blob:")) URL.revokeObjectURL(prev);
            return;
        }
        const msg=JSON.parse(e.data);
        if(msg.type==="settings") {
            if(!settings.type) vrSupported.then(supported=>{
                if(!supported) return status("Paired · use sticks or Motion");
                status("Loading Quest scene…");
                ws.send(JSON.stringify({action:"scene"}));
            });
            settings=msg;
            $("rec").classList.toggle("live",!!msg.recording);
            $("rec").textContent=msg.recording?"■ Stop":"● Rec";
            for(const k of ["mm","focus","aperture"]) {
                if(!$(k).matches(":active")) $(k).value=msg[k];
                label(k);
            }
        }
        if(msg.type==="centered") centered();
        if(msg.type==="resetRoomCamera") resetRoomCamera?.();
        if(msg.type==="roomPose") constrainedPose=msg;
        if(msg.type==="origin") origin=msg;
        if(msg.type==="timeline") clock={...msg,time:performance.now()};
        if(msg.type==="sceneError") status(msg.message);
        if(msg.type==="beginScene" || msg.type==="scenePart" || msg.type==="endScene") {
            try {
                if(msg.type==="beginScene") {
                    $("vr").disabled=$("ar").disabled=$("arCamera").disabled=true;
                    status("Receiving animated scene…");
                }
                const next=receiveScene(msg);
                if(next) {
                    updateWorld?.(next);
                    packet=next;
                    $("feed").disabled=!next.meshes.length;
                    if($("feed").disabled) $("feed").value="desktop";
                    $("vr").disabled=false;
                    $("ar").disabled=$("arCamera").disabled=!next.meshes.length;
                    const n=next.meshes.length;
                    status(n ? "Scene ready · "+n+(n===1?" mesh":" meshes")+" · "+(next.header.end-next.header.start+1)+" frames" :
                        "Monitor only · no supported meshes");
                    send({action:"sceneReady"});
                }
            } catch {
                status("Scene transfer failed. Choose Update scene in Spaces.");
                send({action:"sceneFailed"});
            }
        }
        if(msg.type==="scene") {
            proxy=msg.meshes;
            snapshots=msg.textures || [];
            $("feed").disabled=!proxy.length || !settings.filmHeight;
            if ($("feed").disabled) $("feed").value="desktop";
            $("vr").disabled=false;
            $("ar").disabled=$("arCamera").disabled=!proxy.length;
            status(proxy.length ? "Scene ready · select Enter VR" :
                msg.shared ? "Monitor only · no supported meshes" : "Monitor only · mesh sharing off");
        }
    };
}
const token=location.hash.slice(1).split(".")[0];
history.replaceState(null,"","/");
$("login").onsubmit=e=>{
    e.preventDefault();
    const code=$("code").value.trim().split("#").at(-1).split(".")[0];
    if(!/^([0-9]{6}|[A-Za-z0-9_-]{24})$/.test(code)){
        $("prompt").textContent="Enter all six digits or paste the pairing link.";
        return;
    }
    connect(code);
};
if(token) connect(token);
else $("login").hidden=false;
function label(k) {
    $(k+"Label").textContent=({mm:$(k).value+" mm",focus:"Focus "+$(k).value,aperture:+$(k).value?"ƒ/"+$(k).value:"ƒ off"})[k];
}
for(const k of ["mm","focus","aperture"]) $(k).oninput=()=>{label(k);send({[k]:+$(k).value});};
$("reset").onclick=()=>{
    idle();
    bias.identity();
    position.set(0,0,0);
    send({action:"recenter"});
};
for(const [id,action] of [["rec","record"],["still","still"]]) $(id).onclick=()=>send({action});
// Safari can ignore viewport zoom limits. Suppress native page gestures while
// leaving independent pointer streams available for simultaneous stick control.
for(const type of ["gesturestart","gesturechange","gestureend"])
    document.addEventListener(type,e=>e.preventDefault(),{passive:false});
document.addEventListener("touchmove",e=>{
    if(e.touches.length>1) e.preventDefault();
},{passive:false});
$("lens").onclick=()=>{
    $("sliders").hidden=!$("sliders").hidden;
    $("lens").setAttribute("aria-expanded",String(!$("sliders").hidden));
};
$("fit").onclick=()=>{
    const fit=$("image").classList.toggle("fit");
    $("fit").setAttribute("aria-pressed",String(fit));
    $("fit").textContent=fit?"Fill":"Fit";
};
const portrait=matchMedia("(orientation: portrait)");
const resetControls=[];
function joystick(el,values) {
    const cap=el.querySelector("span");
    let pointer=null;
    function drag(e) {
        if(e.pointerId!==pointer) return;
        const r=el.getBoundingClientRect();
        const x=e.clientX-r.left-r.width/2, y=e.clientY-r.top-r.height/2;
        const travel=(r.width-cap.offsetWidth)/2;
        const radius=Math.max(travel,Math.hypot(x,y));
        values[0]=x/radius;
        values[1]=y/radius;
        cap.style.transform="translate("+values[0]*travel+"px,"+values[1]*travel+"px)";
    }
    function release(e) {
        if(e && e.pointerId!==pointer) return;
        pointer=null;
        values.fill(0);
        cap.style.transform="";
        el.classList.remove("active");
    }
    el.onpointerdown=e=>{
        if(pointer!==null) return;
        pointer=e.pointerId;
        el.setPointerCapture(pointer);
        el.classList.add("active");
        drag(e);
    };
    el.onpointermove=drag;
    el.onpointerup=el.onpointercancel=el.onlostpointercapture=release;
    resetControls.push(release);
}
function idle(){
    resetControls.forEach(reset=>reset());
    elevation=0;
}
window.addEventListener("blur",idle);
document.addEventListener("visibilitychange",idle);
function rotate(){
    idle();
    if(motion) motion="pending";
}
window.addEventListener("orientationchange",rotate);
screen.orientation?.addEventListener("change",rotate);
portrait.addEventListener("change",rotate);
joystick($("move"),move);joystick($("look"),look);
for(const [id,dir] of [["up",1],["down",-1]]) {
    $(id).onpointerdown=e=>{$(id).setPointerCapture(e.pointerId);elevation=dir;};
    $(id).onlostpointercapture=()=>elevation=0;
}
function sensor(e) {
    if(portrait.matches || !motion || e.alpha==null || e.beta==null || e.gamma==null) return;
    const r=Math.PI/180;
    orientation.setFromEuler(new T.Euler(e.beta*r,e.alpha*r,-e.gamma*r,"YXZ"))
        .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-Math.PI/2))
        .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),-(screen.orientation?.angle??window.orientation??0)*r));
    if(motion==="pending") {motion=true;send({action:"rebase"});status("Orientation tracking");}
}
window.addEventListener("deviceorientation",sensor);
$("motion").onclick=async()=>{
    try {
        if(motion) {motion=false;$("motion").textContent="Motion";status("Touch control");return;}
        if(!window.isSecureContext || !window.DeviceOrientationEvent) throw Error("Motion needs trusted HTTPS.");
        if(DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission()!=="granted")
            throw Error("Motion permission denied.");
        motion="pending";$("motion").textContent="Hold";status("Waiting for motion…");
    } catch(e) {status(e.message);}
};
function tick(t) {
    requestAnimationFrame(tick);
    if(xr || portrait.matches || t-last<16 || !settings.type) return;
    const dt=Math.min(.05,(t-last)/1000);last=t;
    bias.multiply(new T.Quaternion().setFromEuler(new T.Euler(-look[1]*dt,-look[0]*dt,0,"YXZ")));
    const q=orientation.clone().multiply(bias);
    position.add(new T.Vector3(move[0],0,move[1]).applyQuaternion(q).multiplyScalar(dt*2));
    position.y+=elevation*dt;
    send({p:position.toArray(),q:q.toArray(),source:motion===true?"Phone motion":"Touch"});
}
requestAnimationFrame(tick);
async function detectVR() {
    const supported=async mode=>{
        try {return !!(await navigator.xr?.isSessionSupported(mode));}
        catch {return false;}
    };
    const [vr,ar]=await Promise.all([supported("immersive-vr"),supported("immersive-ar")]);
    $("vrControls").hidden=!vr && !ar;
    $("ar").hidden=$("arCamera").hidden=$("arHelp").hidden=!ar;
    $("vr").hidden=!vr;
    return vr || ar;
}
$("vr").disabled=true;
const vrSupported=detectVR();
for(const id of ["vr","ar","arCamera"]) $(id).onclick=async()=>{
    if(!settings.type || xr) return;
    if(id!=="vr" && settings.recording) return status("Stop recording before entering Passthrough.");
    try {await enterVR(id!=="vr",id==="arCamera");} catch(e) {status(e.message);xr?.end();}
};

async function enterVR(ar,startCamera) {
    xr=await navigator.xr.requestSession(ar?"immersive-ar":"immersive-vr",{optionalFeatures:["local-floor","hand-tracking"]});
    const renderer=new T.WebGLRenderer({antialias:true,alpha:ar});
    if(ar) renderer.setClearColor(0,0);
    renderer.xr.enabled=true;
    renderer.xr.setReferenceSpaceType("local");
    const space=await xr.requestReferenceSpace("local");
    const scene=new T.Scene(), camera=new T.PerspectiveCamera(), world=new T.Group();
    world.visible=false;
    const key=new T.DirectionalLight(0xfff4e8,1.8);
    key.position.set(3,5,4);
    world.add(key,key.target);
    const fill=new T.HemisphereLight(0xffffff,0x989eb0,1.7);
    scene.add(world,fill);
    const placement=ar ? roomPlacement(T,world) : null;
    let placing=ar;
    const shotBackground=new T.Color(0x191d22);
    scene.background=ar ? null : shotBackground;
    const textures=snapshots.map(snapshot=>scoutTexture(T,snapshot));
    let objects=proxy.map(obj=>scoutObject(T,obj,textures)), playback, held;
    updateWorld=next=>{
        const nextWorld=buildScene(T,next,next.textures.map(snapshot=>scoutTexture(T,snapshot)));
        held=null;
        playback?.dispose();
        playback=nextWorld;
        objects=playback.objects;
        world.add(playback.root);
        if(ar && next.header.refit) {
            placement.reset();
            if(!placing) switchMode();
        }
        key.visible=fill.visible=!next.lights.length;
        const sky=next.header.panorama;
        scene.environment=sky?.lighting ? playback.panorama : null;
        scene.environmentIntensity=sky?.environmentIntensity??1;
        shotBackground.setHex(next.header.background??0x191d22);
        if(!ar) scene.background=playback.panorama || shotBackground;
        scene.backgroundIntensity=sky?.backgroundIntensity??1;
    };
    if(packet) updateWorld(packet);
    else for (const mesh of objects) world.add(mesh);
    const source=$("source").value, rig=handCamera(T);
    const local=$("feed").value==="local" && objects.length ? localViewfinder(T,ar) : null;
    const texture=new T.Texture($("image"));
    texture.colorSpace=T.SRGBColorSpace;texture.minFilter=T.LinearFilter;texture.generateMipmaps=false;
    const picture=local?.texture || texture;
    const material=ar ? directorMaterial(T,picture,local?.depth) : new T.MeshBasicMaterial({map:picture,toneMapped:false});
    const monitor=new T.Mesh(new T.PlaneGeometry(1,1),material);
    if(ar) {
        renderer.toneMapping=T.LinearToneMapping;
        monitor.renderOrder=9900;
    }
    const director=ar ? directorFrame(T,monitor) : null;
    const display=director?.frame || monitor;
    scene.add(display);
    const lensHud=createLensHud(T,display,send,ar);
    const transport=timelineHud(T,send,ar ? switchMode : null);
    scene.add(transport.mesh);
    const ray=new T.Raycaster(), beam=new T.Line(new T.BufferGeometry().setFromPoints([
        new T.Vector3(),new T.Vector3(0,0,-1)]),new T.LineBasicMaterial({color:0x73f8cc}));
    scene.add(beam);
    let lastFrame=0, lastSent=0, seenImage;
    // Keep tracking feedback visible even when there is no picture yet.
    const tip=document.createElement("canvas");
    tip.width=768;tip.height=96;
    const ctx=tip.getContext("2d");
    const hint=new T.Mesh(new T.PlaneGeometry(.68,.085),
        new T.MeshBasicMaterial({map:new T.CanvasTexture(tip),transparent:true,
            depthTest:false,depthWrite:false,toneMapped:false}));
    hint.renderOrder=9903;
    scene.add(hint);
    let lastHint;
    function showHint(head,message) {
        hint.visible=!!message;
        if(!message) return;
        if(message!==lastHint) {
            lastHint=message;
            ctx.fillStyle="#101a25";ctx.fillRect(0,0,768,96);
            ctx.font="500 34px system-ui";ctx.fillStyle="#ffffff";ctx.textAlign="center";
            ctx.fillText(message,384,59,736);
            hint.material.map.needsUpdate=true;
        }
        hint.quaternion.copy(head.orientation);
        hint.position.set(0,ar?-.065:-.12,ar?-1.15:-.9).applyQuaternion(hint.quaternion).add(head.position);
    }
    const offset=new T.Vector3();
    const actions=new AbortController();
    const on=(type,handler)=>xr.addEventListener(type,handler,{signal:actions.signal});
    const moving=new Set();
    let inspecting, filtered;
    constrainedPose=null;
    function preview() {
        const feed=local?"local":"desktop";
        send({action:"preview",mode:placing?"ar":ar?"ar-"+feed:feed});
    }
    function resetCamera() {
        rig.reset();
        offset.set(0,0,0);
        inspecting=filtered=constrainedPose=null;
    }
    if(ar) resetRoomCamera=resetCamera;
    function switchMode() {
        if(settings.recording || moving.size) return;
        placing=!placing;
        resetCamera();
        monitor.visible=display.visible=hint.visible=false;
        seenImage=null;
        preview();
    }
    on("selectstart",({inputSource:input})=>{
        if(!moving.size && transport.press(input)) return;
        if(placing) {
            moving.add(input);
            placement.select(input,true);
        } else if(input.handedness==="left") {rig.reset();send({action:"recenter"});}
        else if(!ar || monitor.visible || settings.recording) send({action:"record"});
    });
    on("selectend",({inputSource:input})=>{
        transport.release(input);
        if(moving.delete(input)) placement.select(input,false);
    });
    if(ar) {
        monitor.visible=display.visible=hint.visible=beam.visible=false;
        on("squeezestart",({inputSource})=>{
            if(placing) {moving.clear();placement.reset();}
            else if(inputSource.handedness==="left" && monitor.visible) send({action:"still"});
            else if(inputSource.handedness==="right") inspecting=inputSource;
        });
        on("squeezeend",({inputSource})=>{
            if(inspecting===inputSource) inspecting=null;
        });
    } else {
        on("squeezestart",e=>{
            if(e.inputSource.handedness==="left") {send({action:"still"});return;}
            if (!settings.edit || settings.recording || e.inputSource.handedness!=="right") return;
            const hit=ray.intersectObjects(objects,false)[0];
            if(hit && hit.object.userData.id>=0) held={id:hit.object.userData.id,d:hit.distance,start:world.worldToLocal(hit.point.clone()),delta:new T.Vector3()};
        });
        on("squeezeend",e=>{if(e.inputSource.handedness!=="right") return;if(held) send({action:"move",id:held.id,delta:held.delta.toArray()});held=null;});
    }
    xr.addEventListener("end",()=>{
        actions.abort();
        renderer.setAnimationLoop(null);
        updateWorld=resetRoomCamera=null;playback?.dispose();
        scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});lensHud.dispose();texture.dispose();renderer.dispose();
        textures.forEach(map=>map.dispose());
        transport.dispose();
        hint.material.map.dispose();
        local?.dispose();
        xr=null;send({action:"preview",mode:"browser"});send({action:"rebase"});
    },{once:true});
    // Apply this after the initial scene refit, which starts in placement mode.
    if(startCamera) placing=false;
    await renderer.xr.setSession(xr);
    preview();
    origin=null;if(!ar) send({action:"rebase"});
    renderer.setAnimationLoop((t,frame)=>{
        if (!frame || !xr) return;
        const head=frame.getViewerPose(space);
        if (!head) return;
        const inputs=Array.from(xr.inputSources);
        for(const input of moving) if(!inputs.includes(input)) {
            moving.delete(input);
            placement.select(input,false);
        }
        if(inspecting && !inputs.includes(inspecting)) inspecting=null;
        const expanded=!!inspecting;
        transport.update(head.transform,inputs,frame,space,clock,expanded || settings.recording || !!moving.size || !!held,ar && !placing);
        // The entire motion lives here. Advance between clock messages and
        // settle on the desktop frame during scrubs, holds and dropped links.
        const dtClock=Math.max(0,Math.min(150,performance.now()-clock.time));
        playback?.seek(clock.frame+(clock.rate ? dtClock*clock.rate/1000 : 0));
        const dt=Math.min(.05,(t-lastFrame)/1000);lastFrame=t;
        if(ar) {
            // Keep the fitted root fixed while both sticks drive the camera.
            placement.update(head.transform,placing?inputs:[],input=>{
                const wrist=input.hand?.get("wrist");
                const pose=wrist ? frame.getJointPose(wrist,space) : frame.getPose(input.gripSpace||input.targetRaySpace,space);
                return pose?.transform.position;
            },dt);
            scene.environmentRotation.copy(world.rotation);
            scene.backgroundRotation.copy(world.rotation);
            if(placing) {
                renderer.toneMappingExposure=1;
                renderer.render(scene,camera);
                return;
            }
        }
        const poseOf=hand=>{
            // Touch and hand tracking can briefly expose two sources per side.
            for(const input of inputs) {
                if(input.handedness!==hand) continue;
                const grip=input.gripSpace && frame.getPose(input.gripSpace,space);
                if(grip) return grip;
                const wrist=input.hand?.get("wrist");
                const joint=wrist && frame.getJointPose(wrist,space);
                if(joint) return joint;
            }
        };
        const left=poseOf("left")?.transform, rightGrip=poseOf("right")?.transform;
        const paired=source==="hands";
        const tracked=paired ? rig.sample(left,rightGrip) :
            source==="head" ? head.transform : source==="left" ? left : rightGrip;
        const axesFor=hand=>inputs.find(i=>i.handedness===hand && i.gamepad?.axes?.length>=4)?.gamepad.axes;
        const sticks=axesFor("left");
        if(sticks?.length>=4) offset.add(new T.Vector3(sticks[2],0,sticks[3])
            .applyQuaternion(new T.Quaternion().copy(head.transform.orientation)).multiplyScalar(dt*2));
        if(!ar) showHint(head.transform,paired && !tracked && "Hold both hands apart in front of you");
        const cameraPose=tracked && {
            position:new T.Vector3().copy(tracked.position).add(offset),
            orientation:new T.Quaternion().copy(tracked.orientation)
        };
        // Filter on the Quest so the shot and the recorded pose agree without
        // a network round trip. Mounts and axis locks need the desktop rig.
        const filteredHere=ar && local && !settings.constrained && settings.smoothing>0;
        if(!filteredHere || !cameraPose) filtered=null;
        else {
            if(filtered) {
                const a=1-Math.exp(-dt*1000/settings.smoothing);
                cameraPose.position.lerp(filtered.position,1-a);
                cameraPose.orientation.slerp(filtered.orientation,1-a);
            }
            filtered=cameraPose;
        }
        if(cameraPose && t-lastSent>=8) {
            lastSent=t;
            const pose=ar ? sceneCameraPose(T,world,cameraPose) :
                {p:cameraPose.position.toArray(),q:cameraPose.orientation.toArray()};
            send({...pose,filtered:!!filteredHere,source:(ar?"Passthrough ":"Quest ")+source});
        }
        if(!ar && origin) {
            world.visible=true;
            const ref=origin;
            world.quaternion.fromArray(ref.orientation).multiply(new T.Quaternion().fromArray(ref.q).invert());
            world.scale.setScalar(1/settings.scale);
            world.position.fromArray(ref.raw).sub(offset).sub(new T.Vector3().fromArray(ref.p).applyQuaternion(world.quaternion).multiplyScalar(world.scale.x));
            scene.environmentRotation.copy(world.rotation);
            scene.backgroundRotation.copy(world.rotation);
            world.updateMatrixWorld(true);
        }
        const right=inputs.find(i=>i.handedness==="right");
        const pointer=!ar && right?.targetRaySpace && frame.getPose(right.targetRaySpace,space);
        beam.visible=!!pointer && settings.edit;
        if(beam.visible) {
            beam.position.copy(pointer.transform.position);beam.quaternion.copy(pointer.transform.orientation);
            ray.set(beam.position,new T.Vector3(0,0,-1).applyQuaternion(beam.quaternion));
            beam.scale.z=held?.d || ray.intersectObjects(objects,false)[0]?.distance || 1;
            if(held) {
                const delta=world.worldToLocal(ray.ray.at(held.d,new T.Vector3())).sub(held.start);
                for(const obj of objects) if(obj.userData.id===held.id) {
                    const change=delta.clone().sub(held.delta);
                    if(playback) {
                        // Convert a displacement in scene units into the mesh's parent space.
                        const inv=obj.parent.matrixWorld.clone().invert().multiply(world.matrixWorld);
                        change.applyMatrix3(new T.Matrix3().setFromMatrix4(inv));
                    }
                    obj.position.add(change);
                }
                held.delta=delta;
            }
        }
        const img=$("image");
        if(!local && img.complete && img.naturalWidth && img.src!==seenImage) {
            seenImage=img.src;
            texture.needsUpdate=true;
            monitor.userData.aspect=img.naturalWidth/img.naturalHeight;
        }
        const aspect=(!local && monitor.userData.aspect) || settings.aspect || 16/9;
        monitor.visible=!!tracked && (local ? world.visible : !!seenImage);
        if(ar) {
            display.visible=true;
            placeFrame(display,head.transform,aspect,expanded);
            director.updateRim(settings.recording);
            let reason="";
            if(!tracked) {
                if((paired || source==="left") && !left) reason="Left grip missing · bring it into view";
                else if(!rightGrip) reason="Right grip missing · bring it into view";
                else reason="Hold both grips level and apart";
            } else if(!monitor.visible) reason=local ? "Waiting for the placed scene" : "Waiting for desktop video";
            showHint(head.transform,reason);
        } else if(monitor.visible) {
            monitor.visible=placeMonitor(T,monitor,head.transform,left,rightGrip,aspect,paired ? tracked : null);
        }
        lensHud.update(axesFor("right"),t,settings);
        if(ar) {
            if(monitor.visible) updateFrame(material,settings,aspect);
            renderer.toneMappingExposure=monitor.visible ? .62 : 1;
        } else monitor.material.color.setHex(settings.recording?0xffbbbb:0xffffff);
        if (monitor.visible && local) {
            const visible=transport.mesh.visible;
            transport.mesh.visible=false;
            // AR has a transparent room view, but the monitor should still
            // show the shot background and clip planes at the placed scale.
            const background=scene.background;
            if(ar) scene.background=playback?.panorama || shotBackground;
            try {
                let lensPose=ar ? cameraPose : tracked;
                if(ar && settings.constrained && constrainedPose) {
                    const {p,q}=constrainedPose;
                    lensPose={
                        position:new T.Vector3().fromArray(p).multiplyScalar(world.scale.x)
                            .applyQuaternion(world.quaternion).add(world.position),
                        orientation:world.quaternion.clone().multiply(new T.Quaternion().fromArray(q))
                    };
                }
                local.draw(renderer,scene,display,beam,lensPose,
                    ar ? {...settings,expanded,scale:1/world.scale.x} : settings);
            } finally {
                scene.background=background;
                transport.mesh.visible=visible;
            }
        }
        renderer.render(scene,camera);
    });
}
