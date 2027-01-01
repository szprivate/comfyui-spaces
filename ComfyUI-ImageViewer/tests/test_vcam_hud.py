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
                    constructor(){ window.socket=this; }
                    send(data){ sent.push(JSON.parse(data)); }
                };
                window.receive = msg=>socket.onmessage({data:JSON.stringify(msg)});
            """)
            page.goto("https://controller.test/?vr#test")
            page.wait_for_function("!!window.socket")
            # Pair before geometry arrives. Repeated lens updates must not request another copy.
            page.evaluate("""() => {
                const settings={type:"settings", mm:35, focus:2, aperture:0, scale:1};
                receive(settings);
                receive(settings);
            }""")
            page.wait_for_function("sent.length>0")
            self.assertEqual(page.evaluate("sent"), [{"action": "scene"}])
            self.assertTrue(page.is_disabled("#vr"))
            page.evaluate("receive({type:'scene', meshes:[{id:-1,color:255,v:[0,0,-1,1,0,-1,0,1,-1]}]})")
            self.assertTrue(page.is_enabled("#vr"))
            self.assertIn("Scene ready", page.inner_text("#status"))
            result = page.evaluate("""async () => {
                const T = await import("/three.module.js");
                const {createLensHud} = await import("/monitor.js");
                const monitor = new T.Group(), changes = [];
                monitor.scale.set(.2,.4,1);
                const hud = createLensHud(T,monitor,msg=>changes.push(msg));
                const settings = {mm:35,focus:5,aperture:0};
                hud.update([0,0,0,-1],10,settings);
                const strip = monitor.children[0];
                const ctx = strip.material.map.image.getContext("2d");
                const active = ctx.getImageData(30,15,1,1).data;
                const below = strip.position.y + strip.scale.y/2 < -.5;
                monitor.visible = false;
                hud.update([0,0,0,-1],500,settings);
                hud.dispose();
                return {changes,below,highlight:active[1]>active[0] && active[3]===255};
            }""")
            self.assertEqual(result, {"changes": [{"mm": 36}], "below": True, "highlight": True})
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
                    inputSources:["left","right"].map(handedness=>({handedness,gripSpace:handedness})),
                    requestReferenceSpace:async()=>({}), updateRenderState(){},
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
                receive({type:"settings",aspect:2,mm:200,filmHeight:18,scale:1,clip:[.1,100],shift:[0,0]});
                // Aim a thin triangle at the centre of the virtual 200 mm lens.
                // The left eye sees the screen centre 11 px right of its own
                // centre because the eye is 3 cm left and the screen 50 cm away.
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
            page.click("#vr")
            page.wait_for_function("sent.some(m=>m.mode==='local')")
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
                const first=sent.find(m=>m.source==="Quest hands");
                receive({type:"origin",raw:first.p,orientation:first.q,p:[0,0,0],q:[0,0,0,1]});
                head=pose(.2);head.position.z=0;
                step(120,frame);
                const pixel=new Uint8Array(4);
                gl.readPixels(171,160,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
                receive({type:"timeline",frame:1,rate:0});
                step(140,frame);
                const moved=new Uint8Array(4);
                gl.readPixels(171,160,1,1,gl.RGBA,gl.UNSIGNED_BYTE,moved);
                // Hold A for two renders. Only the rising edge toggles playback.
                receive({type:"timeline",frame:1,start:0,end:10,playing:false,rate:0});
                const pad={mapping:"xr-standard",buttons:[],axes:[]};
                session.inputSources[1].gamepad=pad;
                pad.buttons[4]={pressed:true};
                step(150,frame);step(155,frame);
                pad.buttons[4].pressed=false;
                const error=gl.getError();
                session.end();
                return {poses:sent.filter(m=>m.source==="Quest hands").map(m=>m.p),
                    pixel:Array.from(pixel),moved:Array.from(moved),error,exit:sent.some(m=>m.mode==="browser")};
            }""")
            self.assertEqual(errors, [])
            self.assertEqual(result["poses"], [[0, 0, -.5]] * 4)
            self.assertEqual(page.evaluate("sent.filter(m=>m.action==='transport')"),
                             [{"action":"transport","command":"toggle"}])
            self.assertTrue(result["exit"])
            self.assertEqual(result["error"], 0)
            self.assertLess(result["moved"][0], 60)
            self.assertGreater(result["pixel"][0], result["pixel"][1] + 30)
            page.click("#ar")
            page.wait_for_function("sent.some(m=>m.mode==='ar')")
            room = page.evaluate("""() => {
                const before=sent.length;
                receive({type:"timeline",frame:0,rate:0});
                step(160,xrFrame);
                session.dispatchEvent(Object.assign(new Event("selectstart"),{inputSource:session.inputSources[1]}));
                step(180,xrFrame);
                const blank=new Uint8Array(4),model=new Uint8Array(4);
                gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,blank);
                // AR places the centre 35 cm lower and 1.3 metres away.
                gl.readPixels(194,109,1,1,gl.RGBA,gl.UNSIGNED_BYTE,model);
                const result={mode,alpha:blank[3],model:model[0],error:gl.getError(),sent:sent.slice(before)};
                session.end();
                return result;
            }""")
            self.assertEqual(errors, [])
            self.assertEqual(room["mode"],"immersive-ar")
            self.assertEqual(room["alpha"],0)
            self.assertGreater(room["model"],80)
            self.assertEqual(room["error"],0)
            self.assertEqual(room["sent"],[])
            # Pinch to open the tab, play, then drag from frame 5 to frame 10.
            page.click("#ar")
            page.wait_for_function("sent.at(-1)?.mode==='ar'")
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
                aim.set(-.11,.26,-1.2);step(210,frame);click();
                aim.set(0,-.07,-1.2);step(230,frame);
                // The expanded bar stays in place while looking towards one end.
                head.orientation.setFromAxisAngle(new T.Vector3(0,1,0),.24);
                step(235,frame);click();
                head.orientation.identity();
                aim.set(0,.01,-1.2);step(245,frame);select("selectstart");
                aim.x=.40;step(260,frame);select("selectend");
                // Hide and enable Camera. Both grips should frame the model
                // without the desktop having sent a VR calibration origin.
                aim.set(.37,.08,-1.2);step(263,frame);click();
                socket.bufferedAmount=5000; // Mode changes must survive a busy link.
                aim.set(.185,.26,-1.2);step(265,frame);click();
                socket.bufferedAmount=0;
                aim.set(0,0,-1);step(275,frame);
                const blank=new Uint8Array(4),screen=new Uint8Array(4);
                gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,blank);
                gl.readPixels(171,160,1,1,gl.RGBA,gl.UNSIGNED_BYTE,screen);
                window.cameraPixels=[blank[3],screen[3],gl.getError()];
                select("squeezestart");step(285,frame);
                gl.readPixels(285,160,1,1,gl.RGBA,gl.UNSIGNED_BYTE,screen);
                window.expandedPixel=screen[3];
                select("squeezeend");step(295,frame);
                gl.readPixels(285,160,1,1,gl.RGBA,gl.UNSIGNED_BYTE,screen);
                window.normalPixel=screen[3];
                click();
                receive({type:"settings",recording:true,aspect:2,mm:200,filmHeight:18,scale:1,clip:[.1,100],shift:[0,0]});
                input.gamepad.buttons[4].pressed=true;
                step(305,frame);click();
                receive({type:"settings",recording:false,aspect:2,mm:200,filmHeight:18,scale:1,clip:[.1,100],shift:[0,0]});
                aim.set(.185,.26,-1.2);step(315,frame);click();
                const count=sent.length;
                step(325,frame);
                window.placedAgain=sent.length===count;
                const events=sent.slice(before);
                session.end();
                return events;
            }""")
            self.assertEqual(errors, [])
            self.assertEqual(page.evaluate("cameraPixels"), [0,255,0])
            self.assertEqual(page.evaluate("[expandedPixel,normalPixel]"), [255,0])
            self.assertTrue(page.evaluate("placedAgain"))
            self.assertEqual([m["mode"] for m in actions if m.get("action")=="preview"], ["ar-local","ar"])
            self.assertEqual([m["action"] for m in actions if m.get("action")!="transport" and "action" in m],
                             ["preview","record","record","preview"])
            poses=[m for m in actions if m.get("source")=="Passthrough hands"]
            self.assertTrue(poses)
            # Original triangle is centred at z=-2, scaled by .8/.3 in the room.
            for pose in poses:
                for v,expect in zip(pose["p"],[-.2*.3/.8,.35*.3/.8,-2+.8*.3/.8]):
                    self.assertAlmostEqual(v,expect,places=5)
            self.assertEqual([m for m in actions if m.get("action")=="transport"],
                             [{"action":"transport","command":"toggle"},
                                      {"action":"transport","command":"seek","frame":5},
                                      {"action":"transport","command":"seek","frame":10}])
            # Start directly in Camera with Touch controllers well below the
            # field of view. Even losing a grip must leave lens controls visible.
            page.click("#arCamera")
            page.wait_for_function("sent.at(-1)?.mode==='ar-local'")
            result = page.evaluate("""() => {
                const head=xrFrame.getViewerPose().transform;
                head.position.x=0;
                let missing=true;
                const low={...xrFrame,getPose:id=>missing && id==="left" ? null : {transform:{
                    position:new DOMPointReadOnly(id==="left"?-.2:.2,-.8,-.25),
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
                pad.axes=[0,0,0,-1];
                step(360,low);
                const live=[pixel(164,160),pixel(164,110),gl.getError()];
                const events=sent.slice(start);
                session.end();
                return {waiting,live,events};
            }""")
            self.assertEqual(errors, [])
            self.assertEqual(result["waiting"], [255,255,0])
            self.assertEqual(result["live"], [255,255,0])
            self.assertTrue(any(m.get("mm")==51 for m in result["events"]))
            pose=next(m for m in result["events"] if m.get("source")=="Passthrough hands")
            self.assertAlmostEqual(pose["p"][1],(-.8+.35)*.3/.8,places=5)
            browser.close()

    def test_director_frame_depth_and_exposure(self):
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
                const {localViewfinder,directorMaterial,updateFrame}=await import("/monitor.js");
                const renderer=new T.WebGLRenderer();
                renderer.setSize(256,256);
                const gl=renderer.getContext();
                const feed=localViewfinder(T,true);
                const stage=new T.Scene(), output=new T.Scene();
                const pose={position:new T.Vector3(),orientation:new T.Quaternion()};
                const camera=new T.OrthographicCamera(-.5,.5,.5,-.5,.01,2);
                camera.position.z=1;
                const frame=new T.Mesh(new T.PlaneGeometry(1,1),directorMaterial(T,feed.texture,feed.depth));
                output.add(frame);
                for(const sign of [-1,1]) {
                    const half=new T.Mesh(new T.PlaneGeometry(1,2),new T.MeshBasicMaterial({color:sign<0?0:0x888888}));
                    half.position.set(.5*sign,0,-1);
                    stage.add(half);
                }
                const props={mm:100,filmHeight:20,aspect:1,scale:2,clip:[.1,100],shift:[0,0]};
                function render(focus,aperture,ev=0,expanded=false) {
                    const settings={...props,focus,aperture,ev,expanded};
                    feed.draw(renderer,stage,frame,{visible:false},pose,settings);
                    updateFrame(frame.material,settings,1);
                    renderer.render(output,camera);
                    const sample=x=>{
                        const pixel=new Uint8Array(4);
                        gl.readPixels(x,128,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
                        return pixel[0];
                    };
                    return [sample(126),sample(200),gl.getError()];
                }
                const shots=[render(2,1.4),render(5,1.4),render(5,0),render(2,1.4,1,true),render(5,1.4)];
                feed.dispose();renderer.dispose();
                return shots;
            }""")
            browser.close()
            sharp, soft, off, brighter, restored = result
            self.assertLess(sharp[0], 5)
            self.assertGreater(soft[0], 30)
            self.assertLess(off[0], 5)
            self.assertGreater(brighter[1], sharp[1] + 30)
            self.assertEqual(restored, soft)
            self.assertTrue(all(shot[2] == 0 for shot in result))
