// A headset-only transport. The host owns playback, including the in/out
// range, looping and speed. Only scrub feedback is predicted locally.
// Both AR strips are children of the projected outline. Its matrix already
// includes perspective, lens shift and roll. Size the text in metres.
function attachStrip(mesh,gate,width,aspect,side) {
    mesh.scale.set(width/gate.scale.x,width/aspect/gate.scale.y,1);
    mesh.position.y=side*(.5+.018/gate.scale.y+mesh.scale.y/2);
    mesh.updateWorldMatrix(true,false);
}

// Keep camera identification visible during takes, outside the picture.
export function cameraCaption(T,frame,ar) {
    const canvas=document.createElement("canvas");
    canvas.width=768;canvas.height=56;
    const ctx=canvas.getContext("2d"),texture=new T.CanvasTexture(canvas);
    texture.colorSpace=T.SRGBColorSpace;
    texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;
    const mesh=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
        map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false
    }));
    mesh.renderOrder=9904;
    frame.add(mesh);
    let last;
    function update(gate,clock) {
        mesh.visible=!!clock.timecode;
        if(!mesh.visible) return;
        const width=ar ? .64 : .32;
        mesh.scale.set(width/gate.scale.x,width*56/768/gate.scale.y,1);
        mesh.position.y=.5+(ar ? .115 : .01)/gate.scale.y+mesh.scale.y/2;
        const key=clock.camera+"/"+clock.timecode;
        if(key===last) return;
        last=key;
        ctx.clearRect(0,0,768,56);
        ctx.fillStyle="#09141eeb";ctx.beginPath();ctx.roundRect(0,0,768,56,14);ctx.fill();
        ctx.fillStyle="#eff6fa";ctx.font="600 31px system-ui";ctx.textAlign="left";
        let name=clock.camera||"Free view";
        if(ctx.measureText(name).width>474) {
            while(name.length && ctx.measureText(name+"…").width>474) name=name.slice(0,-1);
            name+="…";
        }
        ctx.fillText(name,20,39);
        ctx.fillStyle="#83f0d7";ctx.textAlign="right";ctx.font="600 32px monospace";
        ctx.fillText(clock.timecode,748,39,241);
        texture.needsUpdate=true;
    }
    return {update,dispose:()=>texture.dispose()};
}

export function cameraButtons(T,frame,actions) {
    const canvas=document.createElement("canvas");
    canvas.width=768;canvas.height=88;
    const ctx=canvas.getContext("2d"), texture=new T.CanvasTexture(canvas);
    texture.colorSpace=T.SRGBColorSpace;
    texture.generateMipmaps=false;
    texture.minFilter=T.LinearFilter;
    const mesh=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
        map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false
    }));
    frame.add(mesh);
    mesh.renderOrder=10000;
    const ray=new T.Raycaster(), aim=new T.Vector3(), hits=new Map();
    const commands=["record","lens","frame"];
    let previous;
    function update(gate,inputs,xrFrame,space,recording,outline,enabled) {
        attachStrip(mesh,gate,.76,768/88,1);
        hits.clear();
        for(const input of inputs) {
            const pose=input.targetRaySpace && xrFrame.getPose(input.targetRaySpace,space);
            if(!pose) continue;
            ray.set(pose.transform.position,aim.set(0,0,-1).applyQuaternion(pose.transform.orientation));
            const uv=ray.intersectObject(mesh,false)[0]?.uv;
            if(uv) hits.set(input,{x:Math.round(uv.x*768),y:Math.round((1-uv.y)*88),i:Math.min(2,Math.floor(uv.x*3))});
        }
        const points=[...hits.values()];
        const key=[recording,outline,enabled,...points.flatMap(p=>[p.x,p.y])].join("/");
        if(key===previous) return;
        previous=key;
        ctx.clearRect(0,0,768,88);
        ctx.font="600 32px system-ui";ctx.textAlign="center";ctx.textBaseline="middle";
        const labels=[recording?"STOP":"REC","Controls",outline?"Hide frame":"Show frame"];
        labels.forEach((text,i)=>{
            const x=i*256, hot=points.some(p=>p.i===i);
            ctx.fillStyle=hot?"#267769":i===0 && recording?"#be302e":"#111a24f5";
            ctx.beginPath();ctx.roundRect(x+4,0,248,88,18);ctx.fill();
            ctx.fillStyle=i===0 && !enabled?"#94a2af":"#f2f7fa";
            ctx.fillText(text,x+(i===0?148:128),44);
            if(i===0) {
                if(recording) ctx.fillRect(54,31,26,26);
                else {
                    ctx.fillStyle=enabled?"#ff554e":"#875355";
                    ctx.beginPath();ctx.arc(76,44,14,0,2*Math.PI);ctx.fill();
                }
            }
        });
        for(const {x,y} of points) {
            ctx.fillStyle="#83f0d7";ctx.strokeStyle="#062727";ctx.lineWidth=3;
            ctx.beginPath();ctx.arc(x,y,9,0,2*Math.PI);ctx.fill();ctx.stroke();
        }
        texture.needsUpdate=true;
    }
    function press(input) {
        const hit=hits.get(input);
        if(!hit) return false;
        actions[commands[hit.i]]();
        return true;
    }
    return {update,press,targeted:input=>hits.has(input),dispose:()=>texture.dispose()};
}

