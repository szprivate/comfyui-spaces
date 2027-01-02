import {cameraButtons,timelineHud,cameraCaption} from "./timeline.js";
import {followCamera,sceneReceiver,buildScene,roomCrop,roomPlacement,sceneCameraPose} from "./scene.js";
import {directorFrame,roomLens,aimBoundary,projectBoundary,placeFrame,placeMonitor,createLensHud,handCamera,localViewfinder,scoutTexture,scoutObject} from "./monitor.js";
import * as T from "./three.module.js";
const $=id=>document.getElementById(id);
const status=text=>$("questStatus").textContent=$("status").textContent=text;
let headset=false, feed, loading=false;
let ws, xr, settings={}, proxy=[], snapshots=[], origin, last=0, motion=false, elevation=0;
let receiveScene=sceneReceiver();
let packet, updateWorld, resetRoomCamera, constrainedPose, clock={frame:0,rate:0};
const position=new T.Vector3(), orientation=new T.Quaternion(), bias=new T.Quaternion();
const move=[0,0], look=[0,0];
// Drop stale tracking updates under load, but always queue camera controls.
// A preview switch must precede the first pose in the new coordinate system.
const controls=new Set(["camera","orient","tracking","format","scene","sceneReady","sceneFailed","preview","record","still","recenter","rebase"]);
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
const trackingKeys=["mountIndex","moveSpeed","turnSpeed"];
for(const key of trackingKeys) $(key).onchange=()=>send({action:"tracking",[key]:+$(key).value});
function trackingOptions(msg) {
    if(!msg.mounts || !msg.speeds) return;
    $("trackingOptions").hidden=false;
    for(const key of trackingKeys) {
        const select=$(key), mounts=key==="mountIndex";
        const values=mounts ? msg.mounts : msg.speeds;
        const signature=JSON.stringify(values);
        if(select.dataset.choices!==signature) {
            select.replaceChildren(...values.map((v,i)=>new Option(mounts?v:v+"×",mounts?i:v)));
            select.dataset.choices=signature;
        }
        select.value=String(msg[key]);
    }
}
function connect(token) {
    $("login").hidden=true;
    ws=new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+"/control");
    ws.onopen=()=>ws.send(token);
    ws.onclose=e=>{
        if(settings.type) {
            settings={};
            // Keep the address usable for the next session without retaining
            // the previous desktop's scene or pairing credentials.
            packet=feed=origin=constrainedPose=undefined;
            idle();bias.identity();position.set(0,0,0);
            snapshots=[];proxy=[];loading=false;
            clock={frame:0,rate:0};
            receiveScene=sceneReceiver();
            const image=$("image");
            if(image.src.startsWith("blob:")) URL.revokeObjectURL(image.src);
            image.removeAttribute("src");
            $("trackingOptions").hidden=true;
            ready("Choose a camera view to continue.");
            xr?.end();
            $("prompt").textContent="Pair again in Spaces, then enter the new six-digit code.";
            $("login").hidden=false;
            $("code").value="";
            return;
        }
        $("login").hidden=false;
        $("prompt").textContent=e.reason==="wrong"?"Incorrect code. Try again.":e.reason==="locked"?
            "Too many attempts. Disconnect and pair again in Spaces.":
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
                send({action:"preview",mode:"standby"});
                if(!$("vr").hidden || !$("ar").hidden) ready("Choose a camera view to continue.");
            });
            settings=msg;
            trackingOptions(msg);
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
        if(msg.type==="sceneError") ready(msg.message);
        if(msg.type==="beginScene" || msg.type==="scenePart" || msg.type==="endScene") {
            try {
                if(msg.type==="beginScene") {
                    loading=true;
                    refreshChoices();
                    status("Receiving animated scene…");
                }
                const next=receiveScene(msg);
                if(next) {
                    updateWorld?.(next);
                    packet=next;
                    const n=next.meshes.length;
                    ready(n ? "Scene ready · "+n+(n===1?" mesh":" meshes")+" · "+(next.header.end-next.header.start+1)+" frames" :
                        "No visible meshes. Choose Stream desktop or update the scene.");
                    send({action:"sceneReady"});
                }
            } catch {
                ready("Scene transfer failed. Choose Update scene in Spaces.");
                send({action:"sceneFailed"});
            }
        }
        if(msg.type==="scene") {
            proxy=msg.meshes;
            snapshots=msg.textures || [];
            ready(proxy.length ? "Scene ready" : msg.shared ? "No supported meshes. Choose Stream desktop." :
                "Scene sharing is off in Spaces. Choose Stream desktop.");
        }
    };
}
function hasScene() {return !!(packet?.meshes.length ?? proxy.length);}
function refreshChoices() {
    for(const id of ["local","desktop"]) {
        $(id).disabled=loading || !settings.type;
        $(id).setAttribute("aria-pressed",String(feed===id));
    }
    $("sceneViews").hidden=feed!=="local";
    $("vr").disabled=$("ar").disabled=loading || !settings.type || !(feed==="desktop" || feed==="local" && hasScene());
}
function ready(message) {
    loading=false;
    refreshChoices();
    status(message);
}
$("desktop").onclick=()=>{
    feed="desktop";
    ready("Desktop stream ready");
};
$("local").onclick=()=>{
    feed="local";
    if(hasScene()) return ready("Scene ready");
    loading=true;
    refreshChoices();
    status("Loading scene from Spaces…");
    send({action:"scene"});
};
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
    if(headset || xr || portrait.matches || t-last<16 || !settings.type) return;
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
    headset=vr || /OculusBrowser|Quest/i.test(navigator.userAgent);
    if(headset && !vr && !ar) status("WebXR needs Quest Browser with trusted HTTPS or Quest USB.");
    $("vrControls").hidden=!headset;
    document.querySelector("main").hidden=$("rotate").hidden=headset;
    $("arChoice").hidden=$("ar").hidden=!ar;
    $("vrChoice").hidden=$("vr").hidden=!vr;
    return headset;
}
const vrSupported=detectVR();
for(const id of ["vr","ar"]) $(id).onclick=async()=>{
    if(!settings.type || xr) return;
    if(settings.recording) return status("Stop recording before entering XR.");
    try {await enterVR(id==="ar");} catch(e) {status(e.message);xr?.end();}
};

