import {questScene, transferScene, selectedMeshes} from "./imageViewer_questScene.js";
import {speedFactor} from "./imageViewer_playSpeed.js";
import {buildRig,bakeCamera,levelPose,presets} from "./imageViewer_cameraRig.js";
import { api } from "../../scripts/api.js";
import * as S from "./imageViewer_scene3d.js";
import { FILMBACK_PRESETS, filmbackOf, focalOf, fovFromFocal, pictureOnFilm, shiftOf, clipOf } from "./imageViewer_cameraLens.js";
import { timecode } from "./imageViewer_playblastHud.js";
import { mountLocal, shotFormat, shotRatios, tracker, validPose, makeTake, splitPasses, viewfinderRect, previewMesh, previewTextures } from "./imageViewer_vcamData.js";

// Optional, bounded stand-in for stereoscopic scouting. The device
// never receives the scene document, resource paths, scripts or texture files.
function movable(item) {
    return item && ["mesh","primitive","model"].includes(item.kind) && !item.parent &&
        !item.tracks?.position?.length && !item.locked && !item.constraints?.length &&
        !item.layerTracks && !item.ref && !S.editLocked(item);
}

function scout(view, ids, thumbnails) {
    const meshes = [], T = view.libs.THREE;
    let budget = 65000;
    view.scene.updateMatrixWorld(true);
    for (const o of view._ptContent(null)) {
        if (budget<=0 || meshes.length>=512) break;
        if (o.isInstancedMesh) continue;
        const g=o.geometry, total=g.index?.count ?? g.attributes.position.count;
        const groups=Array.isArray(o.material) ? g.groups : [{start:0,count:total}];
        let owner=o;
        while (owner && !owner.userData.imageViewerItemId) owner=owner.parent;
        const item=view._entries.get(owner?.userData.imageViewerItemId)?.item;
        for(const group of groups) {
            const m=Array.isArray(o.material)?o.material[group.materialIndex]:o.material;
            const start=Math.max(group.start,g.drawRange.start);
            const count=Math.min(group.start+group.count,total,g.drawRange.start+g.drawRange.count)-start;
            if (!m?.color || !m.visible || count<3 || count>budget*3 || meshes.length>=512) continue;
            budget-=Math.ceil(count/3);
            let id=-1;
            if (movable(item)) {
                if (!ids.includes(item)) ids.push(item);
                id=ids.indexOf(item);
            }
            const texture=g.attributes.uv ? thumbnails?.add(m.map) : undefined;
            meshes.push(previewMesh(T,o,m,start,count,id,texture));
        }
    }
    return meshes;
}

