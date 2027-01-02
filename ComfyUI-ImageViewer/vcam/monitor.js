// Both grips act as the ends of a rigid camera. Their line determines pan
// and roll. Calibrate each wrist separately: left/right joint axes can differ.
// Only the wrists control tilt after calibration, never the operator's gaze.
export function handCamera(T) {
    let neutral;
    return {
        reset() { neutral=null; },
        sample(left,right) {
            if (!left || !right) return null;
            const x=new T.Vector3().subVectors(right.position,left.position);
            if (x.length()<.08) return null;
            x.normalize();
            const grips=[left,right];
            if (!neutral) {
                const up=new T.Vector3(0,1,0).projectOnPlane(x);
                if (up.length()<.1) return null;
                up.normalize();
                neutral=grips.map(g=>up.clone().applyQuaternion(new T.Quaternion().copy(g.orientation).invert()));
            }
            const y=new T.Vector3();
            grips.forEach((g,i)=>y.add(neutral[i].clone().applyQuaternion(g.orientation)));
            y.projectOnPlane(x);
            if (y.length()<.1) return null;
            y.normalize();
            const z=new T.Vector3().crossVectors(x,y);
            return {
                position:new T.Vector3().copy(left.position).lerp(right.position,.5),
                orientation:new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z))
            };
        }
    };
}

export function placeMonitor(T, monitor, head, left, right, aspect, rig=null) {
    // Metres in XR reference space. Changing hand separation cannot zoom or
    // resize the screen. Moving it closer to the eyes still looks natural.
    const width=Math.min(.32,.55*aspect);
    monitor.scale.set(width,width/aspect,1);
    if (rig) {
        monitor.position.copy(rig.position);
        monitor.quaternion.copy(rig.orientation);
        return monitor.position.distanceTo(head.position)>.12;
    }
    // Head and single-grip modes keep the screen facing the operator.
    const eye=new T.Vector3().copy(head.position);
    const across=new T.Vector3();
    if (left && right) {
        monitor.position.copy(left.position).lerp(right.position,.5);
        across.subVectors(right.position,left.position);
    } else {
        const grip=left || right;
        if (!grip) return false;
        monitor.position.copy(grip.position).add(new T.Vector3(0,.15,0));
    }
    const normal=eye.sub(monitor.position);
    if (normal.length()<.15) return false;
    normal.normalize();
    const horizontal=new T.Vector3(1,0,0).applyQuaternion(head.orientation);
    if (across.projectOnPlane(normal).length()<.08) across.copy(horizontal).projectOnPlane(normal);
    if (across.lengthSq()<1e-6) return false;
    if (across.dot(horizontal)<0) across.negate();
    across.normalize();
    const up=new T.Vector3().crossVectors(normal,across);
    monitor.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(across,up,normal));
    return true;
}

const gateDistance=1.15;
const gateHeight=aspect=>Math.min(.56,.88/aspect);

// Physical gate size used for stereo optics and the projected outline.
export function placeFrame(frame,head,aspect,expanded) {
    const height=expanded ? Math.min(.91,1.48/aspect) : gateHeight(aspect);
    frame.scale.set(height*aspect,height,1);
    frame.quaternion.copy(head.orientation);
    frame.position.set(0,expanded?0:-.065,-gateDistance).applyQuaternion(frame.quaternion).add(head.position);
}

