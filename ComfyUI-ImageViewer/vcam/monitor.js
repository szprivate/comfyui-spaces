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

// Keep the gate and controls in view even with both controllers at waist
// height. The tracked transform belongs only to the taking camera.
export function placeFrame(frame,head,aspect,expanded) {
    const wide=expanded ? 1.48 : .76, tall=expanded ? .91 : .48;
    const width=Math.min(wide,tall*aspect);
    frame.scale.set(width,width/aspect,1);
    frame.quaternion.copy(head.orientation);
    frame.position.set(0,expanded?0:-.065,-1.15).applyQuaternion(frame.quaternion).add(head.position);
}

// The outline and controls never depend on an image, shader or grip pose.
export function directorFrame(T,picture) {
    const frame=new T.Object3D();
    frame.add(picture);
    const rim=new T.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
    const edge=()=>{
        const bar=new T.Mesh(new T.PlaneGeometry(1,1),rim);
        bar.renderOrder=9901;
        frame.add(bar);
        return bar;
    };
    const sides=[edge(),edge()], ends=[edge(),edge()];
    function updateRim(recording) {
        rim.color.setHex(recording ? 0xff443b : 0xb9ffed);
        const x=.003/frame.scale.x,y=.003/frame.scale.y;
        for(let i=0;i<2;i++) {
            sides[i].scale.set(x,1,1);
            sides[i].position.x=(i-.5)*(1+x);
            ends[i].scale.set(1+2*x,y,1);
            ends[i].position.y=(i-.5)*(1+y);
        }
    }
    return {frame,updateRim};
}

