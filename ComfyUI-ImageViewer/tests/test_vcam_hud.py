"""Mobile browser controls, with only the controller's local assets."""
from pathlib import Path
import shutil
import unittest
from urllib.parse import urlsplit

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

ROOT = Path(__file__).resolve().parents[1]


def controller_asset(route):
    name = urlsplit(route.request.url).path[1:] or "index.html"
    if name not in ("index.html", "controller.js", "monitor.js", "timeline.js", "scene.js", "three.module.js", "three.core.js"):
        return route.abort()
    folder = "vendor/three" if name.startswith("three") else "vcam"
    route.fulfill(path=ROOT / folder / name)


@unittest.skipUnless(sync_playwright, "needs Playwright")
class ControllerHUD(unittest.TestCase):
    def test_landscape_and_sticks(self):
        with sync_playwright() as pw:
            binary = shutil.which("chromium") or pw.chromium.executable_path
            if not Path(binary).exists():
                self.skipTest("needs Chromium")
            browser = pw.chromium.launch(executable_path=binary)
            page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            page.set_default_timeout(5000)

            page.route("**/*", controller_asset)
            page.add_init_script("if (!location.search) window.WebSocket = class {}")
            page.goto("https://controller.test/#test")
            page.wait_for_selector("#rotate")
            for width, height in [(568, 320), (667, 300), (844, 390)]:
                page.set_viewport_size({"width": width, "height": height})
                page.click("#lens")
                self.assertTrue(page.evaluate("""() => {
                    const r = id => document.getElementById(id).getBoundingClientRect();
                    return Math.abs(r("screen").width/r("screen").height-16/9)<.001 &&
                        r("move").right<r("motion").left && r("look").left>r("still").right &&
                        r("sliders").bottom<r("motion").top;
                }"""))
                page.click("#lens")
            session = page.context.new_cdp_session(page)

            def touch(kind, points):
                session.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [
                    {"x": x, "y": y, "id": i} for i, (x, y) in enumerate(points)]})

            touch("touchStart", [(72, 318), (772, 318)])
            touch("touchMove", [(40, 290), (803, 300)])
            page.wait_for_function("document.querySelectorAll('.pad.active').length===2")
            self.assertEqual(page.evaluate("visualViewport.scale"), 1)
            touch("touchEnd", [])
            page.wait_for_function("!document.querySelector('.pad.active')")
            self.assertTrue(page.evaluate("[...document.querySelectorAll('.pad span')].every(s=>!s.style.transform)"))
            touch("touchStart", [(395, 160), (450, 160)])
            touch("touchMove", [(240, 160), (610, 160)])
            touch("touchEnd", [])
            self.assertEqual(page.evaluate("visualViewport.scale"), 1)
            page.click("#full")
            page.wait_for_function("!!document.fullscreenElement")
            page.click("#full")
            page.wait_for_function("!document.fullscreenElement")
            page.evaluate("document.documentElement.requestFullscreen = undefined")
            page.evaluate("document.documentElement.webkitRequestFullscreen = undefined")
            page.click("#full")
            page.wait_for_selector("#install[open]")
            page.click("#install button")
            self.assertFalse(page.is_visible("#install"))
            page.add_init_script("""
                Object.defineProperty(navigator, "xr", {value: {isSessionSupported: async()=>true}});
                window.sent = [];
                window.WebSocket = class {
                    constructor(){ window.socket=this;this.readyState=1;this.bufferedAmount=0; }
                    send(data){ sent.push(data.startsWith("{") ? JSON.parse(data) : data); }
                };
                window.receive = msg=>socket.onmessage({data:JSON.stringify(msg)});
            """)
            page.goto("https://controller.test/?quest#test")
            page.wait_for_function("!!window.socket")
            # Pair before geometry arrives. Repeated lens updates must not request another copy.
            page.evaluate("""() => {
                const settings={type:"settings", mm:35, focus:2, aperture:0, scale:1};
                receive(settings);
                receive(settings);
            }""")
            page.wait_for_function("sent.length>0")
            self.assertFalse(page.is_visible("#hud"))
            self.assertTrue(page.is_visible("#questControls"))
            self.assertEqual(page.get_by_text("Enter AR", exact=True).count(), 1)
            self.assertEqual(page.locator("#vr,#vrView").count(),0)
            self.assertEqual(page.locator("#arView option").all_text_contents(),["Room-tracked box","Full scene"])
            self.assertEqual(page.input_value("#background"),"room")
            self.assertTrue(page.is_disabled("#ar"))
            page.click("#desktop")
            self.assertTrue(page.is_enabled("#ar"))
            self.assertFalse(page.is_visible("#sceneViews"))
            self.assertEqual(page.evaluate("sent"), [{"action":"preview","mode":"standby"}])
            page.click("#local")
            self.assertEqual(page.evaluate("sent.at(-1)"), {"action":"scene"})
            self.assertTrue(page.is_disabled("#ar"))
            page.evaluate("receive({type:'sceneError',message:'Too large'})")
            page.click("#desktop")
            self.assertTrue(page.is_enabled("#ar"))
            page.click("#local")
            self.assertTrue(page.is_disabled("#ar"))
            page.evaluate("receive({type:'scene', meshes:[{id:-1,color:255,v:[0,0,-1,1,0,-1,0,1,-1]}]})")
            self.assertTrue(page.is_enabled("#ar"))
            self.assertIn("Scene ready", page.inner_text("#questStatus"))
            result = page.evaluate("""async () => {
                const T = await import("/three.module.js");
                const {roomCrop}=await import("/scene.js");
                const crop=roomCrop(T);
                const {createLensHud} = await import("/monitor.js");
                const frame=new T.Group(), changes=[];
                const sizes={frame:100,buttons:100},bg={value:"room"};
                const lens=createLensHud(T,frame,msg=>changes.push(msg),crop,sizes,bg);
                frame.position.z=-1;
                const state={mm:35,focus:5,aperture:0,ratios:["Camera","9:16"],films:["Camera","Super 35"],
                    ratioIndex:0,filmIndex:0,resolution:[1920,1080],filmback:[36,24],speeds:[.5,1,2],moveSpeed:1,cameraCount:2,canCreate:true};
                const input={targetRaySpace:"ray"},strip=frame.children[0];

                lens.update([],{},null,0,state,true);
                let t=0;
                function point(x,y) {
                    const aim=strip.localToWorld(new T.Vector3(x/960-.5,.5-(y+80)/strip.material.map.image.height,0)).normalize();
                    const transform={position:new T.Vector3(),orientation:new T.Quaternion()
                        .setFromUnitVectors(new T.Vector3(0,0,-1),aim)};
                    lens.update([input],{getPose:()=>({transform})},null,t+=500,state,true);
                }
                function click(x,y) {point(x,y);lens.press(input);lens.release(input);}
                click(430,44);click(910,220);click(430,220);
                click(120,396);click(360,396);click(600,396);click(840,396);
                state.recording=true;
                click(120,396);click(360,396);click(600,396);
                click(430,220);click(50,308);
                point(430,44);lens.press(input);
                point(240,44);point(430,44); // Dragging off cancels the hold.
                const active=strip.material.map.image.getContext("2d").getImageData(410,100,1,1).data;
                click(360,-40);click(50,44);click(910,132);
                const labels=crop.labels();
                // Scene movements are locked while recording.
                state.startCamera={p:[0,0,0],q:[0,0,0,1]};
                click(120,396);click(600,396);click(840,396);
                state.recording=false;
                click(120,396);click(600,396);click(840,396);
                click(470,-40);click(430,44);click(530,44);click(720,196);
                const display={...sizes,background:bg.value};
                click(480,396);
                click(860,-40);
                lens.dispose();
                return {changes,display,sizes,centered:strip.position.y===0,width:labels[0],angle:labels[3],highlight:active[1]>active[0] && active[3]===255};
            }""")
            self.assertEqual(result, {"changes": [{"mm":36},{"action":"format","filmIndex":1},
                {"action":"format","ratioIndex":1},{"action":"camera","command":"prev"},
                {"action":"camera","command":"next"},{"action":"camera","command":"new"},
                {"action":"calibrate"},{"action":"tracking","moveSpeed":.5},{"mm":37},
                {"action":"recenterBox"},{"action":"refit"},{"action":"cameraView"},{"action":"done"}],
                "display":{"frame":110,"buttons":90,"background":"black"},"sizes":{"frame":100,"buttons":100},
                "centered":True,"width":"1.15 m","angle":"5°","highlight":True})
            # Keep the bookmarked tab open between sessions, but never reuse its scene.
            page.evaluate("socket.onclose({})")
            page.wait_for_selector("#login")
            page.fill("#code", "012345")
            page.click("#login button")
            page.evaluate("socket.onopen()")
            self.assertEqual(page.evaluate("sent.at(-1)"), "012345")
            page.evaluate("receive({type:'settings', mm:35, focus:2, aperture:0, scale:1})")
            self.assertTrue(page.is_disabled("#ar"))
            page.click("#local")
            self.assertEqual(page.evaluate("sent.at(-1)"), {"action":"scene"})
            self.assertTrue(page.is_disabled("#ar"))
            browser.close()

    def test_two_hand_xr_renders_without_desktop_frames(self):
        """Real Three.js and WebGL, simulated XR session and controller poses."""
        with sync_playwright() as pw:
            binary = shutil.which("chromium") or pw.chromium.executable_path
            if not Path(binary).exists():
                self.skipTest("needs Chromium")
            browser = pw.chromium.launch(executable_path=binary, args=["--enable-unsafe-swiftshader"])
            page = browser.new_page()
            page.set_default_timeout(8000)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))

            page.route("**/*", controller_asset)
            page.add_init_script("""
                window.sent=[];
                window.WebSocket=class {
                    constructor(){window.socket=this;this.readyState=1;this.bufferedAmount=0;}
                    send(data){sent.push(JSON.parse(data));}
                };
                window.receive=msg=>socket.onmessage({data:JSON.stringify(msg)});
                WebGL2RenderingContext.prototype.makeXRCompatible=async()=>{};
                window.XRWebGLBinding=undefined;
                window.XRWebGLLayer=class {
                    constructor(session,gl){window.gl=gl;this.framebufferWidth=640;this.framebufferHeight=320;}
                    getViewport(v){return {x:v.eye==="left"?0:320,y:0,width:320,height:320};}
                };
                window.session=Object.assign(new EventTarget(),{
                    environmentBlendMode:"alpha-blend",
                    inputSources:["left","right"].map(handedness=>({handedness,gripSpace:handedness})),
                    requestReferenceSpace:async()=>window.xrSpace=new EventTarget(), updateRenderState(){},
                    requestAnimationFrame(fn){window.step=fn;return 1;},cancelAnimationFrame(){},
                    end(){this.dispatchEvent(new Event("end"))}
                });
                Object.defineProperty(navigator,"xr",{value:{
                    isSessionSupported:async()=>true,requestSession:async mode=>{window.mode=mode;return session;}
                }});
            """)
            page.goto("https://controller.test/#test")
            if not page.evaluate("!!document.createElement('canvas').getContext('webgl2')"):
                self.skipTest("needs WebGL 2")
            page.evaluate("""() => {
                receive({type:"settings",aspect:2,mm:200,filmHeight:18,scale:1,clip:[.1,100],shift:[0,0],startCamera:{p:[0,0,0],q:[0,0,0,1]}});
            }""")
            page.click("#local")
            page.evaluate("""() => {
                // Animate a thin red triangle out of the selected camera's view.
                const bytes=new Uint8Array(new Float32Array([-.05,-.15,-2,.05,-.15,-2,0,.15,-2]).buffer);
                const initial=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1], moved=initial.slice();
                moved[12]=2;
                const motion=new Uint8Array(new Float32Array([...initial,...moved]).buffer);
                const packet={header:[{start:0,end:1,refit:true}],lights:[],textures:[],
                    nodes:[{initial,parent:-1,motion:btoa(String.fromCharCode(...motion))}],
                    geometries:[{attributes:{position:{data:btoa(String.fromCharCode(...bytes)),size:3}},
                        morph:{},groups:[],start:0,count:3}],
                    meshes:[{node:0,geometry:0,id:-1,materials:[{color:0xff0000}]}]};
                const counts=Object.fromEntries(Object.entries(packet).map(([k,v])=>[k,v.length]));
                receive({type:"beginScene",counts});
                for(const [key,items] of Object.entries(packet))
                    items.forEach((v,i)=>receive({type:"scenePart",key:key+"/"+i,first:true,data:JSON.stringify(v)}));
                receive({type:"endScene"});
                receive({type:"timeline",frame:0,rate:0});
            }""")
            self.assertEqual(page.input_value("#arView"),"bounded")
            page.select_option("#arView","full")
            page.click("#ar")
            page.wait_for_function("sent.some(m=>m.mode==='ar-local')")
            result = page.evaluate("""async () => {
                const T=await import("/three.module.js");
                const pose=x=>({position:new T.Vector3(x,0,-.5),orientation:new T.Quaternion()});
                let head=pose(0);head.position.z=0;
                const views=["left","right"].map((eye,i)=>({
                    eye,transform:{matrix:new T.Matrix4().makeTranslation(i*.06-.03,0,0).elements},
                    projectionMatrix:new T.PerspectiveCamera(80,1,.1,100).projectionMatrix.elements
                }));
                const frame={getViewerPose:()=>({transform:head,views}),
                    getPose:id=>({transform:pose(id==="left"?-.2:.2)})};
                window.xrFrame=frame;
                step(100,frame);
                step(120,frame);
                const pixel=new Uint8Array(4);
                gl.readPixels(163,149,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
                receive({type:"timeline",frame:1,rate:0});
                step(140,frame);
                const moved=new Uint8Array(4);
                gl.readPixels(163,149,1,1,gl.RGBA,gl.UNSIGNED_BYTE,moved);
                // Hold the right stick click for two renders. Only the rising edge toggles playback.
                receive({type:"timeline",frame:1,start:0,end:10,playing:false,rate:0});
                const pad={mapping:"xr-standard",buttons:[],axes:[]};
                session.inputSources[1].gamepad=pad;
                pad.buttons[3]={pressed:true};
                step(150,frame);step(155,frame);
                pad.buttons[3].pressed=false;
                // Aim at focal + from the right grip.
                const input=session.inputSources[1];
                input.targetRaySpace="pointer";
                pad.buttons[4]={pressed:true};
                const aim=new T.Vector3(-.25,.136,-.6);
                const aiming={...frame,getPose:id=>{
                    if(id!=="pointer") return frame.getPose(id);
                    const ray=pose(.2);
                    ray.orientation.setFromUnitVectors(new T.Vector3(0,0,-1),
                        aim.clone().normalize());
                    return {transform:ray};
                }};
                step(160,aiming);
                for(const type of ["selectstart","selectend"])
                    session.dispatchEvent(Object.assign(new Event(type),{inputSource:input}));
                // Calibrate gives the operator two seconds to level their hands.
                aim.set(.16,-.216,-.6);
                step(180,aiming);
                for(const type of ["selectstart","selectend"])
                    session.dispatchEvent(Object.assign(new Event(type),{inputSource:input}));
                const shifted={...aiming,getPose:id=>{
                    const pose=aiming.getPose(id);
                    if(id!=="pointer") pose.transform.position.x+=.09;
                    return pose;
                }};
                step(2160,shifted);
                const before=sent.at(-1).q;
                step(2190,shifted);
                const after=sent.at(-1).q;
                delete input.targetRaySpace;
                pad.buttons=[];
                const error=gl.getError();
                session.end();
                return {before,after,
                    pixel:Array.from(pixel),moved:Array.from(moved),error,exit:sent.at(-1)?.mode==="standby"};
            }""")
            self.assertEqual(errors, [])
            self.assertGreater(abs(result["before"][1]),.01)
            self.assertEqual(result["after"],[0,0,0,1])
            self.assertEqual(page.evaluate("sent.filter(m=>m.mm)"), [{"mm":201}])
            self.assertEqual(page.evaluate("sent.filter(m=>m.action==='transport')"),
                             [{"action":"transport","command":"toggle"}])
            self.assertTrue(result["exit"])
            self.assertEqual(result["error"], 0)
            self.assertLess(result["moved"][0], 60)
            self.assertGreater(result["pixel"][0], result["pixel"][1] + 30)
            # Exercise the fallback fit for a transfer without a starting camera.
            page.evaluate("receive({type:'settings',aspect:2,mm:54.47,filmHeight:18,scale:1,clip:[.1,100],shift:[0,0]})")
            page.click("#ar")
            page.wait_for_function("sent.at(-1)?.mode==='ar-local'")
            room = page.evaluate("""() => {
                const before=sent.length;
                xrFrame.getViewerPose().transform.position.x=0;
                const props={type:"settings",aspect:2,mm:54.47,filmHeight:18,scale:1,clip:[.1,100],shift:[0,0],focus:2,aperture:0};
                receive({type:"timeline",frame:0,rate:0});
                receive(props);
                const pixel=(x,y)=>{
                    const p=new Uint8Array(4);
                    gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);
                    return Array.from(p);
                };
                window.xrPixel=pixel;
                window.redWidth=()=>{
                    const row=new Uint8Array(320*4);
                    gl.readPixels(0,129,320,1,gl.RGBA,gl.UNSIGNED_BYTE,row);
                    let count=0;
                    for(let i=0;i<row.length;i+=4) if(row[i]>row[i+1]+40) count++;
                    return count;
                };
                step(160,xrFrame);
                const model=pixel(164,129), other=pixel(476,129), edge=redWidth();
                receive({...props,ev:-3});
                step(165,xrFrame);
                const dark=pixel(164,129);
                receive({...props,mm:160});
                step(170,xrFrame);
                const zoomed=redWidth();
                receive(props);

                step(180,xrFrame);
                const result={mode,alpha:pixel(0,0)[3],model,other,dark,edge,zoomed,error:gl.getError(),sent:sent.slice(before)};
                session.end();
                return result;
            }""")
            self.assertEqual(errors, [])
            self.assertEqual(room["mode"],"immersive-ar")
            self.assertEqual(room["alpha"],0)
            self.assertGreater(room["model"][0],80)
            self.assertGreater(room["other"][0],80)
            self.assertLess(room["dark"][0],room["model"][0]-30)
            self.assertGreater(room["zoomed"],room["edge"])
            self.assertEqual(room["error"],0)
            self.assertTrue(any("p" in m for m in room["sent"]))
            # Pinch to open the tab, play, then drag from frame 5 to frame 10.
            page.click("#ar")
            page.wait_for_function("sent.at(-1)?.mode==='ar-local'")
            actions=page.evaluate("""async () => {
                const T=await import("/three.module.js");
                const input=session.inputSources[1];
                input.targetRaySpace="ray";
                const head=xrFrame.getViewerPose().transform;
                const aim=new T.Vector3();
                const frame={...xrFrame,getPose:id=>id!=="ray"?xrFrame.getPose(id):{transform:{
                    position:head.position,orientation:new T.Quaternion().setFromUnitVectors(
                        new T.Vector3(0,0,-1),aim.clone().normalize())}}};
                const select=type=>session.dispatchEvent(Object.assign(new Event(type),{inputSource:input}));
                const click=()=>{select("selectstart");select("selectend")};
                const before=sent.length;
                receive({type:"timeline",frame:0,start:0,end:10,playing:false,rate:0});
                aim.set(0,-.355,-1.15);step(210,frame);click();
                aim.set(0,-.465,-1.15);step(230,frame);click();
                aim.set(0,-.395,-1.15);step(245,frame);select("selectstart");
                aim.x=.36;step(260,frame);select("selectend");
                aim.set(.31,-.34,-1.15);step(263,frame);click();
                aim.set(0,0,-1);step(275,frame);
                const rimX=window.rimX=()=>{
                    const row=new Uint8Array(320*4);
                    gl.readPixels(0,160,320,1,gl.RGBA,gl.UNSIGNED_BYTE,row);
                    const edges=[];
                    // A subpixel edge can cover two samples. Compare the mint
                    // rim against its coverage in the premultiplied buffer.
                    for(let x=0;x<320;x++) {
                        const [r,g,b,a]=row.subarray(4*x,4*x+4);
                        if(a>=64 && g>.9*a && b>.85*a && r<.8*a) edges.push(x);
                    }
                    return edges;
                };
                const centred=rimX();
                window.cameraPixels=[xrPixel(164,129),xrPixel(476,129),xrPixel(164,182)[3],gl.getError()];

                const moved={...frame,getPose:id=>{
                    const pose=frame.getPose(id);
                    if(id!=="ray") pose.transform.position.x+=.09;
                    return pose;
                }};
                step(276,moved);
                window.outline=[centred,rimX()];
                select("squeezestart");step(285,frame);
                window.expandedWidth=redWidth();
                select("squeezeend");step(295,frame);
                window.normalWidth=redWidth();
                // Hide and restore the rim without affecting tracking. Roll
                // the grips 90 degrees and hit REC at its rotated position.
                aim.set(.25,.215,-1.15);step(300,frame);click();step(310,frame);
                window.hiddenRim=rimX();
                click();step(320,frame);window.restoredRim=rimX();
                const rolled={...frame,getPose:id=>{
                    const pose=frame.getPose(id);
                    if(id!=="ray") pose.transform.position.set(0,id==="left"?-.2:.2,-.5);
                    return pose;
                }};
                const left=session.inputSources[0];
                left.targetRaySpace="ray";
                aim.set(-.28,-.315,-1.15);step(330,rolled);
                for(const type of ["selectstart","selectend"])
                    session.dispatchEvent(Object.assign(new Event(type),{inputSource:left}));
                delete left.targetRaySpace;
                const props={type:"settings",recording:true,aspect:2,mm:50,focus:2,aperture:0,filmHeight:18,scale:1,clip:[.1,100],shift:[0,0]};
                receive(props);
                const pad=input.gamepad;
                pad.buttons[4]={pressed:true};
                pad.axes=[0,0,1,-1];
                receive({...props,moveSpeed:2,turnSpeed:.5});
                step(350,frame);
                window.travel=sent.at(-1);
                // A opens controls even while recording. Point at focal +.
                aim.set(-.05,.136,-1.1);step(360,rolled);click();
                pad.buttons[4].pressed=false;
                pad.axes=[0,0,0,0];step(370,frame);
                pad.axes[3]=-1;step(380,frame);
                pad.buttons[5]={pressed:true};step(390,frame);
                pad.axes[3]=0;step(400,frame);
                pad.axes[3]=-1;step(410,frame);
                window.travelAgain=sent.at(-1);
                aim.set(-.25,.215,-1.15);step(420,frame);click();
                receive({...props,recording:false});
                pad.axes=[];pad.buttons=[];
                const events=sent.slice(before);
                session.end();
                return events;
            }""")
            self.assertEqual(errors, [])
            self.assertEqual(page.evaluate("cameraPixels"), [room["model"],room["other"],0,0])
            centred, moved = page.evaluate("outline")
            self.assertTrue(centred and moved,(centred,moved))
            for edge in (min,max):
                self.assertAlmostEqual(edge(moved)-edge(centred),28.6,delta=1)
            self.assertGreater(page.evaluate("expandedWidth"),page.evaluate("normalWidth"))
            self.assertEqual(page.evaluate("hiddenRim"), [])
            self.assertEqual(page.evaluate("restoredRim"), centred)
            self.assertEqual([m["action"] for m in actions if m.get("action")!="transport" and "action" in m],
                             ["record","record"])
            self.assertEqual([m["mm"] for m in actions if "mm" in m],[51])
            pose=next(m for m in actions if m.get("source")=="Passthrough hands")
            for v,expect in zip(pose["p"],[0,.35*.3/.8,-2+1.3*.3/.8]):
                self.assertAlmostEqual(v,expect,places=5)
            travel=page.evaluate("travel")
            self.assertGreater(travel["p"][1],pose["p"][1])
            self.assertAlmostEqual(travel["p"][1]-pose["p"][1],.02*.8*2*.3/.8,places=5)
            self.assertAlmostEqual(travel["q"][1],-.00675,places=5)
            self.assertGreater(page.evaluate("travelAgain.p[1]"),travel["p"][1])
            self.assertEqual([m for m in actions if m.get("action")=="transport"],
                             [{"action":"transport","command":"toggle"},
                                      {"action":"transport","command":"seek","frame":5},
                                      {"action":"transport","command":"seek","frame":10}])
            # Start directly in Camera with Touch controllers well below the
            # field of view. Even losing a grip must leave the frame available.
            page.click("#ar")
            page.wait_for_function("sent.at(-1)?.mode==='ar-local'")
            result = page.evaluate("""() => {
                const head=xrFrame.getViewerPose().transform;
                head.position.x=0;
                let missing=true;
                let height=-.8;
                const low={...xrFrame,getViewerPose:()=>({...xrFrame.getViewerPose(),transform:{
                    position:new DOMPointReadOnly(0,0,0),orientation:new DOMPointReadOnly(0,0,0,1)}}),
                    getPose:id=>missing && id==="left" ? null : {transform:{
                    position:new DOMPointReadOnly(id==="left"?-.2:.2,height,-.25),
                    orientation:new DOMPointReadOnly(0,0,0,1)}}};
                const pixel=(x,y)=>{
                    const p=new Uint8Array(4);
                    gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);
                    return p[3];
                };
                receive({type:"timeline",frame:0,rate:0});
                receive({type:"settings",aspect:2,mm:50,focus:2,ev:0,aperture:0,filmHeight:18,scale:1,clip:[.1,100],shift:[0,0]});
                const start=sent.length;
                step(340,low);
                const waiting=[pixel(164,150),pixel(164,110),sent.length-start];
                missing=false;
                const pad=session.inputSources[1].gamepad;
                pad.axes=[0,0,0,0];step(350,low);step(360,low);
                const live=[pixel(164,129),pixel(164,110),gl.getError()];
                height=-.7;
                step(370,low);
                const raised=sent.at(-1);
                missing=true;step(380,low);
                missing=false;step(390,low);
                const recovered=sent.at(-1);
                const left=session.inputSources[0];
                for(const type of ["selectstart","selectend"])
                    session.dispatchEvent(Object.assign(new Event(type),{inputSource:left}));
                const recenter=sent.at(-1).action;
                receive({type:"resetRoomCamera"});
                step(400,low);
                const centred=sent.at(-1);
                const events=sent.slice(start);
                session.end();
                return {waiting,live,events,raised,recovered,recenter,centred};
            }""")
            self.assertEqual(errors, [])
            self.assertEqual(result["waiting"][::2], [255,0])
            self.assertEqual(result["live"][::2], [255,0])
            self.assertFalse(any("mm" in m for m in result["events"]))
            pose=next(m for m in result["events"] if m.get("source")=="Passthrough hands")
            self.assertAlmostEqual(pose["p"][1],.35*.3/.8,places=5)
            self.assertAlmostEqual(pose["q"][0],0,places=6)
            self.assertGreater(result["raised"]["q"][0],0)
            self.assertEqual(result["raised"]["q"],result["recovered"]["q"])
            self.assertEqual(result["recenter"],"recenter")
            self.assertEqual(pose["q"],result["centred"]["q"])
            # Start a new session at the real desktop camera despite the
            # model bounds, physical grip height and incoming refit flag.
            page.evaluate("""receive({type:"settings",aspect:2,mm:50,focus:2,ev:0,aperture:0,
                filmHeight:18,scale:2,clip:[.1,100],shift:[0,0],
                startCamera:{p:[12,3,7],q:[.5,.5,.5,.5]}})""")
            page.click("#ar")
            page.wait_for_function("sent.at(-1)?.mode==='ar-local'")
            actual=page.evaluate("""() => {
                step(400,xrFrame);
                const pose=sent.at(-1);
                receive({type:"settings",aspect:2,mm:50,focus:2,ev:0,aperture:0,
                    filmHeight:18,scale:2,clip:[.1,100],shift:[0,0],cameraVersion:1,
                    startCamera:{p:[6,5,-2],q:[0,0,0,1]}});
                step(420,xrFrame);
                const switched=sent.at(-1);
                session.end();
                return [pose,switched];
            }""")
            self.assertEqual(actual[0]["p"],[12,3,7])
            self.assertEqual(actual[0]["q"],[.5,.5,.5,.5])
            self.assertEqual(actual[1]["p"],[6,5,-2])
            self.assertEqual(actual[1]["q"],[0,0,0,1])
            self.assertEqual(actual[1]["cameraVersion"],1)
            # Black covers both eyes without leaving the same AR session.
            page.select_option("#background","black")
            page.click("#ar")
            page.wait_for_function("sent.at(-1)?.mode==='ar-local'")
            black=page.evaluate("""async () => {
                const T=await import("/three.module.js");
                step(440,xrFrame);
                const result={mode,left:xrPixel(0,0),right:xrPixel(639,0)};
                const input=session.inputSources[1],pad=input.gamepad;
                input.targetRaySpace="aim";
                let t=440;
                const aim=new T.Vector3(),forward=new T.Vector3(0,0,-1);
                const frame={...xrFrame,getPose:id=>id!=="aim"?xrFrame.getPose(id):{transform:{
                    position:new T.Vector3(),orientation:new T.Quaternion().setFromUnitVectors(
                        forward,aim.clone().normalize())}}};
                const tick=()=>step(t+=16,frame);
                function click(x,y,z=-1.1) {
                    aim.set(x,y,z);tick();
                    for(const type of ["selectstart","selectend"])
                        session.dispatchEvent(Object.assign(new Event(type),{inputSource:input}));
                }
                const before=sent.length;
                pad.buttons[4]={pressed:true};
                click(-.195,.22); // Display in full-scene AR
                pad.buttons[4].pressed=false;
                click(-.24,-.016); // Passthrough
                click(-.05,.136); // Frame 110%
                for(let i=0;i<4;i++) click(.43,.136); // Buttons 140%
                click(.39,.22); // Done
                tick();
                result.room=xrPixel(0,0);
                const edges=rimX();
                result.width=edges.at(-1)-edges[0];
                // Beyond the original right edge, the enlarged Hide frame
                // control must consume this trigger instead of recording.
                click(.45,.256,-1.15);tick();
                result.hidden=rimX();
                result.actions=sent.slice(before).filter(m=>m.action);
                result.error=gl.getError();
                session.end();
                return result;
            }""")
            self.assertAlmostEqual(black.pop("width"),(centred[-1]-centred[0])*1.1,delta=2)
            self.assertEqual(black.pop("hidden"),[])
            self.assertEqual(black,{"mode":"immersive-ar","left":[0,0,0,255],"right":[0,0,0,255],
                                    "room":[0,0,0,0],"actions":[],"error":0})
            self.assertEqual(page.input_value("#background"),"room")
            # Bounded AR uses the active camera and preserves the room crop.
            page.select_option("#arView","bounded")
            page.click("#ar")
            page.wait_for_function("sent.at(-1)?.mode==='ar-local'")
            ar=page.evaluate("""() => {
                step(460,xrFrame);
                const result={mode,alpha:xrPixel(0,0)[3],p:sent.at(-1).p,error:gl.getError()};
                // Right trigger on an edge owns the gesture, including
                // while pointing away and when the headset recenters.
                const input=session.inputSources[1];
                const contact={...xrFrame,getPose:id=>{
                    const pose=xrFrame.getPose(id);
                    if(id==="right") pose.transform.position.set(.6,-.35,-.8);
                    return pose;
                }};
                step(480,contact);
                const count=sent.length;
                session.dispatchEvent(Object.assign(new Event("selectstart"),{inputSource:input}));
                step(500,xrFrame);
                result.during=sent.slice(count);
                xrSpace.dispatchEvent(new Event("reset"));
                step(510,{...xrFrame,getViewerPose:()=>null});
                const moved={...xrFrame,getViewerPose:()=>{
                    const pose=xrFrame.getViewerPose();
                    pose.transform.position.x=2;
                    return pose;
                }};
                step(520,moved);
                result.after=sent.at(-1);
                session.dispatchEvent(Object.assign(new Event("selectend"),{inputSource:input}));
                receive({type:"settings",aspect:2,mm:50,focus:2,ev:0,aperture:0,
                    filmHeight:18,scale:2,clip:[.1,100],shift:[0,0],cameraVersion:2,
                    startCamera:{p:[3,4,5],q:[.5,.5,.5,.5]}});
                step(540,moved);
                result.switched=sent.at(-1);
                session.end();
                return result;
            }""")
            self.assertEqual(ar["mode"],"immersive-ar")
            self.assertEqual(ar["alpha"],0)
            self.assertEqual(ar["during"],[])
            # The right edge moved from .6 to .2 before the reset.
            # Keeping the crop fixed around its contents offsets the model by .2 m.
            self.assertAlmostEqual(ar["after"]["p"][0],6-.2*2,places=5)
            self.assertEqual(ar["switched"]["p"],[3,4,5])
            self.assertEqual(ar["switched"]["q"],[.5,.5,.5,.5])
            self.assertEqual(ar["error"],0)
            self.assertEqual(ar["p"],[6,5,-2])
            self.assertEqual(errors, [])
            # A new pairing can stream directly, with no scene request.
            page.goto("https://controller.test/?stream#stream")
            page.evaluate("""receive({type:"settings",aspect:2,mm:50,filmHeight:18,scale:1,clip:[.1,100],shift:[0,0]})""")
            page.click("#desktop")
            page.select_option("#source","head")
            page.select_option("#background","black")
            page.click("#ar")
            page.wait_for_function("sent.some(m=>m.mode==='desktop')")
            page.evaluate("""async () => {
                const c=document.createElement("canvas"),ctx=c.getContext("2d");
                ctx.fillStyle="#00ff00";ctx.fillRect(0,0,c.width,c.height);
                socket.onmessage({data:await new Promise(r=>c.toBlob(r))});
            }""")
            page.wait_for_function("sent.some(m=>m.action==='decoded')")
            stream=page.evaluate("""async () => {
                const T=await import("/three.module.js");
                const transform={position:new T.Vector3(),orientation:new T.Quaternion(),matrix:new T.Matrix4().elements};
                const views=["left","right"].map(eye=>({eye,transform,
                    projectionMatrix:new T.PerspectiveCamera(80,1,.1,100).projectionMatrix.elements}));
                step(110,{getViewerPose:()=>({transform,views}),getPose:()=>null});
                const pixel=new Uint8Array(4);
                gl.readPixels(160,160,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
                const background=new Uint8Array(4);
                gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,background);
                return {sent,pixel:[...pixel],background:[...background]};
            }""")
            self.assertEqual(errors, [])
            self.assertEqual(stream["pixel"], [0,255,0,255])
            self.assertEqual(stream["background"], [0,0,0,255])
            self.assertTrue(any(m.get("source")=="Passthrough head" for m in stream["sent"]))
            self.assertFalse(any(m.get("action")=="scene" for m in stream["sent"]))
            browser.close()

    def test_room_depth_and_exposure(self):
        """Read actual shader pixels on a bisected target two scene units away."""
        with sync_playwright() as pw:
            binary = shutil.which("chromium") or pw.chromium.executable_path
            if not Path(binary).exists():
                self.skipTest("needs Chromium")
            browser = pw.chromium.launch(executable_path=binary, args=["--enable-unsafe-swiftshader"])
            page = browser.new_page()
            page.route("**/*", controller_asset)
            page.goto("https://controller.test/")
            if not page.evaluate("!!document.createElement('canvas').getContext('webgl2')"):
                self.skipTest("needs WebGL 2")
            result = page.evaluate("""async () => {
                const T=await import("/three.module.js");
                const {roomLens}=await import("/monitor.js");
                const renderer=new T.WebGLRenderer({alpha:true});
                renderer.setSize(256,256);
                const gl=renderer.getContext();
                const stage=new T.Scene(), output=new T.Scene();
                const feed=roomLens(T,output);
                const camera=new T.PerspectiveCamera(80,1,.1,100);
                camera.layers.set(1);
                const gate={scale:new T.Vector3(.5,.5,1)};
                const head={transform:{position:new T.Vector3(),orientation:new T.Quaternion()},views:[{transform:{matrix:new T.Matrix4().elements},
                    projectionMatrix:camera.projectionMatrix.elements}]};
                renderer.xr.getCamera().cameras=[{viewport:new T.Vector4(0,0,256,256)}];
                for(const sign of [-1,1]) {
                    const half=new T.Mesh(new T.PlaneGeometry(1,2),new T.MeshBasicMaterial({color:sign<0?0:0x888888}));
                    half.position.set(.5*sign,0,-1);
                    stage.add(half);
                }
                const props={mm:100,filmHeight:20,aspect:1,scale:2,clip:[.1,100],shift:[0,0]};
                function render(focus,aperture,ev=0,expanded=false) {
                    const settings={...props,focus,aperture,ev,expanded};
                    feed.draw(renderer,stage,head,settings,gate,.5);
                    renderer.render(output,camera);
                    const sample=x=>{
                        const pixel=new Uint8Array(4);
                        gl.readPixels(x,128,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
                        return pixel[0];
                    };
                    return [sample(127),sample(200),gl.getError()];
                }
                const shots=[render(2,1.4),render(5,1.4),render(5,0),render(2,1.4,1,true),render(5,1.4)];
                // Clip a foreground occluder out of the volume. At 1 m
                // distance the box edge projects ~92 pixels from centre.
                const {roomCrop}=await import("/scene.js");
                const placement={cameraView:false};
                const crop=roomCrop(T,placement),bounded=new T.Scene();
                const boxFeed=roomLens(T,bounded,crop);
                crop.update(head.transform);
                const front=new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial({color:0xff0000}));
                front.position.z=-.4;
                stage.add(front);
                const original=renderer.clippingPlanes;
                function sampleCrop(editing) {
                    boxFeed.draw(renderer,stage,head,props,gate,.5,null,editing);
                    renderer.render(bounded,camera);
                    const sample=x=>{
                        const pixel=new Uint8Array(4);
                        gl.readPixels(x,128,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
                        return [...pixel];
                    };
                    return [sample(200),sample(250),original===renderer.clippingPlanes,gl.getError()];
                }
                const normal=sampleCrop(false),dim=sampleCrop(true);
                for(let i=0;i<8;i++) crop.adjust(0,-1,0,true);
                crop.update(head.transform);
                window.cropped=[normal,dim,sampleCrop(false)];
                // In camera view, a subject ten metres behind the box
                // remains visible. Zoom affects the image inside a fixed mask.
                placement.cameraView=true;
                crop.reset();
                crop.update(head.transform);
                stage.clear();
                front.position.set(0,0,-10);
                stage.add(front);
                const wide=sampleCrop(false);
                props.mm=300;
                const tight=sampleCrop(false);
                front.scale.setScalar(20);
                const masked=sampleCrop(false);
                window.throughBox=[wide,tight,masked];
                boxFeed.dispose();feed.dispose();renderer.dispose();
                return shots;
            }""")
            wide, tight, masked = page.evaluate("throughBox")
            self.assertEqual(wide[0][3],0)
            self.assertEqual(tight[0],[255,0,0,255])
            self.assertEqual(masked[0],[255,0,0,255])
            self.assertEqual(masked[1][3],0)
            normal, dim, smaller = page.evaluate("cropped")
            self.assertGreater(normal[0][1],100)
            self.assertLess(dim[0][1],normal[0][1]-30)
            self.assertEqual(smaller[0][3],0)
            for view in (normal,dim,smaller):
                self.assertEqual(view[1][3],0)
                self.assertEqual(view[2:],[True,0])
            browser.close()
            sharp, soft, off, brighter, restored = result
            self.assertLess(sharp[0], 5)
            self.assertGreater(soft[0], 30)
            self.assertLess(off[0], 5)
            self.assertGreater(brighter[1], sharp[1] + 30)
            self.assertEqual(restored, soft)
            self.assertTrue(all(shot[2] == 0 for shot in result))