// Calibrate once at the operator's comfortable grip height. Measure
// displacement in metres instead of dividing by a short wrist-to-chest
// distance. Missing poses must not replace the neutral point.
export function aimBoundary(T,head,grips,neutral) {
    const eye=new T.Vector3().copy(head.position);
    const orientation=new T.Quaternion().copy(head.orientation);
    if(!grips.length) return {position:eye,orientation};
    if(grips.some(g=>!g)) return null;
    const target=new T.Vector3().copy(grips[0].position);
    const inverse=orientation.clone().invert();
    let roll=0;
    if(grips.length===2) {
        target.lerp(grips[1].position,.5);
        const across=new T.Vector3().subVectors(grips[1].position,grips[0].position).applyQuaternion(inverse);
        if(Math.hypot(across.x,across.y)<.08) return null;
        roll=Math.atan2(across.y,across.x);
    }
    target.sub(eye).applyQuaternion(inverse);
    if(target.z>=-.05) return null;
    if(!neutral.point) {
        neutral.point=target.clone();
        neutral.roll=roll;
    }
    target.sub(neutral.point);
    const forward=new T.Vector3(0,0,-1);
    target.set(T.MathUtils.clamp(target.x/.6,-.42,.42),
        T.MathUtils.clamp(target.y/.6,-.31,.31),-1).normalize();
    orientation.multiply(new T.Quaternion().setFromUnitVectors(forward,target))
        .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),roll-neutral.roll));
    return {position:eye,orientation};
}

// The frame is a rigid rectangle at a fixed depth in headset coordinates.
// Extract twist about the viewing axis separately so panning never skews
// the buttons. Focal length and film shift belong only to the scene pass.
export function projectBoundary(T,frame,head,shot,gate) {
    const q=new T.Quaternion().copy(head.orientation);
    const relative=q.clone().invert().multiply(new T.Quaternion().copy(shot.orientation));
    const centre=new T.Vector3(0,0,-1).applyQuaternion(relative);
    const distance=Math.max(.01,-centre.z);
    centre.set(
        T.MathUtils.clamp(centre.x/distance,-.42,.42)*gateDistance,
        T.MathUtils.clamp(centre.y/distance,-.31,.31)*gateDistance,0);
    // Offset only the guide and the projected image. Keep the saved camera
    // direction, recorded pose and both native eye transforms unchanged.
    centre.add(new T.Vector3().subVectors(gate.position,head.position).applyQuaternion(q.clone().invert()));
    const roll=2*Math.atan2(relative.z,relative.w);
    frame.matrixAutoUpdate=false;
    frame.matrix.makeRotationFromQuaternion(q).setPosition(head.position.x,head.position.y,head.position.z)
        .multiply(new T.Matrix4().makeRotationZ(roll).setPosition(centre)).scale(gate.scale);
    frame.matrixWorldNeedsUpdate=true;
    return {relative,centre,roll};
}

// Map the shot's four film rays to the rigid gate once, in head space.
// Both eyes look at this same projected scene through their native optics.
export function roomFilm(T,gate,settings,boundary) {
    const {mm,filmHeight,shift}=settings;
    const zoom=gate.scale.y/gateDistance*mm/filmHeight;
    const film=new T.Matrix4().set(
        zoom,0,shift[0]*gate.scale.x/gateDistance,0,
        0,zoom,shift[1]*gate.scale.y/gateDistance,0,
        0,0,1,0, 0,0,0,1);
    if(boundary) {
        const {relative,centre,roll}=boundary;
        film.premultiply(new T.Matrix4().makeRotationZ(roll));
        film.elements[8]-=centre.x/gateDistance;
        film.elements[9]-=centre.y/gateDistance;
        film.multiply(new T.Matrix4().makeRotationFromQuaternion(relative).transpose());
    }
    return {film,zoom};
}

// The outline and controls never depend on an image, shader or grip pose.
export function directorFrame(T) {
    const frame=new T.Object3D();
    const rim=new T.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
    const edge=()=>{
        const bar=new T.Mesh(new T.PlaneGeometry(1,1),rim);
        bar.renderOrder=9901;
        frame.add(bar);
        return bar;
    };
    const sides=[edge(),edge()], ends=[edge(),edge()];
    function updateRim(visible,recording,gate) {
        rim.visible=visible;
        rim.color.setHex(recording ? 0xff443b : 0xb9ffed);
        const x=.0065/gate.scale.x,y=.0065/gate.scale.y;
        for(let i=0;i<2;i++) {
            sides[i].scale.set(x,1,1);
            sides[i].position.x=(i-.5)*(1+x);
            ends[i].scale.set(1+2*x,y,1);
            ends[i].position.y=(i-.5)*(1+y);
        }
    }
    return {frame,updateRim};
}