// The room stays in stereo. Only the film gate samples the camera texture.
// Reconstruct distance from the local depth attachment in *scene* units
// (clip planes and focus are all scaled equally by the placement transform).
export function directorMaterial(T,picture,depth) {
    return new T.ShaderMaterial({
        transparent:true,depthTest:false,depthWrite:false,toneMapped:false,
        uniforms:{
            picture:{value:picture},depthMap:{value:depth},gain:{value:1},
            nearFar:{value:new T.Vector2()},focusDistance:{value:1},blur:{value:0},
            aspect:{value:1}
        },
        defines:depth ? {LOCAL_DEPTH:1} : {},
        vertexShader:`
            varying vec2 gate;
            void main(){
                gate=uv;
                gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
        fragmentShader:`
            varying vec2 gate;
            uniform sampler2D picture,depthMap;
            uniform float gain,focusDistance,blur,aspect;
            uniform vec2 nearFar;
            #ifdef LOCAL_DEPTH
            float distanceAt(vec2 uv) {
                float d=texture2D(depthMap,uv).r;
                return nearFar.x/mix(1.,nearFar.x/nearFar.y,d);
            }
            #endif
            void main(){
                vec3 rgb=texture2D(picture,gate).rgb;
                #ifdef LOCAL_DEPTH
                if(blur>0.) {
                    float z=distanceAt(gate);
                    float radius=min(.035,blur*abs(1.-focusDistance/z));
                    if(radius>.0005) {
                        vec2 dir=vec2(1.,0.);
                        float weight=1.;
                        for(int i=0;i<12;i++){
                            dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
                            vec2 p=gate+dir*vec2(1./aspect,1.)*radius*sqrt((float(i)+.5)/12.);
                            // Keep sharp foreground silhouettes out of blurred backgrounds.
                            float w=smoothstep(.92,1.,distanceAt(p)/z);
                            rgb+=texture2D(picture,p).rgb*w;
                            weight+=w;
                        }
                        rgb/=weight;
                    }
                }
                #endif
                gl_FragColor=vec4(rgb*gain,1.);
                #include <colorspace_fragment>
            }`
    });
}

export function updateFrame(material,settings,aspect) {
    const {mm,focus,aperture,clip,filmHeight,ev=0}=settings;
    const u=material.uniforms;
    u.gain.value=2**ev;
    u.aspect.value=aspect;
    u.blur.value=0;
    if(!u.depthMap.value || !(focus>0 && aperture>0)) return;
    u.nearFar.value.fromArray(clip);
    u.focusDistance.value=focus;
    // Thin-lens circle of confusion radius as a fraction of picture height.
    u.blur.value=mm*mm/(2*filmHeight*aperture*Math.max(1,focus*1000-mm));
}

// The scene has already been transformed into tracking space, including
// locomotion. Use the raw grip pose here, without adding the offset twice.
export function localViewfinder(T,director=false) {
    const target=new T.WebGLRenderTarget(640,360);
    if(director) target.depthTexture=new T.DepthTexture(640,360);
    const lens=new T.PerspectiveCamera();
    return {
        texture:target.texture,depth:target.depthTexture,
        dispose:()=>target.dispose(),
        draw(renderer,scene,monitor,beam,pose,settings) {
            const {aspect,filmHeight,mm,shift,scale,clip}=settings;
            const w=settings.expanded ? Math.min(1024,768*aspect) : Math.min(640,480*aspect);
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

const lensFields=[
    {key:"mm",label:"FOCAL LENGTH",min:5,max:500,step:1},
    {key:"focus",label:"FOCUS",min:.01,max:10000,step:.1},
    {key:"aperture",label:"F-STOP",min:0,max:64,step:.1}
];

const frameFields=[...lensFields,{key:"ev",label:"EV",min:-6,max:6,step:.1}];

export function lensStick(fields=lensFields) {
    let selected=0, axis=null, next=0, start=0;
    return {
        get selected(){return selected;},
        update(axes,time,settings) {
            const x=axes?.[2] || 0, y=axes?.[3] || 0;
            // Lock each gesture to one axis until the stick returns to center.
            if (Math.max(Math.abs(x),Math.abs(y))<.3) {axis=null;return;}
            if (!axis) {
                if (Math.max(Math.abs(x),Math.abs(y))<.6) return;
                if (Math.abs(x)>Math.abs(y)) {
                    axis="select";
                    selected=(selected+Math.sign(x)+fields.length)%fields.length;
                    return;
                }
                axis="adjust";
                start=next=time;
            }
            if (axis!=="adjust" || Math.abs(y)<.5 || time<next) return;
            next=time+(time===start ? 350 : 80);
            const {key,min,max,step}=fields[selected];
            const current=settings[key];
            if (!Number.isFinite(current)) return;
            const delta=time-start<1200 ? step : Math.max(step*5,Math.round(current*.05));
            const value=Math.min(max,Math.max(min,+(current-Math.sign(y)*delta).toFixed(2)));
            if (value!==current) return {[key]:value};
        }
    };
}

export function createLensHud(T,monitor,send,director=false) {
    const canvas=document.createElement("canvas");
    canvas.width=960;canvas.height=director?128:180;
    const ctx=canvas.getContext("2d"), texture=new T.CanvasTexture(canvas);
    texture.colorSpace=T.SRGBColorSpace;
    const strip=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
        map:texture,transparent:true,toneMapped:false,depthWrite:false
    }));
    monitor.add(strip);
    const stick=lensStick(director ? frameFields : lensFields);
    if(director) {
        strip.material.depthTest=false;
        strip.renderOrder=9902;
    }
    let last;
    function update(axes,time,settings) {
        const change=stick.update(monitor.visible ? axes : null,time,settings);
        if (!monitor.visible) return;
        if (change) {
            send(change);
            Object.assign(settings,change);
        }
        // Cancel the parent's nonuniform scale to keep text readable in portrait.
        const width=Math.min(director ? .94 : .44,Math.max(director ? .70 : .29,monitor.scale.x));
        strip.scale.set(width/monitor.scale.x,width*canvas.height/canvas.width/monitor.scale.y,1);
        strip.position.y=-.5-strip.scale.y*.56;
        const {mm,focus,aperture,ev=0}=settings;
        const signature=[stick.selected,mm,focus,aperture,ev,settings.recording].join("/");
        if (last===signature) return;
        last=signature;
        ctx.clearRect(0,0,960,180);
        ctx.textAlign="center";
        const values=[mm+" mm",String(focus),aperture ? "ƒ/"+aperture : "Off"];
        if(director) {
            ctx.fillStyle="#091014e8";
            ctx.beginPath();ctx.roundRect(0,0,960,76,15);ctx.fill();
            ctx.font="600 39px system-ui";
            values[1]="Focus "+focus;
            values[2]=aperture ? "ƒ/"+aperture : "DOF off";
            values.push((ev>0?"+":"")+ev+" EV");
            values.forEach((value,i)=>{
                ctx.fillStyle=i===stick.selected ? "#83f0d7" : "#eef4fa";
                ctx.fillText(value,120+i*240,52,224);
            });
            ctx.fillStyle="#091014e8";
            ctx.beginPath();ctx.roundRect(45,80,870,48,13);ctx.fill();
            ctx.fillStyle="#c6d6de";ctx.font="500 30px system-ui";
            ctx.fillText("Right stick   ← →  Select     ↑ ↓  Adjust       Grip   Enlarge",480,114,836);
            texture.needsUpdate=true;
            return;
        }
        lensFields.forEach(({label},i)=>{
            const active=i===stick.selected, center=160+320*i;
            ctx.fillStyle=active ? "#73f8cc" : "#101a25";
            ctx.beginPath();ctx.roundRect(center-157,0,314,126,18);ctx.fill();
            ctx.fillStyle=active ? "#082720" : "#ecf4ff";
            ctx.font="bold 25px system-ui";ctx.fillText(label,center,36);
            ctx.font="bold 54px system-ui";ctx.fillText(values[i],center,99,290);
        });
        ctx.fillStyle="#101a25";
        ctx.beginPath();ctx.roundRect(138,131,684,49,16);ctx.fill();
        ctx.fillStyle="#dbe8f3";ctx.font="600 27px system-ui";
        ctx.fillText("Right stick     ← →  Select      ↑ ↓  Adjust",480,165);
        texture.needsUpdate=true;
    };
    return {update,dispose:()=>texture.dispose()};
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