export function timelineHud(T,send,gate) {
    const canvas=document.createElement("canvas");
    const ctx=canvas.getContext("2d");
    const texture=new T.CanvasTexture(canvas);
    texture.colorSpace=T.SRGBColorSpace;
    texture.generateMipmaps=false;
    texture.minFilter=T.LinearFilter;
    const mesh=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
        map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false
    }));
    mesh.renderOrder=10000;
    mesh.visible=false;
    const ray=new T.Raycaster(), aim=new T.Vector3();
    const shortcuts=new Map(), hits=new Map();
    const buttons=["start","prev","toggle","next","end"];
    let open=false, clock, drag, pending, lastSeek, lastSent, previous;
    let anchored=false, hasRange=false;
    const forward=new T.Vector3(), bearing=new T.Vector3();
    const command=(command,frame)=>send({action:"transport",command,frame});
    const mint="#83f0d7";
    // Keep the tab clear of the monitor. Aim with either target ray, including
    // the wrist-independent pointing ray supplied by Quest hand tracking.
    function locate(input,frame,space) {
        if(!input.targetRaySpace) return;
        const transform=frame.getPose(input.targetRaySpace,space)?.transform;
        if(!transform) return;
        ray.set(transform.position,aim.set(0,0,-1).applyQuaternion(transform.orientation));
        const hit=ray.intersectObject(mesh,false)[0];
        if(!hit) return;
        const x=hit.uv.x*canvas.width,y=(1-hit.uv.y)*canvas.height;
        if(!open) return {x,y,id:"open"};
        const id=y<65 ? (x>646?"close":null) : y<132 ? "seek" :
            buttons[Math.floor(x/154)];
        return {x,y,id};
    }
    function seek(x,t,flush=false) {
        const f=Math.max(0,Math.min(1,(x-38)/692));
        pending=Math.round(clock.start+f*(clock.end-clock.start));
        if(pending!==lastSeek && (flush || t-lastSent>=50)) {
            command("seek",pending);
            lastSeek=pending;lastSent=t;
        }
    }
    function press(input) {
        if(!mesh.visible) return false;
        const hit=hits.get(input);
        // Consume misses while expanded so aiming near the strip never
        // records, recentres, or starts moving the room model.
        if(!hit || drag) return !!drag || (open && !gate);
        if(hasRange && (hit.id==="open" || hit.id==="close")) {
            open=!open;
            anchored=false;
            hits.clear();
        } else if(hit.id==="seek") {
            drag=input;
            lastSeek=undefined;
            seek(hit.x,performance.now(),true);
        } else if(hit.id) command(hit.id);
        return true;
    }
    function release(input) {
        if(input!==drag) return;
        if(pending!==lastSeek) command("seek",pending);
        drag=pending=undefined;
    }
    function draw() {
        const f=pending??clock.frame;
        const points=Array.from(hits.values());
        const hot=id=>points.some(p=>p.id===id);
        const key=[open,f,clock.start,clock.end,clock.playing,...points.flatMap(p=>[Math.round(p.x),Math.round(p.y)])].join("/");
        if(key===previous) return;
        previous=key;
        const w=canvas.width,h=canvas.height;
        ctx.clearRect(0,0,w,h);
        function box(x,y,width,height,r,color) {
            ctx.fillStyle=color;
            ctx.beginPath();ctx.roundRect(x,y,width,height,r);ctx.fill();
        }
        function text(label,x,y,color="#eef4fa",size=29) {
            ctx.font="600 "+size+"px system-ui";ctx.fillStyle=color;
            ctx.textAlign="center";ctx.textBaseline="middle";
            ctx.fillText(label,x,y);
        }
        box(0,0,open?w:316,h,22,hot("open")?"#22564f":"#111a24f5");
        if(!open) {
            text(hasRange?"Timeline":"Waiting for timeline",hasRange?86:158,44,mint,hasRange?29:25);
            if(hasRange && clock.playing) {
                ctx.fillStyle=mint;
                ctx.beginPath();ctx.moveTo(170,33);ctx.lineTo(188,44);ctx.lineTo(170,55);ctx.fill();
            }
            if(hasRange) text(f,clock.playing?246:233,44);
        } else {
            text("Timeline",90,37,mint);
            text(clock.start+"   /   "+f+"   /   "+clock.end,384,37);
            text("Hide",703,37,hot("close")?mint:"#d4dee8");
            const progress=Math.max(0,Math.min(1,(f-clock.start)/Math.max(1,clock.end-clock.start)));
            const width=692*progress;
            box(38,89,692,12,6,"#485563");
            if(width) box(38,89,width,12,6,mint);
            box(26+width,75,24,40,9,"#fff");
            const labels=["Start","−1",clock.playing?"Pause":"Play","+1","End"];
            buttons.forEach((id,i)=>{
                const x=i*154;
                box(x+9,133,134,64,13,hot(id)?"#267769":id==="toggle"?"#22564f":"#263440");
                text(labels[i],x+76,165);
            });
        }
        for(const {x,y} of points) {
            box(x-11,y-11,22,22,11,"#062727");
            box(x-8,y-8,16,16,8,mint);
        }
        texture.needsUpdate=true;
    }
    function update(head,inputs,frame,space,state,locked) {
        clock=state;
        hits.clear();
        hasRange=Number.isInteger(clock.start) && Number.isInteger(clock.end);
        mesh.visible=!locked && hasRange;
        if(!mesh.visible || (!hasRange && open)) { open=anchored=false;drag=pending=undefined; }
        // A/B belong to camera controls. Stick clicks play or rewind. Geometry
        // and playback remain independent of the current lens setting.
        for(const input of shortcuts.keys()) if(!inputs.includes(input)) shortcuts.delete(input);
        for(const input of inputs) {
            const pad=input.gamepad;
            if(pad?.mapping!=="xr-standard" || input.hand || !["right","left"].includes(input.handedness)) continue;
            const right=input.handedness==="right";
            const mask=(pad.buttons[3]?.pressed?4:0) | (right ? 0 :
                (pad.buttons[4]?.pressed?1:0)|(pad.buttons[5]?.pressed?2:0));
            const down=mask & ~(shortcuts.get(input)||0);
            shortcuts.set(input,mask);
            if(!mesh.visible || !hasRange || drag || !down) continue;
            command(down&4 ? (right?"toggle":"start") : (down&1?"prev":"next"));
        }
        if(!mesh.visible) return;
        const width=open?768:316,height=open?208:88;
        if(canvas.width!==width) {
            // Three.js textures cannot be resized after upload without disposal.
            texture.dispose();
            canvas.width=width;canvas.height=height;
            previous=null;
        }
        // Sit just above the shot, then open at eye level. Keep both layouts
        // still for small head movements so you can look at each end
        // without chasing it. Bring them back if you walk away or turn around.
        if(gate) attachStrip(mesh,gate,open ? .76 : .36,width/height,-1);
        else {
            mesh.scale.set(width*.00115,height*.00115,1);
            forward.set(0,0,-1).applyQuaternion(head.orientation);
            bearing.subVectors(mesh.position,head.position);
            if(!anchored || bearing.length()<.75 || bearing.length()>1.65 ||
                bearing.normalize().dot(forward)<(open ? .9 : .95)) {
                mesh.quaternion.copy(head.orientation);
                mesh.position.set(0,open?0:.26,-1.2).applyQuaternion(mesh.quaternion).add(head.position);
                anchored=true;
            }
            mesh.updateMatrixWorld(true);
        }
        for(const input of inputs) {
            const hit=locate(input,frame,space);
            if(hit) hits.set(input,hit);
        }
        if(drag && !inputs.includes(drag)) release(drag);
        if(drag && hits.has(drag)) seek(hits.get(drag).x,performance.now());
        draw();
    }
    return {mesh,update,press,release,targeted:input=>!!drag || hits.has(input),dispose:()=>texture.dispose()};
}