// A full-field optical pass for each XR eye. The only image being processed
// is the placed geometry. Empty pixels must stay clear for the system room.
function roomMaterial(T,target,bounded) {
    return new T.ShaderMaterial({
        depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending,
        side:bounded ? T.BackSide : T.FrontSide,
        uniforms:{
            picture:{value:target.texture},depthMap:{value:target.depthTexture},
            gain:{value:1},nearFar:{value:new T.Vector2()},focusDistance:{value:1},
            blur:{value:new T.Vector2()}
        },
        vertexShader:`
            varying vec4 screen;
            void main(){
                screen=${bounded ? "projectionMatrix*modelViewMatrix*vec4(position,1.)" : "vec4(position.xy,0.,1.)"};
                gl_Position=screen;
            }`,
        fragmentShader:`
            varying vec4 screen;
            uniform sampler2D picture,depthMap;
            uniform float gain,focusDistance;
            uniform vec2 nearFar,blur;
            float distanceAt(vec2 uv) {
                float d=texture2D(depthMap,uv).r;
                return nearFar.x/mix(1.,nearFar.x/nearFar.y,d);
            }
            void main(){
                vec2 uvEye=.5+.5*screen.xy/screen.w;
                vec4 pixel=texture2D(picture,uvEye);
                if(pixel.a==0.) discard;
                if(blur.y>0.) {
                    float z=distanceAt(uvEye);
                    vec2 radius=min(vec2(.025),blur*abs(1.-focusDistance/z));
                    if(radius.y>.0004) {
                        vec2 dir=vec2(1.,0.);
                        float weight=1.;
                        for(int i=0;i<10;i++){
                            dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
                            vec2 p=uvEye+dir*radius*sqrt((float(i)+.5)/10.);
                            float w=smoothstep(.92,1.,distanceAt(p)/z);
                            pixel+=texture2D(picture,p)*w;
                            weight+=w;
                        }
                        pixel/=weight;
                    }
                }
                gl_FragColor=vec4(pixel.rgb*gain/max(pixel.a,.0001),pixel.a);
                #include <colorspace_fragment>
                gl_FragColor.rgb*=gl_FragColor.a;
            }`
    });
}

// Conjugate the shared film transform into each native eye's space. This
// preserves asymmetric frusta, canted displays and the measured eye poses.
// At wide angles, converge the excess disparity at the physical guide
// instead of spreading the virtual eyes farther apart than the user's IPD.
export function roomProjection(lens,view,settings,scale,eyeToHead,projection) {
    // A fitted model may be many orders of magnitude larger or smaller
    // than one metre. Use room distances for the native tabletop view.
    const near=projection ? settings.clip[0]*scale : .005;
    const far=projection ? settings.clip[1]*scale : 100;
    lens.near=near;
    lens.far=far;
    const p=lens.projectionMatrix.fromArray(view.projectionMatrix).elements;
    p[10]=-(far+near)/(far-near);
    p[14]=-2*far*near/(far-near);
    if(!projection) {
        lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
        return;
    }
    const {film,zoom}=projection;
    const headToEye=eyeToHead.clone().invert();
    const transform=film.clone();
    if(zoom<1) {
        // For depth d this gives disparity proportional to
        // zoom / d + (1 - zoom) / gateDistance, with no toe-in.
        for(let i=0;i<2;i++) {
            const delta=(1-zoom)*eyeToHead.elements[12+i];
            transform.elements[12+i]+=delta;
            for(let col=0;col<3;col++) transform.elements[4*col+i]+=delta*film.elements[4*col+2]/gateDistance;
        }
    }
    lens.projectionMatrix.multiply(headToEye).multiply(transform).multiply(eyeToHead);
    lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
}

