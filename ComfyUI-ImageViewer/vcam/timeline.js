// A headset-only transport. The host owns playback, including the in/out
// range, looping and speed. Only scrub feedback is predicted locally.
export function timelineHud(T,send,switchMode) {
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
    let open=false, clock, drag, pending, lastSeek, lastSent, previous, filming;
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
        if(!open) return {x,y,id:switchMode && x>=316 ? "mode" : "open"};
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
        if(!hit || drag) return open;
        if(hit.id==="mode") {
            switchMode();
            hits.clear();
        } else if(hasRange && (hit.id==="open" || hit.id==="close")) {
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
        const key=[open,filming,f,clock.start,clock.end,clock.playing,...points.flatMap(p=>[Math.round(p.x),Math.round(p.y)])].join("/");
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
            if(switchMode) {
                box(324,0,188,h,22,hot("mode")?"#267769":"#153c3bf5");
                text(filming?"Place":"Camera",418,44,mint);
            }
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
    function update(head,inputs,frame,space,state,locked,cameraActive=false) {
        filming=cameraActive;
        clock=state;
        hits.clear();
        hasRange=Number.isInteger(clock.start) && Number.isInteger(clock.end);
        mesh.visible=!locked && (hasRange || !!switchMode);
        if(!mesh.visible || (!hasRange && open)) { open=anchored=false;drag=pending=undefined; }
        // xr-standard buttons 4/5 correspond to A/B on the right, X/Y on the left.
        for(const input of shortcuts.keys()) if(!inputs.includes(input)) shortcuts.delete(input);
        for(const input of inputs) {
            const pad=input.gamepad;
            if(pad?.mapping!=="xr-standard" || input.hand || !["right","left"].includes(input.handedness)) continue;
            const mask=(pad.buttons[4]?.pressed?1:0)|(pad.buttons[5]?.pressed?2:0);
            const down=mask & ~(shortcuts.get(input)||0);
            shortcuts.set(input,mask);
            if(!mesh.visible || !hasRange || drag || !down) continue;
            const right=input.handedness==="right";
            command(down&1 ? (right?"toggle":"prev") : (right?"start":"next"));
        }
        if(!mesh.visible) return;
        const width=open?768:switchMode?512:316,height=open?208:88;
        if(canvas.width!==width) {
            // Three.js textures cannot be resized after upload without disposal.
            texture.dispose();
            canvas.width=width;canvas.height=height;
            previous=null;
        }
        // Sit just above the shot, then open at eye level. Keep both layouts
        // still for small head movements so you can look at each end
        // without chasing it. Bring them back if you walk away or turn around.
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
        for(const input of inputs) {
            const hit=locate(input,frame,space);
            if(hit) hits.set(input,hit);
        }
        if(drag && !inputs.includes(drag)) release(drag);
        if(drag && hits.has(drag)) seek(hits.get(drag).x,performance.now());
        draw();
    }
    return {mesh,update,press,release,dispose:()=>texture.dispose()};
}