export function initVirtualCamera(panel) {
    if (panel._vcam) return panel._vcam.refresh();
    const host=panel.vcamPanel, doc=host.ownerDocument;
    function add(parent,tag,text="",cls="") {
        const el=doc.createElement(tag);
        el.className=cls; el.textContent=text; parent.append(el); return el;
    }
    const body=add(host,"div","","vc-body");
    const status=add(body,"div","Offline","vc-status");
    const row=(parent,label,kind="input")=>{
        const r=add(parent,"label","","vc-row"); add(r,"span",label);
        return add(r,kind);
    };
    function number(parent,label,min,max,value,step=1) {
        const el=row(parent,label);
        Object.assign(el,{type:"number",min,max,step,value});
        el.onchange=()=>{ el.value=Math.max(min,Math.min(max,el.value==="" ? value : Number(el.value))); sync(); };
        return el;
    }
    function button(container,label,fn) {
        const b=add(container,"button",label,"previz-btn");
        b.onclick=async()=>{try {await fn();} catch(e){status.textContent=e.message;}};
        return b;
    }
    function section(title,open=false) {
        const box=add(body,"details");
        box.open=open;
        add(box,"summary",title);
        return box;
    }
    const bar=add(body,"div","","vc-bar");
    bar.append(status);
    const controls=add(bar,"div","","vc-controls");
    const pair=button(controls,"Pair phone / Quest",()=>connect(false));
    add(pair,"span"," via Wi-Fi","vc-connection");
    pair.title="Pair a phone or Quest over Wi-Fi";
    const quest=button(controls,"Pair Quest",()=>connect(true));
    add(quest,"span"," via USB","vc-connection");
    quest.classList.add("vc-primary");
    const disconnect=button(controls,"Disconnect",()=>stop());
    const actions=add(bar,"div","","vc-controls");
    const record=button(actions,"Record take",toggle);
    record.classList.add("vc-record");
    const still=button(actions,"Save pose",()=>save(true));
    const center=button(controls,"Recenter",recenter);
    const pairing=add(body,"div","","vc-pairing");
    const help=add(body,"small","Pair a phone or Quest on trusted Wi-Fi, or connect a Quest with a USB data cable.");
    const start=add(body,"div","","vc-start");
    const camera=row(start,"Start from","select");
    const follow=row(start,"Follow","select");
    function followTargets() {
        const value=follow.value;
        follow.replaceChildren();
        add(follow,"option","Camera parent").value="";
        for(const it of scene()?.items||[]) if(it.kind==="group") {
            add(follow,"option",(S.isLocator(it)?"Locator · ":"Group · ")+it.name).value=it.id;
        }
        follow.value=value;
        if(follow.selectedIndex<0) follow.selectedIndex=0;
    }
    follow.onfocus=followTargets;
    follow.onchange=sync;
    const transfer=section("Quest scene",true);
    const summary=add(transfer.querySelector("summary"),"span");
    const share=row(transfer,"Send","select");
    for(const [id,title] of [["animated","Animated scene"],["snapshot","Snapshot"],["off","Monitor only"]])
        add(share,"option",title).value=id;
    const scope=row(transfer,"Include","select");
    add(scope,"option","Visible scene").value="all";
    add(scope,"option","Selected objects").value="selected";
    const maps=row(transfer,"Texture maps","select");
    const bypass=row(transfer,"Bypass size limits");
    bypass.type="checkbox";
    const warning=add(transfer,"small","Large transfers can exhaust memory and close Spaces or Quest Browser. Save your work first.");
    warning.hidden=true;
    bypass.onchange=()=>{warning.hidden=!bypass.checked;};
    const edit=row(transfer,"Allow object moves");
    edit.type="checkbox";
    const description=add(transfer,"small");
    const progressBar=add(transfer,"progress");
    progressBar.hidden=true;
    const result=add(transfer,"div","","vc-result");
    result.setAttribute("role","status");
    const update=button(transfer,"Update scene",()=>upload(session));
    update.hidden=true;
    share.onchange=()=>{
        const full=share.value==="animated", off=share.value==="off";
        summary.textContent=share.selectedOptions[0].textContent;
        const previous=maps.value;
        maps.replaceChildren();
        for(const size of full?[0,256,512,1024]:[0,256])
            add(maps,"option",size?size+" px":"Off").value=size;
        if([...maps.options].some(o=>o.value===previous)) maps.value=previous;
        maps.parentElement.hidden=edit.parentElement.hidden=off;
        scope.parentElement.hidden=bypass.parentElement.hidden=!full;
        warning.hidden=!full || !bypass.checked;
        if(off) edit.checked=false;
        description.textContent=off?"Only the camera picture is sent. The VR space stays empty.":
            full?"Send geometry, lights and motion for VR or Passthrough. Choose objects in the Outliner.":
            "Quick static preview of up to 65,000 triangles. Optional base colour thumbnails.";
    };
    share.onchange();
    const lensBox=section("Lens",true);
    const ratio=row(lensBox,"Aspect ratio","select");
    const film=row(lensBox,"Film back","select");
    add(ratio,"option","Use camera");
    for(const label of shotRatios) add(ratio,"option",label);
    add(film,"option","Use camera");
    for(const [label,w,h] of FILMBACK_PRESETS) add(film,"option",label+" · "+w+" × "+h+" mm");
    ratio.onchange=film.onchange=updateFormat;
    const formatInfo=add(lensBox,"small");
    const focal=number(lensBox,"Focal length (mm)",5,500,35,.1);
    const focus=number(lensBox,"Focus distance",.01,10000,5,.1);
    const aperture=number(lensBox,"F-stop (0 = off)",0,64,0,.1);
    const ev=number(lensBox,"Quest scene preview (EV)",-6,6,0,.1);
    add(lensBox,"small","In AR with Load scene, the lens affects the whole virtual scene. EV affects the preview only.");
    const tracking=section("Tracking");
    const speeds=[.1,.25,.5,.75,1,1.5,2,4,8];
    const moveSpeed=row(tracking,"Quest move speed","select");
    const turnSpeed=row(tracking,"Quest turn speed","select");
    for(const control of [moveSpeed,turnSpeed]) {
        for(const speed of speeds) add(control,"option",speed+"×").value=speed;
        control.value="1";
        control.onchange=sync;
    }
    const scale=number(tracking,"Units per metre",.1,100,1,.1);
    const smooth=number(tracking,"Smoothing (ms)",0,1500,60,10);
    const translation=row(tracking,"Track translation"), rotation=row(tracking,"Track rotation");
    for(const el of [translation,rotation]){
        el.type="checkbox";el.checked=true;el.onchange=reset;
    }
    const horizon=row(tracking,"Horizon lock");horizon.type="checkbox";
    horizon.onchange=sync;
    const locks=[];
    for (const label of ["Lock position","Lock rotation"]) {
        const r=add(tracking,"div","","vc-controls");add(r,"span",label);
        for (const axis of "XYZ") {
            const l=add(r,"label",axis), c=add(l,"input");c.type="checkbox";locks.push(c);
            c.setAttribute("aria-label",label+" "+axis);
        }
    }
    scale.addEventListener("change",reset);
    for (const lock of locks) lock.onchange=reset;
    const rig=section("Camera rig");
    const takeBox=section("Takes");
    const takes=add(takeBox,"div","","vc-takes");
    const takeCount=add(takeBox.querySelector("summary"),"span");
    const empty=add(takeBox,"small","Record a take or save a pose to add a camera here.");
    function countTakes() {
        takeCount.textContent=takes.childElementCount;
        empty.hidden=!!takes.childElementCount;
    }
    let session=null;
    const scene=()=>panel.previzScene();
    const source=()=>scene()?.items.find(i=>i.id===camera.value);
    const trackable=item=>item.kind==="camera" && item.projection!=="orthographic" && !item.aim?.on && !item.ref;
    const fields=add(rig,"fieldset");
    function field(label,tag="input") {
        const r=add(fields,"label","","vc-controls");
        add(r,"span",label);
        return add(r,tag);
    }
    function scalar(label,value=0) {
        const el=field(label);
        Object.assign(el,{type:"number",value,step:.1});
        return el;
    }
    function vector(label) {
        const row=add(fields,"div","","vc-controls");
        add(row,"span",label);
        return [..."XYZ"].map(axis=>{
            const el=add(row,"input");
            Object.assign(el,{type:"number",title:label+" "+axis,value:0,step:.1});
            el.style.width="48px";
            return el;
        });
    }
    const type=field("Preset","select");
    for(const name of presets) add(type,"option",name);
    const parent=field("Mount on","select"), subject=field("Subject","select");
    function targets() {
        for(const el of [parent,subject]){
            const old=el.value;
            el.replaceChildren();
            add(el,"option",el===parent?"World":"None").value="";
            for(const it of scene()?.items||[]) if(it.kind!=="camera")
                add(el,"option",it.name).value=it.id;
            el.value=old;
        }
    }
    rig.ontoggle=targets;
    parent.onfocus=subject.onfocus=targets;
    const lag=scalar("Follow delay (s)",.25), aim=field("Aim at subject");
    aim.type="checkbox";
    const offset=vector("Offset XYZ"), travel=vector("Travel XYZ");
    const length=scalar("Arm length"), swing=scalar("Swing (°)"), elevation=scalar("Elevation (°)");
    const head=vector("Head XYZ (°)");
    const read=els=>els.map(el=>Number(el.value));
    const set=(els,values)=>els.forEach((el,i)=>el.value=values[i]);
    type.onchange=()=>{
        const t=type.value, follow=t==="Follower car", arm=["Russian arm","Technocrane"].includes(t);
        parent.disabled=follow;lag.disabled=!follow;
        aim.checked=follow;
        length.value=arm?4:0;swing.value=t==="Russian arm"?45:0;elevation.value=arm?15:0;
        set(offset,follow||t==="Turntable"?[0,1.5,4]:[0,t==="Drone"?10:t==="Cable cam"?5:1.6,0]);
        set(travel,["Drone","Dolly","Cable cam"].includes(t)?[0,0,-10]:[0,0,0]);
        set(head,t==="Drone"?[-30,0,0]:[0,0,0]);
        horizon.checked=t==="Steadicam";
        smooth.value=horizon.checked?180:60;
        fields.hidden=t==="Free camera";
        if(fields.hidden) {camera.value="";lens();}
    };
    rig.insertBefore(type.parentElement,fields);
    fields.hidden=true;
    add(fields,"small","Travel spans the shot. Follow and aim sample the subject when created. Animate each group in the Outliner.");
    async function install(items) {
        panel.stop?.();
        panel.previzSnapshot("Virtual camera rig");
        const sc=scene(), cam=items.at(-1);
        sc.items.push(...items);
        sc.activeCamera=cam.id;
        panel._previzSelection=cam.id;
        await panel.previzChanged({reload:true});
        refresh();camera.value=cam.id;lens();
        panel.previzLookThroughHere(cam.id);
        status.textContent=cam.name+" ready";
    }
    button(fields,"Create rig",async()=>{
        const sc=scene(), view=panel._modelView();
        if(!sc||!view.libs) throw Error("Open a 3D scene first.");
        const [w,h]=S.cameraResolution({});
        const items=buildRig(view.libs.THREE,sc,{type:type.value,parent:parent.value,
            target:S.itemById(sc,subject.value),offset:read(offset),travel:read(travel),head:read(head),
            length:Math.max(0,+length.value),swing:+swing.value,elevation:+elevation.value,
            lag:Math.max(0,+lag.value),aim:aim.checked,fov:fovFromFocal({},+focal.value,w/h)});
        Object.assign(items.at(-1),{focusDistance:+focus.value,fStop:+aperture.value});
        await install(items);
    });
    const bake=button(rig,"Bake start camera",async()=>{
        if(!source()) throw Error("Choose a camera under Start from.");
        panel.stop?.();
        const view=panel._modelView();
        await install([bakeCamera(view.libs.THREE,scene(),source(),view)]);
    });
    function lens() {
        // A current view through a camera includes overscan in cam.fov.
        // Start from the authored lens just as for an explicit camera selection.
        const through=panel.previzLookingThrough();
        const item=source() || scene()?.items.find(i=>i.id===through) || {};
        const [w,h]=S.cameraResolution(item);
        const fov=item.kind?S.evaluateIn(scene(),item,panel.currentFrame||0).fov:panel._model3d?.viewTransform().fov;
        focal.value=focalOf(item,fov||35,w/h).toFixed(1);
        ev.value=item.previewEV||0;
        focus.value=item.focusDistance||5; aperture.value=item.fStop||0;
        updateFormat();
    }
    function refresh() {
        fields.disabled=type.disabled=bake.disabled=!!session;
        ratio.disabled=film.disabled=!!session?.samples;
        camera.disabled=pair.disabled=quest.disabled=share.disabled=!!session;
        maps.disabled=!!session;
        scope.disabled=bypass.disabled=!!session?.busy || !!session?.samples;
        disconnect.hidden=!session;
        pair.hidden=quest.hidden=!!session;
        center.hidden=actions.hidden=!session?.paired || !!session?.standby;
        bar.classList.toggle("live",!!session?.paired);
        start.hidden=!!session?.paired && !session.standby;
        follow.disabled=!!session && !session.standby;
        update.hidden=!session?.sceneSent || share.value!=="animated";
        update.disabled=!!session?.busy || !!session?.samples;
        edit.disabled=!!session?.busy || !!session?.samples || !!session?.standby || !!session?.roomCamera;
        scale.disabled=!!session?.roomCamera;
        center.disabled=record.disabled=still.disabled=!session?.pose || !!session?.busy;
        still.disabled ||= !!session?.samples;
        record.textContent=session?.samples?"Stop & save":"Record take";
        record.classList.toggle("recording",!!session?.samples);
        if (session) return;
        followTargets();
        const last=camera.value;
        camera.replaceChildren();
        add(camera,"option","New from current view").value="";
        for (const item of scene()?.items||[]) {
            if(!trackable(item)) continue;
            add(camera,"option",item.name).value=item.id;
        }
        camera.value=([...camera.options].some(o=>o.value===last)?last:"");
        lens();
        takes.replaceChildren();
        for (const item of scene()?.items||[]) if (item.kind==="camera" && /^(Take|Virtual camera)\b|_take\d{3,}$/i.test(item.name)) {
            button(takes,item.name,()=>{
                if (session) stop();
                camera.value=item.id;lens();
                panel.previzLookThroughHere(item.id);
                panel._previzSelection=item.id;
                panel.previzChanged();
            });
        }
        countTakes();
    }
    camera.onchange=lens;
    // Keep lens edits when the camera dropdown is revisited.
    camera.onfocus=()=>{
        if (session) return;
        const values=[focal.value,focus.value,aperture.value,ev.value];
        refresh();
        [focal.value,focus.value,aperture.value,ev.value]=values;
    };
    function send(data) {
        if (session?.paired && session.ws.readyState===1) session.ws.send(JSON.stringify(data));
    }
    function beginTracking(s) {
        const v=s.view,T=v.libs.THREE;
        // A rigid one-target parent constraint also acts as a camera mount.
        // Leave weighted, partial and animated constraints to the scene solver.
        const active=s.base.constraints?.filter(c=>c.on);
        const c=active?.length===1 && active[0];
        const rigid=c?.type==="parent" && c.weight===1 && c.targets.length===1 && c.targets[0].w>0 &&
            !Object.values(c.skip||{}).some(axes=>axes.length) &&
            !Object.keys(s.base.tracks||{}).some(k=>k.startsWith("ce:") || k.startsWith("cw:"));
        s.mountId=follow.value || (rigid && c.targets[0].id) || s.base.parent || null;
        const mount=s.mountId ? v._parentWorld({parent:s.mountId}) : null;
        if(s.mountId && (!mount || Math.abs(mount.determinant())<1e-12))
            throw Error("Camera mount unavailable. Check the group or locator and its scale.");
        // AR reports absolute scene poses. Convert them through this fixed
        // basis, then apply the live parent once when displaying each sample.
        s.startMount=mount?.clone();
        let start=v.viewTransform();
        if(mount) {
            const position=s.cam.getWorldPosition(new T.Vector3());
            const orientation=s.cam.getWorldQuaternion(new T.Quaternion());
            mountLocal(T,position,orientation,mount);
            start={position:position.toArray(),rotation:new T.Euler().setFromQuaternion(orientation,"XYZ")
                .toArray().slice(0,3).map(n=>n*180/Math.PI)};
        }
        s.tracker=tracker(T,start);
    }
    function constrained(s) {
        return !!s.mountId || horizon.checked || !translation.checked || !rotation.checked || locks.some(l=>l.checked);
    }
    function updateFormat() {
        const base=session?.base || source() || scene()?.items.find(i=>i.id===panel.previzLookingThrough()) || {};
        const format=shotFormat(base,ratio.selectedIndex,film.selectedIndex);
        formatInfo.textContent=S.cameraResolution(format).join(" × ")+" px · "+filmbackOf(format).join(" × ")+" mm";
        if(!session?.paired) return;
        session.format=format;
        if(session.pose) {
            applyShotLens(session,session.pose);
            session.view.requestRender();
        }
        sync();
    }
    function sync() {
        if (!session?.paired) return;
        timeline(session,true);
        const {base,format,view,entry,cam}=session;
        const [w,h]=S.cameraResolution(format);
        // Capture the active viewport in world space, including any rig.
        // Never feed tracked camera changes back into the XR origin.
        if(!session.startCamera || session.standby) {
            const T=view.libs.THREE;
            session.startCamera={
                p:cam.getWorldPosition(new T.Vector3()).toArray(),
                q:cam.getWorldQuaternion(new T.Quaternion()).toArray()
            };
        }
        const aspect=(entry || session.roomCamera || ratio.selectedIndex) ? w/h : viewfinderRect(view,null)?.aspect || cam.aspect;
        send({type:"settings",startCamera:session.startCamera,cameraVersion:session.cameraVersion||0,
            cameraCount:session.busy ? 0 : session.scene.items.filter(i=>trackable(i) && i.id!==base.id).length,
            canCreate:!!session.pose && !session.busy,
            aspect,ev:+ev.value,smoothing:+smooth.value,constrained:constrained(session),filmHeight:pictureOnFilm(format,w/h)[1],
            speeds,moveSpeed:+moveSpeed.value,turnSpeed:+turnSpeed.value,
            ...(session.standby ? {mounts:[...follow.options].map(o=>o.textContent),mountIndex:follow.selectedIndex} : {}),
            ratioIndex:ratio.selectedIndex,filmIndex:film.selectedIndex,
            ratios:["Camera",...shotRatios],films:["Camera",...FILMBACK_PRESETS.map(f=>f[0])],
            resolution:[w,h],filmback:filmbackOf(format),
            shift:shiftOf(base),clip:entry ? clipOf(base) : [cam.near,cam.far],recording:!!session.samples,mm:+focal.value,focus:+focus.value,aperture:+aperture.value,
            scale:+scale.value,edit:edit.checked});
    }
    edit.onchange=sync;
    function recenter() {
        if (!session?.tracker) return;
        if(session.roomCamera) {
            session.tracker.reset();
            send({type:"resetRoomCamera"});
            return;
        }
        session.tracker.recenter();
        session.calibrate=true;
        session.centerRequested=true;
    }
    function reset() {
        if (!session?.tracker) return;
        session.tracker.reset(); session.calibrate=true;
        if(session.roomCamera) sync();
    }
    function restoreFreeView(s) {
        if(s.freeViewFov==null) return;
        s.cam.fov=s.freeViewFov;
        s.cam.updateProjectionMatrix();
        s.freeViewFov=null;
    }
    function stop(message="Disconnected") {
        const s=session;
        if (!s) return;
        try {
            if (s.samples && scene()===s.scene) save(false);
        } catch (e) { message = "Could not save take. " + e.message; }
        if (s.switched && scene()!==s.scene) s.scene.activeCamera=s.previous;
        session=null;
        clearInterval(s.timer);
        s.finish?.(false);
        s.ws.close();
        s.view._vcamApply=s.view._vcamDraw=s.view._vcamStop=s.view._vcamLens=null;
        restoreFreeView(s);
        if (s.view.controls) s.view.controls.enabled=s.controls;
        if (scene()===s.scene && s.view.scene3d===s.scene) {
            if(s.switched) panel.previzLookThroughHere(s.previous);
            s.view.applyFrame(panel.currentFrame||0);
            s.view.requestRender();
        }
        status.textContent=message;
        pairing.replaceChildren(); help.hidden=false; result.textContent="";progressBar.hidden=true;transfer.open=true;share.onchange();refresh();
    }
    function copyField(parent,value,label,action) {
        const field=add(parent,"textarea");
        field.readOnly=true;
        field.rows=1;
        field.value=value;
        field.setAttribute("aria-label",label);
        field.onclick=()=>field.select();
        const copy=button(parent,action,async()=>{
            const owner=field.ownerDocument;
            let copied=false;
            try {
                await owner.defaultView.navigator.clipboard.writeText(value);
                copied=true;
            } catch {
                field.focus();
                field.select();
                try {copied=owner.execCommand("copy");} catch { /* Leave the selection for manual copying. */ }
            }
            feedback.textContent=copied ? "Copied" : "Selected. Press ⌘C or Ctrl+C to copy.";
        });
        const feedback=add(parent,"small","","vc-feedback");
        feedback.setAttribute("role","status");
        return copy;
    }
    function wifiPairing(s,msg) {
        status.textContent="Pair over Wi-Fi";
        add(pairing,"strong","Quest Browser");
        add(pairing,"small","Bookmark this address in Quest Browser. Enter the code below to connect.");
        const address=new URL(msg.url).origin;
        const copy=copyField(pairing,address,"Quest address","Copy address");
        copy.classList.add("vc-primary");
        add(pairing,"code",msg.pin);
        add(pairing,"small","One device · 3 minutes · 5 attempts");
        if(msg.canOpenWifi) {
            const open=button(pairing,"Open Wi-Fi page via USB",()=>{
                open.disabled=true;
                note.textContent="Opening Quest Browser…";
                s.ws.send("open-quest-wifi");
            });
            copy.after(open);
            const note=add(pairing,"small","To skip typing the address, connect USB and allow USB debugging. Tracking stays on Wi-Fi.");
            note.setAttribute("role","status");
            s.wifiPage=error=>{
                open.disabled=false;
                note.textContent=error ? "Could not open automatically. "+error+" You can still type the short address." :
                    "Check Quest Browser. Bookmark the page, unplug USB and enter the code.";
            };
        }
        add(pairing,"small",msg.customCert===false ?
            "The temporary certificate may block WebXR. If Quest shows a warning, use trusted HTTPS or Pair Quest via USB." :
            "Quest WebXR requires trusted HTTPS.");
        const phone=add(pairing,"details");
        add(phone,"summary","Phone QR code & private link");
        add(phone,"small","This one-time link pairs immediately. Keep it private.");
        if(msg.qr) {
            const img=add(phone,"img");
            img.src=msg.qr;
            img.alt="Virtual camera pairing code";
        }
        copyField(phone,msg.url,"Private pairing link","Copy pairing link");
    }
    function connect(usb=false) {
        if (session) return;
        if (!scene()) throw new Error("Open a 3D scene first.");
        panel.stop?.();
        const view=panel._modelView(), item=source();
        if (!view.renderer || view._rendering || view._walk) throw new Error("Stop rendering or walking first.");
        const url=new URL(api.apiURL("/imageviewer/vcam"),window.location.href);
        url.protocol=url.protocol==="https:"?"wss:":"ws:";
        const ws=new WebSocket(url);
        const s=session={view,scene:scene(),item,ws,ids:[],controls:view.controls?.enabled,previous:panel.previzLookingThrough()};
        help.hidden=true;
        status.textContent="Connecting to local ComfyUI…";
        refresh();
        view._vcamStop=()=>stop();
        s.timer=setInterval(()=>{
            if (scene()!==s.scene || !panel.isPanelDocked("vcam") || !host.isConnected || view._rendering || !panel.isViewerVisible()) stop();
            else if (s.paired) {
                if (s.pose && performance.now()-s.last>1500) {
                    if(s.samples) save(false);
                    s.pose=null;reset();refresh();
                    status.textContent="Tracking paused · waiting for device";
                }
                sync();
            }
        },500);
        ws.onclose=()=>{ if (session===s) stop(s.paired?"Device disconnected":"Pairing expired or unavailable. Use local ComfyUI and restart after updating."); };
        ws.onmessage=e=>{
            if (session!==s || scene()!==s.scene) return;
            try {
                const msg=JSON.parse(e.data);
                if (msg.event==="addresses") {
                    if (usb) {
                        status.textContent="Connecting via USB… Accept debugging in the headset.";
                        ws.send("quest-usb");
                        return;
                    }
                    if (!msg.options.length) throw new Error("No private IPv4 address. Connect the host to Wi-Fi.");
                    const ip=add(pairing,"select");
                    for (const addr of msg.options) add(ip,"option",addr);
                    const start=()=>{ws.send(ip.value);pairing.replaceChildren();status.textContent="Starting secure pairing…";};
                    if (msg.options.length===1) start();
                    else {status.textContent="Choose the Wi-Fi address";button(pairing,"Use address",start);}
                } else if (msg.event==="pair") {
                    if(!usb) return wifiPairing(s,msg);
                    status.textContent="Enter this code in Quest Browser";
                    add(pairing,"small",new URL(msg.url).origin);
                    add(pairing,"code",msg.pin);
                    add(pairing,"small","One device · 3 minutes · 5 attempts");
                    add(pairing,"p","Keep USB connected. If the browser stays closed, open the address above manually.");
                } else if(msg.event==="wifiPage") {
                    if(!s.paired) s.wifiPage?.(msg.error);
                } else if (msg.event==="error") stop(msg.message);
                else if (msg.event==="paired") {
                    pairing.replaceChildren(); help.hidden=true;
                    s.wifiPage=null;
                    s.paired=true;refresh();
                    if (s.item) {panel.previzLookThroughHere(s.item.id);s.switched=true;}
                    const cam=view.activeCameraObject();
                    if (!cam.isPerspectiveCamera)
                        throw new Error("Select a perspective camera.");
                    s.cam=cam;
                    const entry=view._entries.get(cam.userData.imageViewerItemId);
                    if (s.item && s.item!==entry?.item) throw new Error("Choose a perspective pane and try again.");
                    s.base=s.item || entry?.item || {};
                    if(s.base.aim?.on) throw new Error("Select a perspective camera without aim.");
                    s.entry=entry;
                    beginTracking(s);
                    view._vcamApply=()=>{
                        if(!s.pose || s.standby || s.switching || s.cam!==view.activeCameraObject()) return;
                        applyLivePose(s,s.mountId ? view._parentWorld({parent:s.mountId}) : null);
                    };
                    if (view.controls) view.controls.enabled=false;
                    s.calibrate=true;
                    status.textContent="Paired · waiting for motion";
                    updateFormat();
                    preview(s);
                } else if (msg.event==="input" && s.paired) input(s,msg.data);
            } catch(err) {stop(err.message);}
        };
    }
    function playbackRange(s) {
        const bounds=panel.getTimelineBounds(s.scene.length);
        const clamp=f=>Math.max(0,Math.min(s.scene.length-1,Math.round(f)));
        const start=clamp(panel.playbackRange?.start??bounds.min);
        return {start,end:Math.max(start,clamp(panel.playbackRange?.end??bounds.max))};
    }
    function timeline(s,force=false) {
        if(!s.quest) return;
        const frame=s.samples ? s.recordFrame : panel.currentFrame||0;
        const rate=s.samples ? s.scene.fps : panel.isPlaying ?
            (panel.fps||s.scene.fps)*speedFactor(panel.playbackSpeed())*(panel.direction||1) : 0;
        if(!force && frame===s.lastFrame && rate===s.lastRate) return;
        s.lastFrame=frame;s.lastRate=rate;
        send({type:"timeline",frame,rate,playing:!!panel.isPlaying,...playbackRange(s),
            camera:s.base.name || "Free view",timecode:timecode(frame,s.scene.fps)});
    }

    // Only the active 3D tab owns the clock. Recording drives it directly
    // from tracking timestamps and must never be interrupted by a seek.
    function transport(s,d) {
        if(!s.quest || s.busy || s.samples || !panel.isPrevizTab()) return;
        const {start,end}=playbackRange(s);
        const current=panel.currentFrame||0;
        if(d.command==="toggle") {
            if(panel.isPlaying) panel.stop();
            else {
                if(current<start || current>=end) {
                    panel.direction=1;
                    panel.setFrame(start);
                }
                panel.play();
            }
        } else {
            let frame;
            switch(d.command) {
                case "start": frame=start;break;
                case "end": frame=end;break;
                case "prev": frame=current-1;break;
                case "next": frame=current+1;break;
                case "seek":
                    if(!Number.isSafeInteger(d.frame)) return;
                    frame=d.frame;break;
                default: return;
            }
            if(panel.isPlaying) panel.stop();
            panel.direction=1;
            panel.setFrame(Math.max(start,Math.min(end,frame)));
        }
        panel.playBtn.classList.toggle("playing",panel.isPlaying);
        timeline(s,true);
    }

    async function upload(s) {
        if(!s?.sceneSent || s.busy || s.samples || session!==s) return;
        s.busy=true;
        const ids=[];
        const check=()=>{
            if(session!==s || s.ws.readyState!==1 || scene()!==s.scene) throw Error("Session closed.");
        };
        function progress(label,value) {
            check();
            progressBar.hidden=false;
            progressBar.value=value;
            result.textContent=label+" · "+Math.round(value*100)+"%";
        }
        try {
            transfer.open=true;
            refresh();
            const shared=share.value!=="off";
            if(share.value!=="animated") {
                const thumbs=shared && +maps.value ? previewTextures(doc) : null;
                const meshes=shared ? scout(s.view,ids,thumbs) : [];
                send({type:"scene",shared,meshes,textures:thumbs?.textures});
                s.ids=ids;
                result.textContent=shared ? meshes.length+" mesh groups shared" : "Desktop feed only";
                return;
            }
            progress("Preparing scene",0);
            await new Promise(resolve=>setTimeout(resolve,0));check();
            const range={...playbackRange(s),fps:s.scene.fps};
            const {start}=range;
            const moveId=o=>{
                while(o && !o.userData.imageViewerItemId) o=o.parent;
                const item=s.view._entries.get(o?.userData.imageViewerItemId)?.item;
                if(!movable(item)) return -1;
                if(!ids.includes(item)) ids.push(item);
                return ids.indexOf(item);
            };
            const selection=scope.value==="selected" ? new Set(panel.previzSelectedIds()) : null;
            const options={range,textureSize:+maps.value,moveId,progress,selection,unlimited:bypass.checked};
            const packet=await questScene(s.view,doc,options);
            const scopeKey=selection ? JSON.stringify([...selection].sort()) : "all";
            packet.header.refit=scopeKey!==s.scopeKey;
            progress("Sending scene",0);
            const cache=await transferScene(packet,s.cache,msg=>{check();send(msg);},()=>s.ws.bufferedAmount,progress,options);
            progress("Waiting for Quest",1);
            await new Promise((resolve,reject)=>{
                s.finish=ok=>ok ? resolve() : reject(Error("Quest did not confirm. Update the scene to retry."));
                s.timeout=setTimeout(()=>s.finish(false),30000);
            });
            check();
            s.ids=ids;
            s.cache=cache;s.scopeKey=scopeKey;
            const n=packet.meshes.length;
            summary.textContent=n ? (range.end-start+1)+" frames" : "Monitor only";
            if(n) transfer.open=false;
            result.textContent=n ?
                n+(n===1?" mesh":" meshes")+" · "+(range.end-start+1)+" frames · "+packet.textures.length+" maps" :
                "No supported visible meshes. Using the desktop feed.";
            timeline(s,true);
        } catch(e) {
            if(session===s) {
                s.cache=null;transfer.open=true;
                result.textContent=e.message;
                send({type:"sceneError",message:e.message});
            }
        } finally {
            clearTimeout(s.timeout);
            s.finish=null;s.busy=false;
            if(session===s) {progressBar.hidden=true;refresh();sync();}
        }
    }

    function preview(s) {
        const canvas=doc.createElement("canvas");
        let last=0,busy=false;
        s.view._vcamDraw=()=>{
            const now=performance.now(), src=s.view.canvas;
            if(session===s) timeline(s);
            // Local XR renders directly from the current grip pose. For a streamed
            // monitor keep only one JPEG in flight until the headset decodes it.
            if (session!==s || scene()!==s.scene || busy || s.busy || s.localPreview ||
                now-last<(s.desktopPreview ? 33 : 100) || s.ws.bufferedAmount>150000 ||
                (s.inFlight!=null && now-s.inFlight<500) || !src.width || !src.height) return;
            const gateItem=s.entry || ratio.selectedIndex ? s.format : null;
            const frame=s.quest || ratio.selectedIndex ? viewfinderRect(s.view,gateItem) :
                {x:0,y:0,w:src.width,h:src.height,aspect:src.width/src.height};
            if (!frame) return;
            last=now; busy=true;
            const width=Math.min(s.quest ? 960 : 480,800*frame.aspect);
            canvas.width=Math.max(1,Math.round(width));
            canvas.height=Math.max(1,Math.round(width/frame.aspect));
            try {
                canvas.getContext("2d").drawImage(src,frame.x,frame.y,frame.w,frame.h,0,0,canvas.width,canvas.height);
                canvas.toBlob(blob=>{
                    busy=false;
                    if (session===s && scene()===s.scene && !s.localPreview && blob && s.ws.readyState===1) {
                        if (s.desktopPreview) s.inFlight=performance.now();
                        s.ws.send(blob);
                    }
                },"image/jpeg",.65);
            } catch (e) { stop("Viewfinder unavailable. "+e.message); }
        };
        s.view.requestRender();
    }
    async function changeCamera(s,command) {
        if(!s.quest || s.standby || s.busy || s.samples || s.switching) return;
        const choices=s.scene.items.filter(trackable);
        let item;
        if(command==="new") {
            if(!s.pose) return;
            item=makeTake(s.scene,s.format,[s.pose],0,
                {focusDistance:+focus.value,fStop:+aperture.value,previewEV:+ev.value},true);
            item.name=S.uniqueName(s.scene,"Camera");
            item.parent=s.mountId;
        } else {
            if(!choices.length || !["prev","next"].includes(command)) return;
            const i=choices.findIndex(cam=>cam.id===s.base.id);
            const next=command==="next" ? i+1 : (i<=0 ? choices.length : i)-1;
            item=choices[next%choices.length];
            if(item.id===s.base.id) return;
        }
        s.switching=true;
        try {
            panel.stop?.();
            if(command==="new") {
                panel.previzSnapshot("New Quest camera");
                s.scene.items.push(item);
                await panel.previzChanged({reload:true});
                if(session!==s || s.scene!==scene()) return;
                add(camera,"option",item.name).value=item.id;
            }
            restoreFreeView(s);
            s.view._vcamLens=null;
            s.pose=s.startCamera=null;
            s.last=undefined;
            s.switched=true;
            panel.previzLookThroughHere(item.id);
            s.cam=s.view.activeCameraObject();
            s.entry=s.view._entries.get(item.id);
            if(!s.entry || s.cam.userData.imageViewerItemId!==item.id)
                throw Error("Could not switch the active perspective camera.");
            s.item=s.base=item;
            camera.value=item.id;
            ratio.selectedIndex=film.selectedIndex=0;
            beginTracking(s);
            s.cameraVersion=(s.cameraVersion||0)+1;
            s.calibrate=true;
            lens();
            refresh();
        } catch(error) {
            if(session===s) stop(error.message);
        } finally {s.switching=false;}
    }
    function input(s,d) {
        if(s.switching && d.action!=="preview") return;
        const now=performance.now(), v=s.view;
        if (v._rendering || !panel.isPanelDocked("vcam") || s.cam!==v.activeCameraObject()) return stop("Camera changed");
        if (d.action==="scene") {
            if(s.busy || s.samples) return send({type:"sceneError",message:"Finish the current take or transfer first."});
            s.quest=s.sceneSent=true;
            void upload(s);
            return;
        }
        if(d.action==="sceneReady" || d.action==="sceneFailed") {
            s.finish?.(d.action==="sceneReady");
            return;
        }
        if(s.busy && ["record","still","move"].includes(d.action)) return;
        if (d.action==="preview" && (s.sceneSent || ["desktop","standby"].includes(d.mode))) {
            // A Quest can stream without ever requesting a model. Reset
            // tracking when switching between absolute and relative poses.
            if(s.samples) save(false);
            s.quest=true;
            s.standby=d.mode==="standby";
            if(s.standby) {
                restoreFreeView(s);
                if(v._vcamLens && s.entry) {
                    v._vcamLens=null;
                    v._applyLens(s.entry,v._renderGateFov(s.base));
                }
            }
            if(!s.standby) beginTracking(s);
            s.roomCamera=d.mode==="ar-local";
            s.desktopPreview=d.mode==="desktop";
            s.localPreview=!s.desktopPreview;
            s.pose=null;
            s.last=undefined;
            reset();
            status.textContent=s.standby ? "Quest · Choose a camera view" : "Quest · Waiting for camera";
            refresh();
            sync();
            s.inFlight=null;
            v.requestRender();
            return;
        }
        if (d.action==="camera") return void changeCamera(s,d.command);
        if (d.action==="transport") return transport(s,d);
        if (d.action==="tracking" && s.quest) {
            if(s.standby && Number.isInteger(d.mountIndex) && d.mountIndex>=0 && d.mountIndex<follow.options.length)
                follow.selectedIndex=d.mountIndex;
            if(speeds.includes(d.moveSpeed)) moveSpeed.value=d.moveSpeed;
            if(speeds.includes(d.turnSpeed)) turnSpeed.value=d.turnSpeed;
            return sync();
        }
        if (d.action==="format") {
            if(!s.quest || s.samples) return;
            for(const [key,select] of [["ratioIndex",ratio],["filmIndex",film]]) {
                const index=d[key];
                if(Number.isInteger(index) && index>=0 && index<select.options.length) select.selectedIndex=index;
            }
            return updateFormat();
        }
        for(const [key,field] of [["mm",focal],["focus",focus],["aperture",aperture],["ev",ev]]) {
            if (Number.isFinite(d[key])) field.value=Math.min(+field.max,Math.max(+field.min,d[key]));
        }
        if (s.standby) return;
        if (d.action==="decoded") {s.inFlight=null;return;}
        if (d.action==="recenter") return recenter();
        if (d.action==="rebase") return reset();
        if (d.action==="orient" && s.quest && !s.roomCamera) {
            s.tracker.recenter({orientationOnly:true});
            s.calibrate=true;
            return;
        }
        if (d.action==="record" && s.pose && now-(s.toggleTime??-Infinity)>350) {s.toggleTime=now; return toggle();}
        if (d.action==="still" && s.pose && !s.samples && now-(s.stillTime??-Infinity)>1000) {s.stillTime=now;return save(true);}
        if (d.action==="move" && !s.roomCamera && now-(s.moved??-Infinity)>150 && edit.checked && share.value!=="off" && !s.samples && Number.isInteger(d.id)) {
            const item=s.ids[d.id];
            if (movable(item) && s.scene.items.includes(item) &&
                Array.isArray(d.delta) && d.delta.length===3 && d.delta.every(n=>Number.isFinite(n)&&Math.abs(n)<1000)) {
                s.moved=now;
                panel.previzSnapshot("Quest move");
                item.position=item.position.map((x,i)=>x+d.delta[i]);panel.previzChanged();
            }
            return;
        }
        if (!validPose(d) || now-s.last<8) return;
        if(s.quest && (d.cameraVersion||0)!==(s.cameraVersion||0)) return;
        if (s.samples) {
            let frame=s.first+Math.floor((now-s.samples[0].time)*s.scene.fps/1000);
            if (s.loop && frame>s.loop.end) {
                const {start,end}=s.loop;
                frame=start+(frame-start)%(end-start+1);
            }
            s.recordFrame=frame; // The take can run past the current shot length.
            if (frame!==panel.currentFrame && frame<s.scene.length) panel.setFrame(frame);
        }
        const mount=s.mountId ? v._parentWorld({parent:s.mountId}) : null;
        if(s.mountId && !mount) return stop("Camera mount removed");
        const localFrame=s.roomCamera && s.localPreview;
        const smoothed=localFrame && !constrained(s) && d.filtered===true;
        const pose=s.tracker.sample(d,+scale.value,smoothed?0:+smooth.value,locks.map((l,i)=>l.checked || !(i<3?translation:rotation).checked),now-s.last||16,!!s.roomCamera,s.startMount);

        pose.time=now;

        if(horizon.checked) levelPose(v.libs.THREE,pose,mount,s.pose?.rotation);
        if (!s.pose) {s.pose=pose;refresh();}
        s.pose=pose;s.last=now;
        if (v.controls) v.controls.enabled=false;
        applyLivePose(s,mount);
        v.requestRender();
        // The headset must show the exact frame that produced the mount
        // transform, even if a newer clock message is already in transit.
        const mountFrame=mount ? v.sceneFrame : undefined;
        if(localFrame && constrained(s) && s.ws.bufferedAmount<4096) {
            send({type:"roomPose",mountFrame,p:s.cam.position.toArray(),q:s.cam.quaternion.toArray(),rawP:d.p,rawQ:d.q});
        }
        if (!s.roomCamera && (s.calibrate || (mount && s.sceneSent && share.value!=="off"))) {
            send({type:"origin",mountFrame,p:s.cam.position.toArray(),q:s.cam.quaternion.toArray(),raw:d.p,orientation:d.q});
            s.calibrate=false;
            if (s.centerRequested) {
                send({type:"centered"});
                s.centerRequested=false;
            }
        }
        if(s.samples) {
            const passes=splitPasses(s,pose);
            for (const pass of passes) storeTake(s,pass.samples,pass.first,false);
            if (passes.length) {
                s.pass+=passes.length;
                panel.previzChanged({reload:true});
            }
            s.samples.push(pose);
            if ((!s.loop || s.loop.end-s.first>=18000) && (now-s.samples[0].time)*s.scene.fps>=17999000) save(false);
        }
        status.textContent=s.samples ? "● Recording · "+(s.loop?"Pass "+s.pass+" · ":"")+((now-s.samples[0].time)/1000).toFixed(1)+" s" : "Tracking · "+(typeof d.source==="string"?d.source.slice(0,32):"Device");
    }
    function applyLivePose(s,mount) {
        const pose=s.pose;
        s.cam.position.fromArray(pose.position);
        s.cam.rotation.set(...pose.rotation.map(n=>n*Math.PI/180),"XYZ");
        if(mount) {
            s.cam.scale.set(1,1,1);
            s.cam.applyMatrix4(mount);
        }
        applyShotLens(s,pose);
        s.cam.updateMatrixWorld();
    }
    function applyShotLens(s,pose) {
        const [w,h]=S.cameraResolution(s.format);
        pose.fov=fovFromFocal(s.format,+focal.value,w/h);
        const v=s.view;
        if(s.entry) {
            v._vcamLens={camera:s.cam,fov:pose.fov,source:s.base,item:s.format};
            v._applyLens(s.entry,pose.fov);
        } else {
            // The free view fills its pane. Allow the same overscan as the
            // streamed crop when an explicit shot shape is selected.
            const pane=v._paneActiveBox() || {w:v.stage.clientWidth,h:v.stage.clientHeight};
            const gate=ratio.selectedIndex && pane.w && pane.h && v._paneGateRect(s.format,pane.w,pane.h);
            if(gate) s.freeViewFov??=s.cam.fov;
            else s.freeViewFov=null;
            s.cam.fov=gate ? 360/Math.PI*Math.atan(Math.tan(pose.fov*Math.PI/360)*pane.h/gate.h) : pose.fov;
            s.cam.updateProjectionMatrix();
        }
    }
    function toggle() {
        const s=session;
        if (!s?.pose || s.busy) return;
        if (s.samples) return save(false);
        panel.stop?.();
        s.first=Math.round(panel.currentFrame||0);
        s.loop=null;
        s.pass=1;
        if (panel.loopMode==="loop") {
            const {start,end}=playbackRange(s);
            s.loop={start,end};
            if (s.first<start || s.first>end) {
                s.first=start;
                panel.setFrame(start);
            }
        }
        s.recordFrame=s.first;
        s.samples=[{...s.pose,time:performance.now()}];
        refresh(); sync();
    }
    function save(stillFrame) {
        const s=session;
        if (!s?.pose || scene()!==s.scene) return;
        if (!stillFrame && !s.samples) return;
        storeTake(s,stillFrame?[s.pose]:s.samples,s.first,stillFrame);
        s.samples=null;
        panel.previzChanged({reload:true});
        refresh();sync();
    }
    function storeTake(s,samples,first,stillFrame) {
        const item=makeTake(s.scene,s.format,samples,first,
            {focusDistance:+focus.value,fStop:+aperture.value,previewEV:+ev.value},stillFrame,s.loop?.end);
        panel.previzSnapshot("Virtual camera");
        item.parent=s.mountId;
        s.scene.items.push(item);
        const end=item.tracks.position?.at(-1)?.f;
        if (end>=s.scene.length) {s.scene.length=end+1;s.scene.lengthSet=true;}
        button(takes,item.name,()=>{stop();camera.value=item.id;lens();panel.previzLookThroughHere(item.id);panel.previzSelect(item.id);});
        countTakes();takeBox.open=true;
    }
    panel._vcam={refresh,stop};
    refresh();
}