export function roomLens(T,overlay,crop) {
    const lens=new T.PerspectiveCamera();
    const eyes=[];
    function makeEye(index) {
        const target=new T.WebGLRenderTarget(1,1);
        target.depthTexture=new T.DepthTexture(1,1);
        // The back faces cover the box silhouette once in each native eye.
        // Screen coordinates sample the lens image without stretching it across
        // the faces. Distant subjects remain visible through a small room box.
        const geometry=crop ? new T.BoxGeometry() : new T.PlaneGeometry(2,2);
        const surface=new T.Mesh(geometry,roomMaterial(T,target,!!crop));
        surface.layers.set(index+1);
        surface.frustumCulled=false;
        surface.renderOrder=-1;
        overlay.add(surface);
        return {target,surface};
    }
    return {
        draw(renderer,scene,head,settings,gate,scale,boundary,editing) {
            const previous=renderer.getRenderTarget(), xr=renderer.xr.enabled;
            const cameras=renderer.xr.getCamera().cameras;
            const views=head.views;
            // Only the explicit tabletop overview clips geometry at the six
            // faces. The camera view uses the same optics as full-scene AR.
            const tabletop=crop && !crop.cameraView;
            const projection=tabletop ? null : roomFilm(T,gate,settings,boundary);
            const planes=renderer.clippingPlanes;
            const worldToHead=new T.Matrix4().makeRotationFromQuaternion(
                new T.Quaternion().copy(head.transform.orientation)).setPosition(
                    head.transform.position.x,head.transform.position.y,head.transform.position.z).invert();
            try {
                renderer.xr.enabled=false;
                if(tabletop) renderer.clippingPlanes=crop.planes;
                for(const {surface} of eyes) surface.visible=false;
                for(let i=0;i<views.length;i++) {
                    const {target,surface}=eyes[i] ??= makeEye(i);
                    surface.visible=true;
                    if(crop) {
                        surface.position.copy(crop.guide.position);
                        surface.quaternion.copy(crop.guide.quaternion);
                        surface.scale.copy(crop.guide.scale);
                    }
                    const viewport=cameras[i].viewport;
                    const factor=Math.min(1,1280/Math.max(viewport.z,viewport.w));
                    target.setSize(Math.round(viewport.z*factor),Math.round(viewport.w*factor));
                    const view=views[i];
                    lens.matrix.fromArray(view.transform.matrix).decompose(lens.position,lens.quaternion,lens.scale);
                    const eyeToHead=new T.Matrix4().multiplyMatrices(worldToHead,lens.matrix);
                    roomProjection(lens,view,settings,scale,eyeToHead,projection);
                    const {mm,filmHeight,focus,aperture,ev=0}=settings;
                    const u=surface.material.uniforms;
                    u.gain.value=2**ev*(editing ? .14 : 1);
                    u.nearFar.value.set(lens.near/scale,lens.far/scale);
                    u.focusDistance.value=focus || 1;
                    // Convert the thin-lens circle of confusion from a fraction
                    // of the gate to a fraction of this eye's full field.
                    const k=focus>0 && aperture>0 ?
                        mm*mm/(2*filmHeight*aperture*Math.max(1,focus*1000-mm)) : 0;
                    const p=view.projectionMatrix;
                    u.blur.value.set(p[0],p[5]).multiplyScalar(k*gate.scale.y/(2*gateDistance));
                    renderer.setRenderTarget(target);
                    renderer.render(scene,lens);
                }
            } finally {
                renderer.clippingPlanes=planes;
                renderer.setRenderTarget(previous);
                renderer.xr.enabled=xr;
            }
        },
        dispose(){ for(const {target} of eyes) target.dispose(); }
    };
}