async function enterVR(passthrough) {
    const stream=feed==="desktop";
    const framed=passthrough || (!stream && $("vrView").value==="frame");
    const bounded=passthrough && !stream && $("arView").value==="bounded";
    xr=await navigator.xr.requestSession(passthrough?"immersive-ar":"immersive-vr",{optionalFeatures:["local-floor","hand-tracking"]});
    const renderer=new T.WebGLRenderer({antialias:true,alpha:passthrough});
    if(passthrough) renderer.setClearColor(0,0);
    renderer.xr.enabled=true;
    renderer.xr.setReferenceSpaceType("local");
    const scene=new T.Scene(), camera=new T.PerspectiveCamera(), world=new T.Group();
    world.visible=false;
    const content=framed && !stream ? new T.Group() : world;
    if(content!==world) world.add(content);
    const key=new T.DirectionalLight(0xfff4e8,1.8);
    key.position.set(3,5,4);
    content.add(key,key.target);
    const fill=new T.HemisphereLight(0xffffff,0x989eb0,1.7);
    scene.add(world,fill);
    const placement=framed && !stream ? roomPlacement(T,world,settings.startCamera,settings.scale) : null;
    const crop=bounded ? roomCrop(T,placement) : null;
    const shotBackground=new T.Color(0x191d22);
    scene.background=passthrough ? null : shotBackground;
    const textures=stream ? [] : snapshots.map(snapshot=>scoutTexture(T,snapshot));
    let objects=stream ? [] : proxy.map(obj=>scoutObject(T,obj,textures)), playback, held;
    if(!stream) updateWorld=next=>{
        const nextWorld=buildScene(T,next,next.textures.map(snapshot=>scoutTexture(T,snapshot)));
        held=null;
        playback?.dispose();
        playback=nextWorld;
        objects=playback.objects;
        content.add(playback.root);
        if(placement && next.header.refit && !placement.cameraView) {
            placement.reset();
            crop?.reset();
        }
        key.visible=fill.visible=!next.lights.length;
        const sky=next.header.panorama;
        scene.environment=sky?.lighting ? playback.panorama : null;
        scene.environmentIntensity=sky?.environmentIntensity??1;
        shotBackground.setHex(next.header.background??0x191d22);
        if(!passthrough) scene.background=playback.panorama || shotBackground;
        scene.backgroundIntensity=sky?.backgroundIntensity??1;
    };
    if(packet) updateWorld?.(packet);
    else for (const mesh of objects) content.add(mesh);
    const source=$("source").value, rig=handCamera(T), neutral={};
    const local=!framed && !stream ? localViewfinder(T) : null;
    const texture=new T.Texture($("image"));
    texture.colorSpace=T.SRGBColorSpace;texture.minFilter=T.LinearFilter;texture.generateMipmaps=false;
    const hud=framed ? new T.Scene() : scene;
    if(crop) hud.add(crop.guide,crop.handles);
    const optics=placement ? roomLens(T,hud,crop) : null;
    const director=framed ? directorFrame(T) : null;
    if(framed) hud.add(director.frame);
    const display=framed ? new T.Object3D() : new T.Mesh(new T.PlaneGeometry(1,1),
        new T.MeshBasicMaterial({map:local?.texture || texture,toneMapped:false}));
    hud.add(display);
    // A streamed shot is a flat camera image. Only the local scene has
    // stereo geometry and depth for the full-room optical pass.
    const picture=framed && stream ? new T.Mesh(new T.PlaneGeometry(1,1),
        new T.MeshBasicMaterial({map:texture,toneMapped:false,depthWrite:false})) : null;
    if(picture) director.frame.add(picture);
    const mount=director?.frame || display;
    // Setup is a sibling of the camera rig, never a child of the rolled
    // frame or handheld monitor. Both eyes see the same head-relative panel.
    const setup=new T.Group();
    hud.add(setup);
    let recenterPending=false;
    let calibrateAt=0, cameraVersion=settings.cameraVersion||0;
    const lensHud=createLensHud(T,setup,msg=>{
        if(msg.action==="calibrate") calibrateAt=lastFrame+2000;
        else if(msg.action==="done") editing=false;
        else if(msg.action==="recenterBox") recenterPending=true;
        else if(msg.action==="cameraView") {
            placement.startAt(settings.startCamera,settings.scale);
            recenterPending=true;
        }
        else if(msg.action==="refit") {placement.reset();crop.reset();resetCamera();}
        else send(msg);
    },crop);
    if(!framed) {
        const shade=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
            transparent:true,depthTest:false,depthWrite:false,
            vertexShader:"void main(){gl_Position=vec4(position.xy,0.,1.);}",
            fragmentShader:"void main(){gl_FragColor=vec4(.01,.02,.03,.62);}"
        }));
        shade.frustumCulled=false;
        shade.renderOrder=9904;
        setup.add(shade);
    }
    const caption=cameraCaption(T,mount,framed);
    const transport=timelineHud(T,send,framed ? display : null);
    (director?.frame || hud).add(transport.mesh);
    let outline=true, editing=false, faceButtons=0;
    function toggleLens() {editing=!editing;}
    function record() {
        if(!framed || canCapture || settings.recording) send({action:"record"});
    }
    const buttons=framed ? cameraButtons(T,mount,{
        record,lens:toggleLens,frame:()=>{outline=!outline;}
    }) : null;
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
    hud.add(hint);
    let lastHint;
    function showHint(head,message) {
        hint.visible=!editing && !!message;
        if(!message) return;
        if(message!==lastHint) {
            lastHint=message;
            ctx.fillStyle="#101a25";ctx.fillRect(0,0,768,96);
            ctx.font="500 34px system-ui";ctx.fillStyle="#ffffff";ctx.textAlign="center";
            ctx.fillText(message,384,59,736);
            hint.material.map.needsUpdate=true;
        }
        hint.quaternion.copy(head.orientation);
        hint.position.set(0,framed?-.065:-.12,framed?-1.15:-.9).applyQuaternion(hint.quaternion).add(head.position);
    }
    const offset=new T.Vector3();
    const actions=new AbortController();
    const on=(type,handler)=>xr.addEventListener(type,handler,{signal:actions.signal});
    const moving=new Set();
    let inspecting, filtered, canCapture=false;
    constrainedPose=null;
    const up=new T.Vector3(0,1,0), travelRotation=new T.Quaternion();
    const stickAxis=value=>Math.abs(value)>.18 ? Math.sign(value)*(Math.abs(value)-.18)/.82 : 0;
    function resetCamera() {
        neutral.point=null;
        rig.reset();
        offset.set(0,0,0);
        travelRotation.identity();
        inspecting=filtered=constrainedPose=null;
    }
    if(framed) resetRoomCamera=resetCamera;
    let leftDown;
    const grabDelay=220;
    on("selectstart",({inputSource:input})=>{
        // A missed adjustment must never start a take or grab the model.
        if(editing) {lensHud.press(input);return;}
        // Direct edge contact takes priority over a ray that happens to
        // cross the HUD. A distant pointer still respects visible buttons.
        if(!moving.size && !settings.recording && crop?.press(input)) return;
        if(crop?.grabbing) return;
        if(!moving.size && (buttons?.press(input) || transport.press(input))) return;
        // Start a grab with the left trigger. Add the right to scale or
        // rotate. A right trigger on its own remains the record shortcut.
        if(placement && !settings.recording && (input.handedness==="left" || moving.size)) {
            if(!moving.size) leftDown=performance.now();
            else leftDown=null;
            moving.add(input);
            placement.select(input,true);
        } else if(input.handedness==="left") {resetCamera();send({action:"recenter"});}
        else record();
    });
    on("selectend",({inputSource:input})=>{
        crop?.release(input);
        lensHud.release(input);
        transport.release(input);
        if(moving.delete(input)) {
            placement.select(input,false);
            if(leftDown!=null && performance.now()-leftDown<grabDelay) send({action:"recenter"});
            leftDown=null;
        }
    });
    if(framed) {
        hint.visible=beam.visible=false;
        on("squeezestart",({inputSource})=>{
            if(editing || crop?.grabbing) return;
            if(moving.size) {moving.clear();placement.reset();crop?.reset();resetCamera();}
            else if(inputSource.handedness==="left" && canCapture) send({action:"still"});
            else if(inputSource.handedness==="right") inspecting=inputSource;
        });
        on("squeezeend",({inputSource})=>{
            if(inspecting===inputSource) inspecting=null;
        });
    } else {
        on("squeezestart",e=>{
            if(editing) return;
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
        const dispose=o=>{o.geometry?.dispose();o.material?.dispose();};
        scene.traverse(dispose);
        if(framed) hud.traverse(dispose);
        optics?.dispose();lensHud.dispose();texture.dispose();renderer.dispose();
        textures.forEach(map=>map.dispose());
        buttons?.dispose();caption.dispose();transport.dispose();
        hint.material.map.dispose();
        local?.dispose();
        xr=null;send({action:"preview",mode:"standby"});
    },{once:true});
    await renderer.xr.setSession(xr);
    const space=renderer.xr.getReferenceSpace();
    // Quest owns the Meta button. Use the renderer’s WebXR reset notification
    // and wait for a tracked pose in the new coordinates before moving anything.
    if(crop) space.addEventListener("reset",()=>{recenterPending=true;},{signal:actions.signal});
    send({action:"preview",mode:stream?"desktop":framed?"ar-local":"local"});
    origin=null;
    renderer.setAnimationLoop((t,frame)=>{
        if (!frame || !xr) return;
        const head=frame.getViewerPose(space);
        if (!head) return;
        if(recenterPending) {
            recenterPending=false;
            for(const input of moving) placement.select(input,false);
            moving.clear();
            leftDown=null;
            crop.recenter(head.transform);
            resetCamera();
        }
        if(cameraVersion!==(settings.cameraVersion||0)) {
            cameraVersion=settings.cameraVersion||0;
            origin=null;
            calibrateAt=0;
            resetCamera();
            placement?.startAt(settings.startCamera,settings.scale);
        }
        let calibrationHint="";
        if(calibrateAt) {
            const remaining=calibrateAt-t;
            if(remaining>0) calibrationHint="Hold the camera level · "+Math.ceil(remaining/1000);
            else {
                // Only reset the controller orientation reference. Keep the
                // current placement and accumulated stick travel intact.
                neutral.point=filtered=null;
                rig.reset();
                if(!placement) send({action:"orient"});
                else if(source==="head") placement.orient(head.transform);
                calibrateAt=0;
            }
        }
        const inputs=Array.from(xr.inputSources);
        for(const input of moving) if(!inputs.includes(input)) {
            moving.delete(input);
            placement.select(input,false);
        }
        if(inspecting && !inputs.includes(inspecting)) inspecting=null;
        const expanded=!!inspecting;
        const padFor=hand=>inputs.find(i=>i.handedness===hand && !i.hand && i.gamepad?.mapping==="xr-standard")?.gamepad;
        const rightPad=padFor("right");
        const pressed=(rightPad?.buttons[4]?.pressed?1:0)|(rightPad?.buttons[5]?.pressed?2:0);
        const down=pressed & ~faceButtons;
        faceButtons=pressed;
        if(down && !moving.size && !held && !crop?.grabbing) editing=!(down&2);
        setup.visible=editing;
        if(editing) {
            setup.quaternion.copy(head.transform.orientation);
            setup.position.set(0,0,-1.1).applyQuaternion(setup.quaternion).add(head.transform.position);
        }
        lensHud.update(inputs,frame,space,t,settings,editing,calibrationHint || (!settings.recording && clock.camera) || "");
        if(!framed) transport.update(head.transform,inputs,frame,space,clock,editing || settings.recording || !!held);
        const img=$("image");
        if(stream && img.complete && img.naturalWidth && img.src!==seenImage) {
            seenImage=img.src;
            texture.needsUpdate=true;
            display.userData.aspect=img.naturalWidth/img.naturalHeight;
        }
        if(picture) picture.visible=!!seenImage;
        // The entire motion lives here. Advance between clock messages and
        // settle on the desktop frame during scrubs, holds and dropped links.
        const dtClock=Math.max(0,Math.min(150,performance.now()-clock.time));
        const mountPose=framed ? (settings.constrained ? constrainedPose : null) : origin;
        playback?.seek(clock.frame+(clock.rate ? dtClock*clock.rate/1000 : 0),mountPose);
        const dt=Math.min(.05,(t-lastFrame)/1000);lastFrame=t;
        if(placement) {
            // A tap recentres the frame. Only start moving the model once
            // this is a hold (or both triggers are down).
            const grabbing=moving.size && (leftDown==null || performance.now()-leftDown>=grabDelay);
            placement.update(head.transform,grabbing ? inputs : [],input=>{
                const wrist=input.hand?.get("wrist");
                const pose=wrist ? frame.getJointPose(wrist,space) : frame.getPose(input.gripSpace||input.targetRaySpace,space);
                return pose?.transform.position;
            },dt);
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
        const sticks=padFor("left")?.axes, axes=rightPad?.axes;
        const grips=paired ? [left,rightGrip] : source==="head" ? [] : [source==="left"?left:rightGrip];
        const tracked=framed ? aimBoundary(T,head.transform,grips,neutral)
            : paired ? rig.sample(left,rightGrip) : source==="head" ? head.transform : grips[0];
        if(framed) placeFrame(display,head.transform,settings.aspect,expanded);
        else showHint(head.transform,calibrationHint || paired && !tracked && "Hold both hands apart in front of you");
        if(!moving.size && !crop?.grabbing && tracked) {
            // Stick sensitivity affects navigation only. Keep real-world
            // tracking, grab gestures and the units-per-metre scale intact.
            const ahead=new T.Vector3(0,0,-1).applyQuaternion(head.transform.orientation);
            const yaw=Math.atan2(-ahead.x,-ahead.z);
            const delta=new T.Vector3(stickAxis(sticks?.[2]),-stickAxis(axes?.[3]),stickAxis(sticks?.[3]))
                .applyAxisAngle(up,yaw).multiplyScalar(dt*(placement ? .8 : 2)*(settings.moveSpeed??1));
            const angle=stickAxis(axes?.[2])*dt*1.35*(settings.turnSpeed??1);
            if(placement) placement.travel(head.transform.position,delta,angle);
            else {
                travelRotation.multiply(new T.Quaternion().setFromAxisAngle(up,-angle));
                offset.add(delta.applyQuaternion(travelRotation));
            }
        }
        const cameraPose=framed ? tracked : tracked && {
            position:new T.Vector3().copy(tracked.position).applyQuaternion(travelRotation).add(offset),
            orientation:new T.Quaternion().copy(tracked.orientation).premultiply(travelRotation)
        };
        // Smooth the outline, never the wearer's eye position.
        const filteredHere=!!placement && !settings.constrained && settings.smoothing>0;
        if(!filteredHere || !cameraPose) filtered=null;
        else {
            if(filtered) {
                const a=1-Math.exp(-dt*1000/settings.smoothing);
                cameraPose.orientation.slerp(filtered.orientation,1-a);
            }
            filtered=cameraPose;
        }
        if(cameraPose && !crop?.grabbing && t-lastSent>=8) {
            lastSent=t;
            const pose=placement ? sceneCameraPose(T,world,cameraPose) : framed ?
                {p:cameraPose.position.clone().add(offset).toArray(),q:cameraPose.orientation.clone().premultiply(travelRotation).toArray()} :
                {p:cameraPose.position.toArray(),q:cameraPose.orientation.toArray()};
            send({...pose,cameraVersion,filtered:!!filteredHere,source:(passthrough?"Passthrough ":"Quest ")+source});
        }
        if(framed) {
            canCapture=!!cameraPose && (stream || world.visible);
            director.updateRim(outline,settings.recording,display);
            let reason="";
            if(!tracked) {
                if((paired || source==="left") && !left) reason="Left grip missing · bring it into view";
                else if(!rightGrip) reason="Right grip missing · bring it into view";
                else reason="Hold the grips in front of you and apart";
            }
            showHint(head.transform,!crop?.grabbing && (reason || calibrationHint));
            if(placement) {
                followCamera(T,content,mountPose);
                scene.environmentRotation.setFromQuaternion(world.quaternion.clone().multiply(content.quaternion));
            }
            const boundary=projectBoundary(T,mount,head.transform,cameraPose || head.transform,display);
            director.frame.visible=!editing && !crop?.grabbing;
            if(director.frame.visible) caption.update(display,clock);
            if(director.frame.visible) buttons.update(display,inputs,frame,space,settings.recording,outline,canCapture || settings.recording);
            transport.update(head.transform,inputs,frame,space,clock,!director.frame.visible || settings.recording || !!moving.size);
            if(crop && world.visible) {
                const locked=editing || settings.recording || moving.size || inspecting;
                crop.update(head.transform,locked ? [] : inputs,frame,space,
                    input=>!crop.grabbing && (buttons.targeted(input) || transport.targeted(input)));
            }
            optics?.draw(renderer,scene,head,settings,display,world.scale.x,boundary,editing);
            renderer.render(hud,camera);
            return;
        }
        if(origin) {
            world.visible=true;
            const ref=origin;
            const inverseTravel=travelRotation.clone().invert();
            world.quaternion.fromArray(ref.orientation).multiply(new T.Quaternion().fromArray(ref.q).invert())
                .premultiply(inverseTravel);
            world.scale.setScalar(1/settings.scale);
            world.position.fromArray(ref.raw).sub(offset).applyQuaternion(inverseTravel).sub(new T.Vector3().fromArray(ref.p).applyQuaternion(world.quaternion).multiplyScalar(world.scale.x));
            scene.environmentRotation.copy(world.rotation);
            scene.backgroundRotation.copy(world.rotation);
            world.updateMatrixWorld(true);
        }
        const right=inputs.find(i=>i.handedness==="right");
        const pointer=right?.targetRaySpace && frame.getPose(right.targetRaySpace,space);
        beam.visible=!!pointer && settings.edit && !editing;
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
        const monitor=display;
        const aspect=local ? settings.aspect : monitor.userData.aspect;
        monitor.visible=!editing && !!tracked && (local ? world.visible : !!seenImage) &&
            placeMonitor(T,monitor,head.transform,left,rightGrip,aspect,paired ? tracked : null);
        if(monitor.visible) caption.update(monitor,clock);
        monitor.material.color.setHex(settings.recording?0xffbbbb:0xffffff);
        if(monitor.visible && local) {
            const visible=transport.mesh.visible;
            transport.mesh.visible=false;
            try {
                local.draw(renderer,scene,monitor,beam,tracked,settings);
            } finally {
                transport.mesh.visible=visible;
            }
        }
        renderer.render(scene,camera);
    });
}