// The scene has already been transformed into tracking space, including
// locomotion. Use the raw grip pose here, without adding the offset twice.
export function localViewfinder(T) {
    const target=new T.WebGLRenderTarget(640,360);
    const lens=new T.PerspectiveCamera();
    return {
        texture:target.texture,
        dispose:()=>target.dispose(),
        draw(renderer,scene,monitor,beam,pose,settings) {
            const {aspect,filmHeight,mm,shift,scale,clip}=settings;
            const w=Math.min(640,480*aspect);
            target.setSize(Math.max(1,Math.round(w)),Math.max(1,Math.round(w/aspect)));
            lens.position.copy(pose.position);
            lens.quaternion.copy(pose.orientation);
            lens.aspect=aspect;
            lens.fov=2*Math.atan(filmHeight/(2*mm))*180/Math.PI;
            lens.near=clip[0]/scale;
            lens.far=clip[1]/scale;
            lens.updateProjectionMatrix();
            lens.projectionMatrix.elements[8]+=2*shift[0];
            lens.projectionMatrix.elements[9]+=2*shift[1];
            lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
            // XR owns the framebuffer. Restore it (not the canvas) and never
            // sample our own render target through the monitor or its HUD.
            const prev=renderer.getRenderTarget(), xr=renderer.xr.enabled;
            const screen=monitor.visible, pointer=beam.visible;
            try {
                renderer.xr.enabled=false;
                monitor.visible=beam.visible=false;
                renderer.setRenderTarget(target);
                renderer.render(scene,lens);
            } finally {
                renderer.setRenderTarget(prev);
                renderer.xr.enabled=xr;
                monitor.visible=screen;
                beam.visible=pointer;
            }
        }
    };
}

const cameraFields=[
    {key:"mm",label:"Focal length",min:5,max:500,step:1},
    {key:"focus",label:"Focus",min:.01,max:10000,step:.1},
    {key:"aperture",label:"F-stop",min:0,max:64,step:.1},
    {key:"ev",label:"Exposure",min:-6,max:6,step:.1},
    {key:"ratioIndex",label:"Aspect ratio",options:"ratios"},
    {key:"filmIndex",label:"Film back",options:"films"},
    {key:"moveSpeed",label:"Move speed",options:"speeds"},
    {key:"turnSpeed",label:"Turn speed",options:"speeds"}
];

export function adjustControl(index,dir,state,held=0) {
    const {key,min,max,step,options}=cameraFields[index];
    const current=state[key];
    if(!Number.isFinite(current)) return;
    if(options) {
        const choices=state[options];
        if(!choices?.length || held) return;
        if(options==="speeds") {
            const value=choices[choices.indexOf(current)+dir];
            if(value!=null) return {action:"tracking",[key]:value};
        } else if(!state.recording) {
            return {action:"format",[key]:(current+dir+choices.length)%choices.length};
        }
        return;
    }
    const delta=held<1200 ? step : Math.max(step*5,Math.round(current*.05));
    const value=Math.min(max,Math.max(min,+(current+dir*delta).toFixed(2)));
    if(value!==current) return {[key]:value};
}

// Each row has two independent targets per field. Repeats stop as soon
// as the ray leaves the pressed button, even if the trigger is still down.
export function createLensHud(T,setup,send,crop) {
    const canvas=document.createElement("canvas");
    const cameraTools=[["prev","‹ Camera"],["next","Camera ›"],["new","+ New"],["calibrate","Calibrate"]];
    const cropTools=[["recenterBox","Recenter"],["reset","Reset box"],["refit","Fit scene"],["cameraView","Camera view"]];
    const tabs=crop ? ["Camera","Boundary"] : ["Camera"];
    let boundary=false;
    const fields=()=>boundary ? crop.fields : cameraFields;
    const tools=()=>boundary ? cropTools : cameraTools;
    const header=80;
    canvas.width=960;canvas.height=header+440;
    const ctx=canvas.getContext("2d"), texture=new T.CanvasTexture(canvas);
    texture.colorSpace=T.SRGBColorSpace;
    texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;
    const strip=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
        map:texture,transparent:true,toneMapped:false,depthWrite:false,depthTest:false
    }));
    strip.renderOrder=9905;
    strip.scale.set(.96,.52,1);
    strip.visible=false;
    setup.add(strip);
    const ray=new T.Raycaster(), aim=new T.Vector3(), hits=new Map();
    let last,state,held,now;
    function available(command) {
        if(command==="reset" || command==="calibrate") return true;
        if(command==="cameraView") return !state.recording && !!state.startCamera;
        if(command==="refit" || command==="recenterBox") return !state.recording;
        return !state.recording && (command==="new" ? state.canCreate : state.cameraCount>0);
    }
    function change(hit,elapsed=0) {
        if(boundary) return crop.adjust(hit.index,hit.dir,elapsed,true);
        const msg=adjustControl(hit.index,hit.dir,state,elapsed);
        if(!msg) return;
        send(msg);
        if(!msg.action) Object.assign(state,msg);
    }
    function press(input) {
        const hit=hits.get(input);
        if(!hit || !strip.visible) return false;
        held=null;
        if(hit.tab!=null) {
            hits.clear();
            if(hit.tab===-1) send({action:"done"});
            else boundary=hit.tab===1;
        } else if(hit.tool!=null) {
            const [command]=tools()[hit.tool];
            if(!available(command)) return true;
            if(command==="reset") crop.reset();
            else if(boundary || command==="calibrate") send({action:command});
            else send({action:"camera",command});
        } else if(hit.dir) {
            change(hit);
            if(!fields()[hit.index].options) held={input,hit,start:now,next:now+380};
        }
        return true;
    }
    function release(input) {
        if(held?.input===input) held=null;
    }
    function update(inputs,xrFrame,space,time,settings,enabled,message="") {
        hits.clear();
        state=settings;now=time;
        strip.visible=enabled && setup.visible;
        if(!strip.visible) {held=null;boundary=false;return;}
        const toolWidth=canvas.width/tools().length;
        strip.updateWorldMatrix(true,false);
        for(const input of inputs) {
            const pose=input.targetRaySpace && xrFrame.getPose(input.targetRaySpace,space);
            if(!pose) continue;
            ray.set(pose.transform.position,aim.set(0,0,-1).applyQuaternion(pose.transform.orientation));
            const uv=ray.intersectObject(strip,false)[0]?.uv;
            if(!uv) continue;
            const x=Math.min(959,Math.round(uv.x*960)),y=Math.min(canvas.height-1,Math.round((1-uv.y)*canvas.height));
            if(y<header) {
                const tab=x>=780 ? -1 : x<240*tabs.length ? Math.floor(x/240) : undefined;
                hits.set(input,{x,y,tab});
                continue;
            }
            if(y>=header+352) {
                hits.set(input,{x,y,tool:Math.floor(x/toolWidth)});
                continue;
            }
            const index=Math.floor((y-header)/88)*2+Math.floor(x/480);
            hits.set(input,{x,y,index,dir:x%480<98?-1:x%480>=382?1:0});
        }
        if(held) {
            const hit=hits.get(held.input);
            if(!hit || hit.index!==held.hit.index || hit.dir!==held.hit.dir) held=null;
            else if(now>=held.next) {change(hit,now-held.start);held.next=now+90;}
        }
        const {mm,focus,aperture,ev=0,ratios,films,ratioIndex,filmIndex,moveSpeed=1,turnSpeed=1}=state;
        const values=boundary ? crop.labels() : [mm+" mm",String(focus),aperture?"ƒ/"+aperture:"Off",(ev>0?"+":"")+ev+" EV",
            ratios?.[ratioIndex] || "Camera",films?.[filmIndex] || "Camera",moveSpeed+"×",turnSpeed+"×"];
        const points=[...hits.values()];
        const key=[boundary,message,...values,state.recording,state.cameraCount,state.canCreate,!!state.startCamera,...points.flatMap(p=>[p.x,p.y])].join("/");
        if(key===last) return;
        last=key;
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.textAlign="center";ctx.textBaseline="middle";
        function box(x,y,w,h,color) {
            ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,13);ctx.fill();
        }
        function tabButton(label,i) {
            const x=i<0?780:240*i, width=i<0?180:240;
            const hot=points.some(p=>p.tab===i), active=i===Number(boundary);
            box(x+3,3,width-6,74,hot?"#267769":active?"#83f0d7":"#102532");
            ctx.fillStyle=active && !hot?"#082720":"#eff6fa";
            ctx.font="600 31px system-ui";ctx.fillText(label,x+width/2,40);
        }
        tabs.forEach(tabButton);
        tabButton("Done",-1);
        const start=tabs.length*240;
        box(start+3,3,774-start,74,"#09141ef7");
        ctx.fillStyle=state.recording?"#ff7870":"#aec3ce";
        ctx.font="600 25px system-ui";
        ctx.fillText(message || (state.recording?"● REC":"Quest setup"),(780+start)/2,40,750-start);
        fields().forEach(({label,options},i)=>{
            const x=480*(i%2),y=header+88*Math.floor(i/2);
            const locked=state.recording && (options==="ratios" || options==="films");
            box(x+3,y+3,474,82,"#09141ef7");
            ctx.fillStyle=locked?"#8e9ba8":"#aec3ce";
            ctx.font="600 23px system-ui";ctx.fillText(label,x+240,y+24);
            ctx.font="600 34px system-ui";ctx.fillStyle=locked?"#95a6b0":"#f2f7fa";
            ctx.fillText(values[i],x+240,y+58,276);
            for(const dir of [-1,1]) {
                const mid=x+240+dir*190;
                const disabled=boundary ? !crop.adjust(i,dir) : !adjustControl(i,dir,state);
                const hot=!disabled && points.some(p=>p.index===i && p.dir===dir);
                box(mid-41,y+8,82,72,hot?"#83f0d7":"#213541");
                ctx.fillStyle=disabled?"#768490":hot?"#082720":"#83f0d7";
                ctx.font="500 46px system-ui";ctx.fillText(dir<0?"−":"+",mid,y+42);
            }
        });
        tools().forEach(([command,label],i)=>{
            const enabled=available(command);
            const hot=enabled && points.some(p=>p.tool===i);
            box(toolWidth*i+3,header+355,toolWidth-6,82,hot?"#267769":"#102532f7");
            ctx.fillStyle=enabled?"#83f0d7":"#768490";
            ctx.font="600 31px system-ui";
            ctx.fillText(label,toolWidth*(i+.5),header+396,toolWidth-22);
        });
        for(const {x,y} of points) {
            ctx.fillStyle="#83f0d7";ctx.strokeStyle="#062727";ctx.lineWidth=3;
            ctx.beginPath();ctx.arc(x,y,9,0,2*Math.PI);ctx.fill();ctx.stroke();
        }
        texture.needsUpdate=true;
    }
    return {update,press,release,dispose:()=>texture.dispose()};
}

export function scoutTexture(T,snapshot) {
    const texture=new T.TextureLoader().load(snapshot.data);
    texture.colorSpace=snapshot.colorSpace;
    texture.flipY=snapshot.flipY;
    texture.wrapS=snapshot.wrapS;
    texture.wrapT=snapshot.wrapT;
    texture.matrixAutoUpdate=false;
    texture.matrix.fromArray(snapshot.matrix);
    return texture;
}

export function scoutObject(T,obj,textures) {
    const g=new T.BufferGeometry();
    function attribute(name,data,Type,size,normalized=false) {
        const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
        g.setAttribute(name,new T.BufferAttribute(new Type(bytes.buffer),size,normalized));
    }
    if (obj.position) attribute("position",obj.position,Float32Array,3);
    else g.setAttribute("position",new T.Float32BufferAttribute(obj.v,3));
    if (obj.normal) attribute("normal",obj.normal,Int8Array,3,true);
    else g.computeVertexNormals();
    if (obj.uv) attribute("uv",obj.uv,Float32Array,2);
    if (obj.colors) attribute("color",obj.colors,Uint8Array,3,true);
    // Keep a diffuse contribution on metals without a desktop environment map.
    const material=new T.MeshStandardMaterial({color:obj.color,side:T.DoubleSide,
        map:textures[obj.texture] || null,vertexColors:!!obj.colors,
        roughness:obj.roughness??1,metalness:Math.min(.8,obj.metalness??0),
        emissive:obj.emissive??0,emissiveIntensity:obj.emissiveIntensity??1,
        opacity:obj.opacity??1,transparent:!!obj.transparent,alphaTest:obj.alphaTest??0});
    const mesh=new T.Mesh(g,material);
    mesh.userData.id=obj.id;
    return mesh;
}
