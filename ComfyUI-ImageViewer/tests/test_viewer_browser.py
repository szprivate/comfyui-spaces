"""The viewer in a real browser, with real pointer input: the dock drag (issue #83) and the Motion tab (issue #84).

Needs Playwright with an installed Edge or Chrome (``channel``), and node for the stub server; skipped without them.
Run: python -m unittest tests.test_viewer_browser
It serves tests/harness/{dock,motion}.html - the REAL viewer js against stubbed ComfyUI scripts - on a free port, so
it never touches a running ComfyUI.
"""
import os
import shutil
import socket
import subprocess
import time
import unittest
import urllib.request

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover
    sync_playwright = None

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
EXAMPLES = os.path.join(ROOT, "..", "agentY-core", "agenty_core", "motion_graphics", "examples")
MG_PANELS = "['motionProps','motionTimeline']"
TITLE_TAB = "motion:D:/out/title_card.mgscene.json"


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@unittest.skipIf(sync_playwright is None or shutil.which("node") is None, "needs playwright and node")
@unittest.skipUnless(os.path.isdir(EXAMPLES), "needs the agentY-core checkout beside this one (example scenes)")
class BrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = _free_port()
        env = dict(os.environ, PORT=str(cls.port))
        cls.server = subprocess.Popen(["node", os.path.join(ROOT, "tests", "harness", "server.mjs"), ROOT], env=env,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{cls.port}/dock.html", timeout=1).read()
                break
            except Exception:
                time.sleep(0.1)
        cls.pw = sync_playwright().start()
        cls.browser = None
        for channel in ("msedge", "chrome", None, "chromium"):
            try:
                if channel == "chromium" and shutil.which("chromium"):
                    cls.browser = cls.pw.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
                    break
                cls.browser = (cls.pw.chromium.launch(channel=channel, headless=True) if channel
                               else cls.pw.chromium.launch(headless=True))
                break
            except Exception:
                continue
        if cls.browser is None:
            cls.tearDownClass()
            raise unittest.SkipTest("no browser for playwright")

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "browser", None):
            cls.browser.close()
        if getattr(cls, "pw", None):
            cls.pw.stop()
        cls.server.terminate()
        cls.server.wait(5)

    def page(self, name):
        pg = self.browser.new_page(viewport={"width": 1500, "height": 950})
        self.addCleanup(pg.close)
        self.errors = []
        pg.on("pageerror", lambda e: self.errors.append(str(e)))
        pg.goto(f"http://127.0.0.1:{self.port}/{name}.html")
        pg.wait_for_function("window.__ready===true", timeout=20000)
        # the stub extension's setup() makes a second, floating viewer: keep it out of the way
        pg.evaluate("()=>{const all=document.querySelectorAll('comfyui-image-viewer-panel'); if(all[1]) all[1].style.display='none'}")
        return pg

    def automation_ui(self, pg):
        return pg.locator(".au-root:visible, .params-panel.au-mode:visible")

    def expand_library(self, root, *sections):
        lib = root.locator(".au-lib")
        for name in sections:
            lib.get_by_text(name, exact=True).click()
        return lib

    def open_automations(self, pg):
        pg.locator('.space-menubar:visible [data-menu="file"]').click()
        pg.get_by_text("Open automation…", exact=True).click()
        dialog = pg.get_by_role("dialog", name="Open automation")
        dialog.wait_for()
        return dialog

    def test_automation_toolbar_and_node_shortcuts(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        first = pg.evaluate("()=>{__panel.newSpaceTab('automation'); return __panel.activeTab}")
        root = self.automation_ui(pg)
        bar = root.locator(".au-bar")
        rail = pg.locator('.ws-tools [data-tools="automation"]:visible')
        tools = rail.get_by_role("button")
        tools.first.wait_for()
        self.assertEqual(tools.count(), 5)
        rail.get_by_role("button", name="Add Agent task node").hover()
        self.assertEqual(pg.locator(".ws-rail-tip.show").inner_text(), "Task")
        pg.mouse.move(0,0)
        for group in (bar, rail):
            self.assertTrue(group.evaluate("""el => [...el.querySelectorAll('button')].every(b =>
                b.getAttribute('aria-label') && b.title && b.querySelector('svg[stroke="currentColor"]').clientWidth === 18
            )"""))
        canvas = root.locator(".au-stage")
        rail.get_by_role("button", name="Add Media node").drag_to(canvas, target_position={"x": 48, "y": 66})
        media = canvas.locator('.au-node[data-kind="files"]')
        media.wait_for()
        self.assertAlmostEqual(media.bounding_box()["x"] - canvas.bounding_box()["x"], 48, delta=2)
        for name in ("ComfyUI Workflow", "Agent task", "If / Else", "Artist approval"):
            rail.get_by_role("button", name="Add " + name + " node").click()
        def nodes():
            return pg.evaluate("()=>__panel._vtState().tabs[__panel.activeTab].graph.nodes.map(n=>n.kind)")
        self.assertEqual(nodes(), ["files","workflow","agent","if","approval"])
        bar.get_by_role("button", name="Undo").click()
        self.assertEqual(nodes()[-1], "if")
        bar.get_by_role("button", name="Run", exact=True).click()
        self.assertFalse(rail.is_visible())
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        rail.get_by_role("button", name="Add Agent task node").click()
        self.assertEqual(nodes(), ["agent"])
        pg.evaluate("key=>__panel.switchTab(key)", first)
        self.assertFalse(rail.is_visible())
        bar.get_by_role("button", name="Build", exact=True).click()
        rail.get_by_role("button", name="Add Artist approval node").click()
        self.assertEqual(nodes(), ["files","workflow","agent","if","approval"])
        # A narrow dock still exposes every command, including icon-only actions.
        bar.evaluate("b=>b.parentElement.style.width='390px'")
        self.assertTrue(bar.evaluate("""b=> b.scrollWidth <= b.clientWidth &&
            [...b.querySelectorAll('button')].every(el=>el.getBoundingClientRect().width >= 24)"""))
        bar.get_by_role("button", name="Roles").click()
        root.get_by_text("Automation roles",exact=True).first.wait_for()
        self.assertEqual(self.errors, [])

    def test_automation_sidebar(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4000)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = root.locator(".au-lib")
        self.assertGreater(lib.locator(".au-section").count(), 10)
        self.assertEqual(lib.locator("details[open]").count(), 0)
        self.assertNotIn("Text / brief", lib.text_content())
        self.assertEqual(lib.get_by_text("String", exact=True).count(), 1)
        self.assertTrue(lib.get_by_text("ComfyUI Workflows / Apps", exact=True).is_visible())
        self.assertFalse(lib.get_by_text("Media", exact=True).is_visible())
        self.expand_library(root, "Sources", "Logic")
        lib.get_by_text("Media", exact=True).click()
        self.assertEqual(lib.locator(".au-section[open]").count(), 2)
        lib.get_by_text("Logic", exact=True).click()
        self.assertEqual(lib.locator(".au-section[open]").count(), 1)
        initial = lib.bounding_box()["width"]
        before = canvas.bounding_box()["width"]
        grip = root.get_by_role("separator", name="Resize node library")
        grip.hover()
        pg.mouse.down()
        pg.mouse.move(grip.bounding_box()["x"]+64, grip.bounding_box()["y"]+70, steps=5)
        pg.mouse.up()
        width = lib.bounding_box()["width"]
        self.assertGreater(width, initial+45)
        self.assertAlmostEqual(canvas.bounding_box()["width"], before-(width-initial), delta=1)
        root.get_by_role("button", name="Minimize node library").click()
        self.assertFalse(lib.is_visible())
        self.assertGreater(canvas.bounding_box()["width"], before+100)
        root.get_by_role("button", name="Show node library").click()
        self.assertAlmostEqual(lib.bounding_box()["width"], width, delta=1)
        self.assertTrue(lib.get_by_text("Media", exact=True).is_visible())
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        self.assertAlmostEqual(lib.bounding_box()["width"], width, delta=1)
        self.assertEqual(lib.locator("details[open]").count(), 0)
        self.assertEqual(self.errors, [])

    def test_automation_open_dialog(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4500)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        dialog = self.open_automations(pg)
        dialog.get_by_text("No automations saved", exact=False).wait_for()
        pg.keyboard.press("Escape")
        dialog.wait_for(state="detached")
        title = root.get_by_label("Automation name")
        title.fill("Plate review")
        title.blur()
        self.expand_library(root, "Sources").get_by_text("Media", exact=True).click()
        root.locator(".au-bar").get_by_role("button", name="Save", exact=True).click()
        root.get_by_text("Saved in this browser", exact=True).wait_for()
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        lib = root.locator(".au-lib")
        self.assertNotIn("Saved automations", lib.text_content())
        self.assertNotIn("Plate review", lib.text_content())
        dialog = self.open_automations(pg)
        search = dialog.get_by_role("searchbox")
        search.fill("missing")
        dialog.get_by_text("No matching automations").wait_for()
        search.fill("PLATE")
        search.press("Enter")
        dialog.wait_for(state="detached")
        root.locator(".au-node[data-kind=files]").wait_for()
        self.assertEqual(title.input_value(), "Plate review")
        self.assertEqual(pg.evaluate("__panel.vtTabsOf('automation').length"), 2)
        self.assertEqual(self.errors, [])

    def test_automation_dock_inspector(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4000)
        pg.evaluate("()=>{__panel.setPanelDocked('params',true); __panel.newSpaceTab('automation')}")
        main = pg.locator(".au-root:visible")
        panel = pg.locator("#params-panel.au-mode:visible")
        self.expand_library(main, "Logic").get_by_text("For",exact=True).click()
        panel.get_by_label("Count",exact=True).fill("6")
        panel.get_by_label("Count",exact=True).blur()
        self.assertIn("6 iterations",main.locator(".au-loops text").text_content())
        self.assertEqual(main.locator(".au-inspector").count(),0)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        self.expand_library(main, "Values").get_by_text("String",exact=True).click()
        self.assertEqual(panel.get_by_label("Node name").input_value(),"String")
        pg.evaluate("()=>__panel.switchTab(__panel.vtTabsOf('automation')[0].key)")
        self.assertEqual(panel.get_by_label("Count",exact=True).input_value(),"6")
        pg.evaluate("()=>__panel.setPanelDocked('params',false)")
        self.assertEqual(main.get_by_label("Count",exact=True).input_value(),"6")
        pg.evaluate("()=>__panel.setPanelDocked('params',true)")
        self.assertEqual(panel.get_by_label("Count",exact=True).input_value(),"6")
        pg.evaluate("()=>__panel.newSpaceTab('viewer')")
        self.assertEqual(panel.count(),0)
        self.assertEqual(self.errors,[])

    def test_automation_from_open_motion_document(self):
        pg = self.motion_page()
        pg.set_default_timeout(4000)
        pg.evaluate("""() => {
            const p = __panel;
            window.original = p._mgActive().editor.getScene();
            p.automationFromDocument();
        }""")
        root = self.automation_ui(pg)
        root.locator(".au-node[data-kind=motion]").wait_for()
        self.assertEqual(root.locator(".au-out").count(), 2)
        self.assertTrue(pg.evaluate("""() => {
            const node=__panel.vtTabsOf("automation")[0].graph.nodes[0];
            return node.data.layers.length === original.layers.length &&
                node.data.layers[0] !== original.layers[0];
        }"""))
        root.locator(".au-bar").get_by_role("button", name="Save", exact=True).click()
        root.get_by_text("Saved in this browser", exact=True).wait_for()
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        dialog = self.open_automations(pg)
        dialog.get_by_text("Reuse a document", exact=True).click()
        dialog.locator(".au-reuse button").click()
        root.locator(".au-node[data-kind=motion]").wait_for()
        self.assertTrue(pg.evaluate("""() => {
            const [a,b]=__panel.vtTabsOf("automation");
            return a.graph.nodes[0].id !== b.graph.nodes[0].id;
        }"""))
        self.assertEqual(self.errors, [])

    def test_automation_history_drop(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.set_viewport_size({"width": 2050, "height": 1100})
        pg.route("**/imageviewer/thumb?*", lambda r: r.fulfill(
            content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"/>'))
        pg.evaluate("""() => {
            const p=__panel;
            Object.assign(p.style,{width:'1980px',height:'980px'});
            const image=name=>({kind:'image',path:'/seq/'+name,name,external:true});
            p.pushHistorySnapshot('viewer:shot',[image('b.png'),image('c.png')]);
            p.pushHistorySnapshot('viewer:shot',[image('a.png')]);
            p.setPanelDocked('history',true);
            p.newSpaceTab('automation');
            p.renderHistoryPanel();
        }""")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        thumbs = pg.locator(".history-thumb:visible")
        thumbs.first.click()
        thumbs.last.click(modifiers=["Shift"])
        self.assertEqual(thumbs.count(), 2)
        self.assertEqual(pg.evaluate("()=>__panel.historySelectionIndices()"), [0, 1])
        self.assertEqual(root.locator(".au-lib").get_by_text("Shots", exact=True).count(), 0)
        self.assertEqual(root.locator(".au-lib").get_by_text("Reference", exact=True).count(), 0)
        canvas.hover(position={"x": 40, "y": 45})
        pg.mouse.wheel(0, 250)
        pg.wait_for_function("""() => __panel.vtTabsOf('automation')[0].el.querySelector('.au-world')
            .style.transform.indexOf('scale(1)') === -1""")
        thumbs.first.drag_to(canvas, target_position={"x": 85, "y": 98})
        source = canvas.locator(".au-media-source")
        self.assertEqual(pg.locator("#viewport.imageviewer-drop-hover").count(), 0)
        self.assertEqual(source.locator(".au-sub").text_content(), "3 files")
        self.assertEqual(root.locator("textarea").input_value(), "/seq/a.png\n/seq/b.png\n/seq/c.png")
        self.assertIn("a.png", source.locator(".au-media-thumb").get_attribute("src"))
        for axis, pos in (("x", 85), ("y", 98)):
            self.assertAlmostEqual(source.bounding_box()[axis] - canvas.bounding_box()[axis], pos, delta=1)
        self.expand_library(root, "Logic").get_by_text("For Each", exact=True).click()
        source.locator(".au-out button").click()
        canvas.locator("[data-kind=each] .au-in button").click()
        pg.evaluate("""() => {
            const g=__panel.vtTabsOf('automation')[0].graph;
            for (const n of g.nodes) g.runs[n.id]={0:{state:'done'}};
        }""")
        thumbs.first.click()
        thumbs.first.drag_to(source)
        self.assertEqual(source.locator(".au-sub").text_content(), "1 file")
        self.assertEqual(root.locator("textarea").input_value(), "/seq/a.png")
        self.assertEqual(canvas.locator(".au-node").count(), 2)
        self.assertEqual(canvas.locator(".au-world path").count(), 1)
        self.assertEqual(pg.evaluate("()=>__panel.vtTabsOf('automation')[0].graph.runs"), {})
        self.assertEqual(self.errors, [])

    def test_automation_drop_hint_cleanup(self):
        pg = self.page("tabs")
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        self.assertTrue(pg.evaluate("""()=>{
            const vp=__panel.viewport, stage=vp.querySelector('.au-stage');
            const dt=new DataTransfer();
            dt.setData('application/x-imageviewer-history','{}');
            const drag=(target,type)=>target.dispatchEvent(new DragEvent(type,{
                dataTransfer:dt, bubbles:true, cancelable:true, composed:true}));
            const visible=()=>vp.classList.contains('imageviewer-drop-hover');
            drag(vp,'dragenter');
            if (!visible()) return false;
            stage.addEventListener('drop',e=>e.stopImmediatePropagation(),{capture:true,once:true});
            drag(stage,'drop');
            if (visible()) return false;
            drag(vp,'dragover');
            if (!visible()) return false;
            drag(__panel.container,'dragend');
            return !visible();
        }"""))
        self.assertEqual(self.errors, [])

    def test_automation_context_pin(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("""async()=>{
            const {app}=await import('/scripts/app.js');
            const p=__panel;
            p._stateContextWatchStop();
            window.changeShot=shot=>{
                app.graph.extra={imageViewerContext:{shot}};
                for(let i=0;i<4;i++) p._stateContextTick(true);
            };
            app.loadGraphData=async()=>{ changeShot('other'); };
            p.pushHistorySnapshot('viewer:shot',[{filename:'plate.png',type:'output'}]);
            window.beforeHistory=p.history;
            p.newSpaceTab('automation');
            window.automationKey=p.activeTab;
        }""")
        pin = pg.locator("#context-pin:visible")
        self.assertEqual(pin.get_attribute("aria-pressed"), "true")
        root = self.automation_ui(pg)
        self.expand_library(root,"ComfyUI Workflows / Apps").get_by_text("ComfyUI Workflow",exact=True).click()
        root.locator("[data-kind=workflow]").dblclick()
        root.get_by_text("Apply workflow", exact=True).wait_for()
        self.assertTrue(pg.evaluate("""()=>!__panel._stateCtxBusy && __panel.history===beforeHistory &&
            __panel.activeTab===automationKey && __panel._stateContextNow()===null"""))
        pg.evaluate("()=>__panel.newSpaceTab('viewer')")
        self.assertEqual(pin.get_attribute("aria-pressed"), "false")
        pg.evaluate("()=>__panel.switchTab(automationKey)")
        self.assertEqual(pin.get_attribute("aria-pressed"), "true")
        pin.click()
        self.assertEqual(pin.get_attribute("aria-pressed"), "false")
        self.assertEqual(pg.evaluate("__panel._stateContextNow().parts.shot"), "other")
        pg.evaluate("()=>changeShot('')")
        pin.click()
        pg.evaluate("()=>{__panel.newSpaceTab('viewer');changeShot('next')}")
        self.assertEqual(pin.get_attribute("aria-pressed"), "true")
        self.assertTrue(pg.evaluate("__panel.history===beforeHistory && !__panel._stateCtxBusy"))
        pin.click()
        pg.evaluate("()=>changeShot('next')")
        pg.wait_for_function("__panel._stateContext?.parts.shot==='next' && !__panel._stateCtxBusy")
        self.assertEqual(self.errors, [])

    def test_automation_history_resolve(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("""() => {
            const fetchApi = window.__fetchApi;
            window.__fetchApi = async (url, opts) => {
                if (url === '/imageviewer/timeline_upload') {
                    const file = opts.body.get("file");
                    if (file.name === "desktop.png" && file.size === 4) return Response.json({path:'/input/edits/desktop.png'});
                }
                if (url !== '/imageviewer/automation') return fetchApi(url,opts);
                const {action,source} = JSON.parse(opts.body);
                if (action === 'resolve' && source.type === 'temp' && source.filename === 'render.png')
                    return Response.json({path:'/out/automation/kept.png'});
                return Response.json({error:'Unavailable media'}, {status:400});
            };
            __panel.newSpaceTab('automation');
        }""")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")

        def drop(target, items):
            target.evaluate("""(el,items) => {
                const dataTransfer = new DataTransfer(), b=el.getBoundingClientRect();
                dataTransfer.setData('application/x-imageviewer-history', JSON.stringify({items}));
                el.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true,
                    clientX:b.left+20,clientY:b.top+20}));
            }""", items)

        drop(canvas, [{"filename": "render.png", "type": "temp"}])
        self.assertEqual(root.locator("textarea").input_value(), "/out/automation/kept.png")
        drop(canvas.locator(".au-media"), [{"path": "/seq/a.png"}, {"filename": "missing.png"}])
        root.locator(".au-status").get_by_text("Unavailable media").wait_for()
        self.assertEqual(root.locator("textarea").input_value(), "/out/automation/kept.png")
        self.assertEqual(canvas.locator(".au-node").count(), 1)
        local = pg.evaluate("""() => __panel._frameForDroppedFile(
            new File(["test"],"desktop.png",{type:"image/png"}),false)""")
        drop(canvas.locator(".au-media"), [local])
        canvas.get_by_text("desktop.png", exact=True).wait_for()
        self.assertEqual(root.locator("textarea").input_value(), "/input/edits/desktop.png")
        self.assertEqual(self.errors, [])

    def test_automation_node_modes(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.on("dialog", lambda d: d.accept())
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = self.expand_library(root, "Sources", "Process & review", "Media tools")
        self.assertNotIn("Agent presets", lib.text_content())
        self.assertNotIn("Sequence QA", lib.text_content())
        mode = root.get_by_role("combobox", name="Mode", exact=True)
        lib.get_by_text("Agent task", exact=True).click()
        mode.select_option("structured")
        preset = root.get_by_role("combobox", name="Preset", exact=True)
        preset.select_option("colourist")
        self.assertEqual(preset.input_value(), "colourist")
        self.assertEqual(root.get_by_label("Task role", exact=True).input_value(), "Colourist")
        lib.get_by_text("Media", exact=True).click()
        media = canvas.locator("[data-kind=files] .au-out button")
        media.drag_to(canvas, target_position={"x": 40, "y": 45})
        search = canvas.get_by_role("combobox", name="Search nodes")
        search.fill("Sequence QA")
        pg.keyboard.press("Enter")
        self.assertEqual(mode.input_value(), "sequence")
        mode.select_option("qa")
        canvas.locator("[data-kind=qa] .au-in .wired").wait_for()
        root.get_by_role("button", name="Undo", exact=True).click()
        canvas.locator("[data-kind=sequence] .au-in .wired").wait_for()
        root.get_by_role("button", name="Redo", exact=True).click()
        canvas.locator("[data-kind=qa] .au-in .wired").wait_for()
        self.assertEqual(self.errors, [])

    def test_automation_multiple_clip_sockets(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = self.expand_library(root,"Edit")
        for _ in range(3):
            lib.get_by_text("Clip",exact=True).click()
        lib.get_by_text("Timeline",exact=True).click()
        clips=canvas.locator("[data-kind=createClip] .au-out button")
        create=canvas.locator("[data-kind=timeline]")
        inputs=create.locator(".au-in button[data-type=clip]")
        self.assertEqual(inputs.count(),2)
        for i in range(3):
            clips.nth(i).drag_to(inputs.nth(i))
        self.assertEqual(inputs.count(),4)
        self.assertEqual(create.locator(".au-in .wired").count(),3)
        pg.keyboard.press("Control+z")
        self.assertEqual(inputs.count(),3)
        pg.keyboard.press("Control+Shift+z")
        self.assertEqual(inputs.count(),4)
        lib.get_by_text("Timeline",exact=True).click()
        root.get_by_role("combobox",name="Mode",exact=True).select_option("append")
        append=canvas.locator("[data-kind=append]")
        create.locator(".au-out button").drag_to(append.locator(".au-in button").first)
        for i in range(2):
            clips.nth(i).drag_to(append.locator(".au-head"))
        self.assertEqual(append.locator(".au-in .wired").count(),3)
        self.assertEqual(append.locator(".au-in button[data-type=clip]").count(),3)
        self.assertEqual(self.errors,[])

    def test_automation_copy_and_alt_drag(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas=root.locator(".au-stage")
        lib=self.expand_library(root,"Values")
        lib.get_by_text("String",exact=True).click()
        lib.get_by_text("String tools",exact=True).click()
        canvas.locator("[data-kind=string] .au-out button").drag_to(canvas.locator("[data-kind=join] .au-in button").first)
        nodes=canvas.locator(".au-node")
        wires=canvas.locator(".au-world > svg > path")
        box=canvas.bounding_box()
        pg.keyboard.down("Shift")
        pg.mouse.move(box["x"]+4,box["y"]+4)
        pg.mouse.down()
        pg.mouse.move(box["x"]+box["width"]-5,box["y"]+box["height"]-5,steps=6)
        pg.mouse.up()
        pg.keyboard.up("Shift")
        self.assertEqual(canvas.locator(".au-node.selected").count(),2)
        pg.keyboard.press("Control+c")
        head=canvas.locator(".au-head").first
        old=head.bounding_box()
        pg.keyboard.down("Alt")
        head.click()
        self.assertEqual(nodes.count(),2)
        pg.mouse.move(old["x"]+20,old["y"]+12)
        pg.mouse.down()
        pg.mouse.move(old["x"]+35,old["y"]+145,steps=6)
        pg.keyboard.press("Escape")
        pg.mouse.up()
        self.assertEqual(nodes.count(),2)
        pg.mouse.move(old["x"]+20,old["y"]+12)
        pg.mouse.down()
        pg.mouse.move(old["x"]+35,old["y"]+145,steps=6)
        pg.mouse.up()
        pg.keyboard.up("Alt")
        self.assertEqual(nodes.count(),4)
        self.assertEqual(wires.count(),2)
        self.assertAlmostEqual(head.bounding_box()["x"],old["x"],delta=1)
        self.assertAlmostEqual(canvas.locator(".au-head").nth(2).bounding_box()["y"],old["y"]+133,delta=1)
        pg.keyboard.press("Control+z")
        self.assertEqual(nodes.count(),2)
        self.assertEqual(wires.count(),1)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        canvas.hover(position={"x":300,"y":240})
        pg.keyboard.press("Control+v")
        self.assertEqual(nodes.count(),2)
        self.assertEqual(wires.count(),1)
        pg.keyboard.press("Control+d")
        self.assertEqual(nodes.count(),4)
        self.assertEqual(wires.count(),2)
        pg.keyboard.press("Control+z")
        self.assertEqual(nodes.count(),2)
        pg.locator('.space-menubar:visible [data-menu="edit"]').click()
        pg.get_by_text("Paste",exact=True).click()
        self.assertEqual(nodes.count(),4)
        self.assertEqual(wires.count(),2)
        self.assertEqual(self.errors,[])

    def test_automation_canvas_picker(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4500)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        search = canvas.get_by_role("combobox", name="Search nodes")
        options = canvas.get_by_role("option")
        pg.keyboard.press("Tab")
        search.wait_for()
        self.assertTrue(search.evaluate("e => e.matches(':focus')"))
        self.assertNotIn("Manage workflows…", options.all_inner_texts())
        pg.keyboard.type("missing")
        pg.keyboard.press("Enter")
        canvas.get_by_text("No matching nodes").wait_for()
        pg.keyboard.press("Escape")
        search.wait_for(state="detached")
        self.assertEqual(canvas.locator(".au-node").count(), 0)

        # Zoom before placing the first node, including over the empty-state hint.
        canvas.hover(position={"x": 45, "y": 45})
        pg.mouse.wheel(0, 250)
        pg.wait_for_function("""() => __panel.vtTabsOf('automation')[0].el.querySelector('.au-world')
            .style.transform.indexOf('scale(1)') === -1""")
        transform = canvas.locator(".au-world").evaluate("e => e.style.transform")
        canvas.dblclick(position={"x": 70, "y": 255})
        search.fill("media")
        canvas.get_by_role("option", name="Media", exact=True).click()
        node = canvas.locator('[data-kind="files"]')
        node.wait_for()
        self.assertEqual(canvas.locator(".au-world").evaluate("e => e.style.transform"), transform)
        for axis, pos in (("x", 70), ("y", 255)):
            self.assertAlmostEqual(node.bounding_box()[axis] - canvas.bounding_box()[axis], pos, delta=1)

        canvas.hover(position={"x": 330, "y": 95})
        pg.keyboard.press("Tab")
        pg.keyboard.type("qa")
        self.assertEqual(options.all_inner_texts(), ["Shot QA", "Sequence QA", "Technical QA"])
        pg.keyboard.press("ArrowDown")
        pg.keyboard.press("Enter")
        review = canvas.locator('[data-kind="sequence"]')
        review.wait_for()
        self.assertAlmostEqual(review.bounding_box()["x"] - canvas.bounding_box()["x"], 330, delta=1)
        review.locator(".au-head").dblclick()
        self.assertEqual(search.count(), 0)
        root.get_by_role("button", name="Add node", exact=True).click()
        search.wait_for()
        canvas.click(position={"x": 30, "y": 30})
        search.wait_for(state="detached")
        self.assertEqual(canvas.locator(".au-node").count(), 2)
        self.assertEqual(self.errors, [])

    def test_automation_picker_placement(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4500)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        root.get_by_role("button", name="Add node", exact=True).click()
        pg.keyboard.press("Enter")
        pg.keyboard.press("Tab")
        pg.keyboard.type("media")
        pg.keyboard.press("Enter")
        shots = canvas.locator('[data-kind="files"]').first.bounding_box()
        ref = canvas.locator('[data-kind="files"]').last.bounding_box()
        self.assertGreater(ref["y"], shots["y"] + shots["height"])

        # A menu and the resulting node should both be reachable at the bottom right.
        box = canvas.bounding_box()
        canvas.dblclick(position={"x": box["width"] - 4, "y": box["height"] - 4})
        menu = canvas.locator(".au-node-menu").bounding_box()
        pg.keyboard.type("approval")
        pg.keyboard.press("Enter")
        node = canvas.locator('[data-kind="approval"]').bounding_box()
        for item in (menu, node):
            self.assertLessEqual(item["x"] + item["width"], box["x"] + box["width"])
            self.assertLessEqual(item["y"] + item["height"], box["y"] + box["height"])
        self.assertEqual(self.errors, [])

    def test_automation_pan_zoom_and_frame(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4500)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        root.get_by_text("Review a sequence", exact=True).click()

        def view():
            return canvas.evaluate("""e => {
                const m = new DOMMatrix(getComputedStyle(e.querySelector('.au-world')).transform);
                return [m.e,m.f,m.a];
            }""")

        def drag(x, y, button="left"):
            pg.mouse.move(x, y)
            pg.mouse.down(button=button)
            pg.mouse.move(x + 32, y + 24, steps=5)
            pg.mouse.up(button=button)

        original = view()
        r = canvas.bounding_box()
        x, y = r["x"] + 20, r["y"] + 20
        drag(x, y)
        pg.keyboard.down("Alt")
        drag(x, y)
        pg.keyboard.up("Alt")
        # A middle-button pan can start even on a different node's header.
        header = root.locator(".au-head", has_text="Look frame").bounding_box()
        drag(header["x"]+10, header["y"]+10, "middle")
        before = view()
        self.assertAlmostEqual(before[0]-original[0], 96, delta=1)
        self.assertAlmostEqual(before[1]-original[1], 72, delta=1)
        self.assertEqual(root.locator(".au-node.selected").get_attribute("data-kind"), "files")
        canvas.hover(position={"x": 180, "y": 120})
        pg.mouse.wheel(0, -300)
        pg.wait_for_function("""s => {
            const world = __panel.vtTabsOf('automation')[0].el.querySelector('.au-world');
            return new DOMMatrix(getComputedStyle(world).transform).a > s;
        }""", arg=before[2])
        after = view()
        self.assertAlmostEqual(after[2]/before[2], 1.568312, places=4)  # Comp's exp(0.45)
        for i, pointer in enumerate((180, 120)):
            self.assertAlmostEqual((pointer-before[i])/before[2], (pointer-after[i])/after[2], delta=1)
        # Wheel scrolling the node list leaves the graph alone.
        pg.keyboard.press("Tab")
        canvas.locator(".au-node-list").hover()
        pg.mouse.wheel(0, 250)
        pg.wait_for_function("""() => __panel.vtTabsOf('automation')[0].el.querySelector('.au-node-list').scrollTop > 0""")
        self.assertEqual(view(), after)
        pg.keyboard.press("Escape")
        pg.keyboard.press("f")
        self.assertEqual(view(), original)
        self.assertEqual(root.locator(".au-node.selected").get_attribute("data-kind"), "files")
        canvas.click(position={"x": 10, "y": 10})
        self.assertEqual(root.locator(".au-node.selected").count(), 0)
        drag(x, y)
        self.expand_library(root, "Sources").get_by_text("Variations", exact=True).click()
        self.assertEqual(view()[2], original[2], "Adding from the library preserves manual zoom")
        self.assertEqual(self.errors, [])

    def test_automation_typed_values(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.on("dialog", lambda d: d.accept())
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        lib = self.expand_library(root, "Values", "Math & comparison")
        for label in ("Int", "String", "Compare", "Combo", "Boolean Logic", "String tools"):
            lib.get_by_text(label,exact=True).wait_for()
        lib.get_by_text("Float",exact=True).click()
        value = root.locator(".au-inspector input[type=number]")
        value.fill("2.5")
        value.blur()
        lib.get_by_text("Math",exact=True).click()
        root.get_by_role("combobox",name="Operation").select_option("multiply")
        root.locator("[data-kind=float] .au-out button").click()
        root.locator("[data-kind=math] .au-in button").first.click()
        value.fill("4")
        value.blur()
        lib.get_by_text("Boolean",exact=True).click()
        root.get_by_role("combobox",name="Value").select_option("false")
        root.get_by_text("Run all", exact=True).click()
        root.get_by_text("Complete", exact=True).wait_for()
        self.assertEqual(root.locator(".au-runs .au-filename").all_inner_texts(), ["2.5","10","false"])
        self.assertEqual(self.errors, [])

    def test_automation_marquee_preview_and_edges(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = self.expand_library(root, "Values")
        for label in ("Int", "String", "Float"):
            lib.get_by_text(label,exact=True).click()
        nodes=canvas.locator(".au-node")
        selected=canvas.locator(".au-node.selected")
        def kinds():
            return selected.evaluate_all("nodes=>nodes.map(n=>n.dataset.kind)")

        # Pan and zoom before testing the actual screen bounds in reverse.
        canvas.hover(position={"x":12,"y":12})
        pg.mouse.down()
        pg.mouse.move(canvas.bounding_box()["x"]+29,canvas.bounding_box()["y"]+29,steps=3)
        pg.mouse.up()
        canvas.hover()
        zoom=canvas.locator(".au-world").evaluate("el=>el.style.transform")
        pg.mouse.wheel(0,420)
        pg.wait_for_function("""old=>__panel.vtTabsOf('automation')[0].el.querySelector('.au-world').style.transform!==old""",arg=zoom)
        a,b,c=[n.bounding_box() for n in nodes.all()]
        x,y=b["x"]+b["width"]+12,b["y"]+b["height"]+12
        pg.keyboard.down("Shift")
        pg.mouse.move(x,y)
        pg.mouse.down()
        pg.mouse.move(a["x"]-8,a["y"]-8,steps=4)
        self.assertEqual(kinds(),["int","string"])
        pg.mouse.move(b["x"]-6,b["y"]+10,steps=3)
        self.assertEqual(kinds(),["string"])
        pg.keyboard.press("Escape")
        pg.mouse.up()
        self.assertEqual(kinds(),["float"])
        self.assertEqual(canvas.locator(".au-marquee").count(),0)

        # A grazing edge counts even when the pointer lands on a rounded pixel.
        pg.mouse.move(a["x"]-12,a["y"]-12)
        pg.mouse.down()
        pg.mouse.move(a["x"]+20,a["y"]-1,steps=3)
        pg.mouse.up()
        self.assertEqual(kinds(),["int"])
        pg.keyboard.down("Control")
        pg.mouse.move(x,y)
        pg.mouse.down()
        pg.mouse.move(b["x"]-8,b["y"]-8,steps=3)
        pg.mouse.up()
        pg.keyboard.up("Control")
        pg.keyboard.up("Shift")
        self.assertEqual(kinds(),["int","string"])
        # Keep Shift down on a selected header while moving both nodes.
        pg.keyboard.down("Shift")
        pg.mouse.move(a["x"]+12,a["y"]+8)
        pg.mouse.down()
        pg.mouse.move(a["x"]+12,a["y"]+30,steps=4)
        pg.mouse.up()
        pg.keyboard.up("Shift")
        self.assertEqual(kinds(),["int","string"])
        for i,box in enumerate([a,b,c]):
            self.assertAlmostEqual(nodes.nth(i).bounding_box()["y"],box["y"]+(22 if i<2 else 0),delta=1)
        nodes.nth(1).locator(".au-sub").click()
        self.assertEqual(kinds(),["string"])
        self.assertEqual(self.errors,[])

    def test_automation_shift_click_and_group_drag(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = self.expand_library(root,"Values")
        for label in ("Int","String","Float"):
            lib.get_by_text(label,exact=True).click()
        nodes=canvas.locator(".au-node")
        selected=canvas.locator(".au-node.selected")
        first,second,third=nodes.all()
        first.locator(".au-sub").click()
        second.locator(".au-head").click(modifiers=["Shift"])
        third.locator(".au-sub").click(modifiers=["Shift"])
        self.assertEqual(selected.count(),3)
        second.locator(".au-sub").click(modifiers=["Shift"])
        self.assertEqual(selected.count(),2)
        self.assertEqual(root.get_by_text("2 nodes selected",exact=True).count(),1)
        before=[n.bounding_box() for n in nodes.all()]
        first.locator(".au-sub").hover()
        pg.mouse.down()
        box=first.locator(".au-sub").bounding_box()
        pg.mouse.move(box["x"]+box["width"]/2,box["y"]+box["height"]/2+36,steps=4)
        pg.mouse.up()
        for i,n in enumerate(nodes.all()):
            self.assertAlmostEqual(n.bounding_box()["y"],before[i]["y"]+(0 if i==1 else 36),delta=1)
        self.assertEqual(selected.count(),2)
        first.locator(".au-head").click(modifiers=["Shift"])
        self.assertEqual(selected.get_attribute("data-kind"),"float")
        self.assertEqual(root.get_by_label("Node name",exact=True).input_value(),"Float")
        third.locator(".au-head").click(modifiers=["Shift"])
        self.assertEqual(selected.count(),0)
        pg.keyboard.press("Delete")
        self.assertEqual(nodes.count(),3)
        self.assertEqual(self.errors,[])

    def test_automation_logic_and_marquee(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.on("dialog", lambda d: d.accept())
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = self.expand_library(root, "Logic")
        for label in ("If / Else", "For Each", "Merge", "For"):
            lib.get_by_text(label, exact=True).wait_for()
        lib.get_by_text("For", exact=True).click()
        root.get_by_label("Count", exact=True).fill("4")
        root.get_by_label("Count", exact=True).blur()
        root.get_by_text("Run all", exact=True).click()
        root.get_by_text("Complete", exact=True).wait_for()
        self.assertEqual(root.locator(".au-state").count(), 4)
        root.get_by_role("button", name="Build", exact=True).click()
        lib.get_by_text("For Each", exact=True).click()
        root.get_by_label("Item type").select_option("text")
        outer_mark = canvas.locator("[data-kind=for] .au-loop-mark")
        color = outer_mark.evaluate("el => el.style.backgroundColor")
        canvas.locator("[data-kind=for] .au-out button").first.click()
        canvas.locator("[data-kind=each] .au-in button").click()
        self.assertEqual(canvas.locator(".au-world path").count(), 1)
        self.assertEqual(canvas.locator(".au-loops polygon").count(), 2)
        self.assertEqual(outer_mark.evaluate("el => el.style.backgroundColor"), color)
        colors = canvas.locator("[data-kind=each] .au-loop-mark").evaluate_all("els => els.map(el => el.style.backgroundColor)")
        self.assertEqual(len(set(colors)), 2)
        self.assertIn(color, colors)
        nodes = canvas.locator(".au-node")
        bounds = canvas.bounding_box()
        first, second = [nodes.nth(i).bounding_box() for i in range(2)]
        for idx, box in enumerate([first, second]):
            pg.mouse.move(box["x"]+10, bounds["y"]+5)
            pg.keyboard.down("Shift")
            if idx:
                pg.keyboard.down("Control")
            pg.mouse.down()
            pg.mouse.move(box["x"]+40, box["y"]+30, steps=4)
            self.assertEqual(canvas.locator(".au-marquee").count(), 1)
            pg.mouse.up()
            pg.keyboard.up("Shift")
            pg.keyboard.up("Control")
            self.assertEqual(canvas.locator(".au-node.selected").count(), idx+1)
        pg.mouse.move(first["x"]+30, first["y"]+10)
        pg.mouse.down()
        pg.mouse.move(first["x"]+45, first["y"]+35, steps=4)
        pg.mouse.up()
        for i, box in enumerate([first, second]):
            self.assertAlmostEqual(nodes.nth(i).bounding_box()["y"], box["y"]+25, delta=1)
        pg.keyboard.press("Delete")
        self.assertEqual(nodes.count(), 0)
        self.assertEqual(canvas.locator(".au-world path").count(), 0)
        self.assertEqual(canvas.locator(".au-loops g").count(), 0)
        self.assertEqual(self.errors, [])

    def test_automation_loop_brackets(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        self.expand_library(root, "Logic", "Process & review")
        for label in ("For Each", "Quality review", "Quality review"):
            root.locator(".au-lib").get_by_text(label, exact=True).click()
        root.get_by_role("combobox", name="Mode", exact=True).select_option("sequence")
        loop = canvas.locator("[data-kind=each]")
        qa = canvas.locator("[data-kind=qa]")
        seq = canvas.locator("[data-kind=sequence]")
        qa.locator(".au-out button").first.click()
        seq.locator(".au-in button").first.click()
        loop.locator(".au-out button").first.click()
        qa.locator(".au-in button").first.click()
        loop.locator(".au-head").click()
        count = root.get_by_label("Repeats per item", exact=True)
        count.fill("4")
        count.blur()
        self.assertIn("4 per item", canvas.locator(".au-loops text").text_content())
        self.assertEqual(canvas.locator(".au-loops polyline").count(), 2)
        self.assertEqual(qa.locator(".au-loop-mark").count(), 1)
        self.assertEqual(seq.locator(".au-loop-mark").count(), 0)
        area = canvas.locator(".au-loops polygon")
        self.assertEqual(area.evaluate("el => getComputedStyle(el).pointerEvents"), "none")
        before = area.bounding_box()
        self.assertLess(before["x"], loop.bounding_box()["x"])
        self.assertLess(before["x"]+before["width"], seq.bounding_box()["x"])
        root.get_by_text("Select loop · 2 nodes", exact=True).click()
        self.assertEqual(canvas.locator(".au-node.selected").count(), 2)
        head = qa.locator(".au-head").bounding_box()
        pg.mouse.move(head["x"]+10, head["y"]+10)
        pg.mouse.down()
        pg.mouse.move(head["x"]+10, head["y"]+55, steps=4)
        self.assertAlmostEqual(area.bounding_box()["y"], before["y"]+45, delta=1)
        pg.mouse.up()
        qa.locator(".au-in button").first.click()
        self.assertEqual(qa.locator(".au-loop-mark").count(), 0)
        self.assertLess(area.bounding_box()["width"], before["width"])
        loop.locator(".au-head").click()
        pg.keyboard.press("Delete")
        self.assertEqual(area.count(), 0)
        self.assertEqual(canvas.locator(".au-node").count(), 2)
        self.assertEqual(self.errors, [])

    def test_automation_canvas_delete(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4500)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        root.get_by_text("Review a sequence", exact=True).click()
        nodes = root.locator(".au-node")
        self.assertEqual(nodes.count(), 4)
        # Typing in inspector fields and the menu must never remove graph nodes.
        field = root.locator("textarea")
        field.fill("test")
        field.press("Backspace")
        self.assertEqual(field.input_value(), "tes")
        field.press("Tab")
        self.assertEqual(root.locator(".au-node-menu").count(), 0)
        root.locator(".au-head", has_text="Sequence QA").click()
        pg.keyboard.press("Tab")
        pg.keyboard.press("Delete")
        pg.keyboard.press("Escape")
        self.assertEqual(nodes.count(), 4)
        # The QA node has two inputs and two outputs. Only downstream runs expire.
        pg.evaluate("""() => {
            const g = __panel.vtTabsOf("automation")[0].graph;
            for (const n of g.nodes) g.runs[n.id] = {0:{state:"done"}};
        }""")
        pg.keyboard.press("Delete")
        self.assertEqual(nodes.count(), 3)
        self.assertEqual(root.locator(".au-world path").count(), 0)
        self.assertEqual(pg.evaluate("""() => {
            const g = __panel.vtTabsOf("automation")[0].graph;
            return g.nodes.filter(n => n.id in g.runs).map(n => n.kind);
        }"""), ["files", "files"])
        root.locator(".au-head", has_text="Look frame").click()
        pg.keyboard.press("Backspace")
        self.assertEqual(nodes.count(), 2)
        root.get_by_role("button", name="Run", exact=True).click()
        pg.keyboard.press("Tab")
        self.assertEqual(root.locator(".au-node-menu").count(), 0)
        root.get_by_role("button", name="Build", exact=True).click()
        self.assertEqual(nodes.count(), 2)
        self.assertEqual(self.errors, [])

    def test_automation_workflow_library(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("""async () => {
            // Start with an existing library from before workflow approval.
            await new Promise((resolve,reject) => {
                const req = indexedDB.open("Spaces.Automation.default",1);
                req.onupgradeneeded = () => req.result.createObjectStore("graphs",{keyPath:"id"})
                    .put({id:"old",name:"Previous automation",nodes:[{kind:"workflow",name:"Agent draft"}]});
                req.onsuccess = () => {req.result.close(); resolve()};
                req.onerror = () => reject(req.error);
            });
            window.requests=[];
            const prev=window.__fetchApi;
            window.__fetchApi=async (url,...args) => {
                if (url.startsWith("/userdata?dir=workflows")) {
                    requests.push("list");
                    return Response.json([{path:"agent/draft.json"},{path:"team/look.json"}]);
                }
                if (url.startsWith("/userdata/")) {
                    requests.push(decodeURIComponent(url));
                    return Response.json({
                        1:{class_type:"LoadImage",inputs:{image:"first.png"}},
                        2:{class_type:"SaveImage",inputs:{images:["1",0]}}
                    });
                }
                return prev(url,...args);
            };
            __panel.newSpaceTab("automation");
        }""")
        root = self.automation_ui(pg)
        lib = root.locator(".au-lib")
        self.assertNotIn("Previous automation", lib.text_content())
        self.assertNotIn("draft", lib.inner_text().lower())
        self.assertNotIn("look.json", lib.inner_text())
        pg.keyboard.press("Tab")
        menu = root.locator(".au-node-menu")
        self.assertNotIn("draft", menu.inner_text().lower())
        self.assertNotIn("look.json", menu.inner_text())
        pg.keyboard.press("Escape")
        self.assertEqual(pg.evaluate("requests"), [])
        self.expand_library(root, "ComfyUI Workflows / Apps")
        lib.get_by_text("Manage workflows…", exact=True).click()
        root.get_by_placeholder("Find a workflow").fill("look")
        row = root.locator(".au-choice", has_text="team/look.json")
        row.get_by_role("button", name="Approve", exact=True).click()
        approved = lib.get_by_text("team/look.json", exact=True)
        approved.wait_for()
        self.assertEqual(pg.evaluate("requests"), ["list", "/userdata/workflows/team/look.json"])
        self.assertEqual(root.locator(".au-node").count(), 0)
        # The source file is no longer available. The approved node still works.
        pg.reload()
        pg.wait_for_function("window.__ready")
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        self.expand_library(root, "ComfyUI Workflows / Apps")
        approved.wait_for()
        root.locator(".au-stage").focus()
        pg.keyboard.press("Tab")
        menu.get_by_text("team/look.json", exact=True).click()
        root.locator(".au-node").wait_for()
        self.assertEqual(pg.evaluate("__panel.vtTabsOf('automation')[0].graph.nodes[0].data.graph[1].inputs.image"),
                         "first.png")
        lib.get_by_text("Manage workflows…", exact=True).click()
        row.get_by_role("button", name="Remove").click()
        approved.wait_for(state="detached")
        self.assertEqual(root.locator(".au-node").count(), 1)
        root.locator(".au-manage").get_by_text("Done").click()
        root.get_by_text("Approve for library", exact=True).click()
        lib.get_by_text("look", exact=True).wait_for()
        self.assertEqual(self.errors, [])

    def test_automation_official_templates(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        requests = []

        def template(route):
            name = route.request.url.split("/")[-1]
            requests.append(name)
            if name == "index.json":
                route.fulfill(json=[
                    {"moduleName": "default", "title": "Video", "templates": [
                        {"name": "motion", "title": "Make video", "tags": ["animation"]},
                        {"name": "upscale", "title": "Upscale"}]},
                    {"moduleName": "custom", "title": "Extension", "templates": [{"name": "draft"}]}])
            else:
                route.fulfill(json={"1": {"class_type": "SaveImage", "inputs": {"images": ["2", 0]}},
                                    "2": {"class_type": "LoadImage", "inputs": {"image": "frame.png"}}})

        pg.route("**/templates/**", template)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        catalog = root.locator(".au-templates")
        self.assertFalse(catalog.evaluate("e => e.open"))
        self.assertEqual(requests, [])
        self.expand_library(root, "ComfyUI Workflows / Apps")
        catalog.get_by_text("Official ComfyUI templates", exact=True).click()
        catalog.get_by_text("Video (2)", exact=True).wait_for()
        self.assertNotIn("Extension", catalog.inner_text())
        catalog.get_by_placeholder("Find a template").fill("animation")
        self.assertEqual(catalog.locator(".au-item").all_inner_texts(), ["Make video"])
        self.assertEqual(requests, ["index.json"])
        catalog.get_by_text("Make video", exact=True).click()
        root.locator(".au-node[data-kind=workflow]").wait_for()
        self.assertEqual(requests, ["index.json", "motion.json"])
        self.assertNotIn("Make video", root.locator(".au-section > .au-item").all_inner_texts())
        self.assertEqual(self.errors, [])

    def test_automation_wire_drag_and_undo(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = self.expand_library(root, "Sources", "Process & review")
        lib.get_by_text("Media", exact=True).click()
        lib.get_by_text("Quality review", exact=True).click()
        source = canvas.locator("[data-kind=files] .au-out button")
        target = canvas.locator("[data-kind=qa] .au-in button").first
        wires = canvas.locator(".au-world path")
        source.drag_to(target)
        self.assertEqual(wires.count(),1)
        pg.keyboard.press("Control+z")
        self.assertEqual(wires.count(),0)
        pg.keyboard.press("Control+Shift+z")
        self.assertEqual(wires.count(),1)
        target.click()
        self.assertEqual(wires.count(),0)
        target.drag_to(source)
        self.assertEqual(wires.count(),1)
        target.click()
        target.drag_to(canvas,target_position={"x":130,"y":40})
        search = canvas.get_by_role("combobox",name="Search nodes")
        search.wait_for()
        self.assertEqual(canvas.get_by_role("option",name="Int",exact=True).count(),0)
        canvas.get_by_role("option",name="Media",exact=True).click()
        canvas.locator("[data-kind=files]").nth(1).wait_for()
        self.assertEqual(wires.count(),1)
        root.get_by_role("button",name="Undo",exact=True).click()
        self.assertEqual(canvas.locator("[data-kind=files]").count(),1)
        self.assertEqual(wires.count(),0)
        root.get_by_role("button",name="Redo",exact=True).click()
        self.assertEqual(wires.count(),1)
        canvas.locator("[data-kind=files] .au-out button").first.drag_to(canvas,target_position={"x":650,"y":32})
        search.fill("For Each")
        pg.keyboard.press("Enter")
        canvas.locator("[data-kind=each]").wait_for()
        self.assertEqual(wires.count(),2)
        pg.keyboard.press("Control+z")
        self.assertEqual(wires.count(),1)
        self.assertEqual(canvas.locator("[data-kind=each]").count(),0)
        source.first.drag_to(canvas,target_position={"x":650,"y":32})
        search.press_sequentially("ComfyUI Workflow")
        self.assertEqual(canvas.get_by_role("option").count(),4)
        canvas.get_by_role("option",name="ComfyUI Workflow · Video").click()
        canvas.locator("[data-kind=workflow] .au-in").get_by_text("Video").wait_for()
        self.assertEqual(wires.count(),2)
        pg.keyboard.press("Control+z")
        self.assertEqual(wires.count(),1)
        self.assertEqual(canvas.locator("[data-kind=workflow]").count(),0)
        self.assertEqual(self.errors,[])

    def test_automation_swap_selection(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = self.expand_library(root, "Values")
        for name in ("String","String tools","String tools"):
            lib.get_by_text(name,exact=True).click()
        src = canvas.locator("[data-kind=string] .au-out button")
        joins = canvas.locator("[data-kind=join]")
        for card in joins.all():
            src.drag_to(card.locator(".au-in button").first)
        box = canvas.bounding_box()
        pg.keyboard.down("Shift")
        pg.mouse.move(box["x"]+4,box["y"]+4)
        pg.mouse.down()
        pg.mouse.move(box["x"]+box["width"]-5,box["y"]+box["height"]-5,steps=6)
        pg.mouse.up()
        pg.keyboard.up("Shift")
        self.assertEqual(canvas.locator("[data-kind=join].selected").count(),2)
        pg.keyboard.press("Shift+x")
        for card in joins.all():
            self.assertIn("wired",card.locator(".au-in button").nth(1).get_attribute("class"))
        pg.keyboard.press("Control+z")
        for card in joins.all():
            self.assertIn("wired",card.locator(".au-in button").first.get_attribute("class"))
        self.assertEqual(self.errors,[])

    def test_automation_comp_wire_gestures(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4500)
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root=self.automation_ui(pg)
        canvas=root.locator(".au-stage")
        lib = self.expand_library(root, "Sources", "Process & review", "Pipeline")
        for name in ("Media","Quality review","Approval","Checkpoint"):
            lib.get_by_text(name,exact=True).click()
        media=canvas.locator("[data-kind=files]")
        qa=canvas.locator("[data-kind=qa]")
        approval=canvas.locator("[data-kind=approval]")
        wires=canvas.locator(".au-world path")
        start=media.locator(".au-out button")
        end=qa.locator(".au-in button").first
        start.drag_to(qa.locator(".au-head"))
        self.assertEqual(wires.count(),1)
        end.drag_to(approval.locator(".au-head"))
        self.assertEqual(wires.count(),1)
        self.assertEqual(qa.locator(".au-in .wired").count(),0)
        active=approval.locator(".au-in .wired")
        active.drag_to(canvas,target_position={"x":30,"y":36})
        self.assertEqual(wires.count(),0)
        self.assertEqual(canvas.locator(".au-node-menu").count(),0)
        pg.keyboard.press("Control+z")
        active.drag_to(end)
        self.assertEqual(wires.count(),1)
        self.assertEqual(qa.locator(".au-in .wired").count(),1)
        qa.locator(".au-out button").first.drag_to(approval.locator(".au-in button").first)
        self.assertEqual(wires.count(),2)

        def midpoint(path):
            return path.evaluate("""p=>{
                const q=p.getPointAtLength(p.getTotalLength()/2).matrixTransform(p.getScreenCTM());
                return [q.x,q.y];
            }""")

        # A red stroke cuts multiple different edges as one undoable edit.
        a,b=[midpoint(wires.nth(i)) for i in range(2)]
        pg.keyboard.down("y")
        pg.mouse.move(a[0],a[1]-65)
        pg.mouse.down()
        pg.mouse.move(a[0],a[1]+65,steps=4)
        pg.mouse.move(b[0],b[1]+65,steps=4)
        pg.mouse.move(b[0],b[1]-65,steps=4)
        self.assertEqual(canvas.locator("path.cut").count(),2)
        pg.mouse.up()
        pg.keyboard.up("y")
        self.assertEqual(wires.count(),0)
        pg.keyboard.press("Control+z")
        self.assertEqual(wires.count(),2)

        # Drag the centre of a free node onto an existing wire.
        free=canvas.locator("[data-kind=checkpoint]")
        rect=free.bounding_box()
        head=free.locator(".au-head").bounding_box()
        x,y=midpoint(wires.first)
        pg.mouse.move(rect["x"]+rect["width"]/2,head["y"]+10)
        pg.mouse.down()
        pg.mouse.move(x,y+head["y"]+10-rect["y"]-rect["height"]/2,steps=6)
        self.assertEqual(canvas.locator("path.hot").count(),1)
        pg.mouse.up()
        self.assertEqual(wires.count(),3)
        pg.keyboard.press("Control+z")
        self.assertEqual(wires.count(),2)
        self.assertAlmostEqual(free.bounding_box()["x"],rect["x"],delta=1)
        self.assertEqual(self.errors,[])

    def test_automation_workflow_editor_and_loop(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.on("dialog",lambda d:d.accept())
        pg.evaluate("""async () => {
            const {app}=await import('/scripts/app.js');
            window.tabs=app.extensionManager.workflow={activeWorkflow:{filename:"Other"}};
            app.loadGraphData=async (ui,clean,restore,name)=>{
                window.opened=ui;
                tabs.activeWorkflow=window.editing={filename:name};
                app.graph={_nodes:ui.nodes,add(node){this._nodes.push(node);}};
            };
            window.LiteGraph={createNode:type=>({type,id:1})};
            app.graphToPrompt=async()=>({workflow:opened,output:{
                1:{class_type:opened.nodes[0].type,inputs:{name:"Plate"}},
                2:{class_type:"SaveImage",inputs:{images:["1",0]}}
            }});
            window.calls=[];
            __api.queuePrompt=async (num,p)=>{
                calls.push(p);
                return {prompt_id:"abc"};
            };
            const fetchApi=window.__fetchApi;
            window.__fetchApi=async (url,opts)=>{
                if(url==="/history/abc")return Response.json({abc:{outputs:{2:{images:[{filename:"img.png"}]}}}});
                if(url==="/imageviewer/automation") {
                    const {source,action}=JSON.parse(opts.body);
                    return Response.json(action==="input"?{name:"automation"+source}:{path:"/out/img.png"});
                }
                return fetchApi(url,opts);
            };
            __panel.newSpaceTab("automation");
        }""")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = self.expand_library(root, "Sources", "Logic")
        lib.get_by_text("Media",exact=True).click()
        root.locator("textarea").fill("/a.png\n/b.png")
        root.locator("textarea").blur()
        lib.get_by_text("For Each",exact=True).click()
        canvas.locator("[data-kind=files] .au-out button").drag_to(canvas.locator("[data-kind=each] .au-in button"))
        root.get_by_role("button", name="Add node", exact=True).click()
        canvas.get_by_role("combobox",name="Search nodes").fill("ComfyUI Workflow")
        pg.keyboard.press("Enter")
        card=canvas.locator("[data-kind=workflow]")
        card.locator(".au-sub").dblclick()
        root.get_by_text("+ Image",exact=True).click()
        self.assertEqual(pg.evaluate("opened.nodes[0].type"),"SpacesAutomationImage")
        pg.evaluate("tabs.activeWorkflow={filename:'Another tab'}")
        root.get_by_text("Apply workflow",exact=True).click()
        root.locator(".au-status").get_by_text("Switch back",exact=False).wait_for()
        pg.evaluate("tabs.activeWorkflow=editing")
        root.get_by_text("Apply workflow",exact=True).click()
        card.get_by_text("Plate",exact=True).wait_for()
        root.get_by_role("button", name="Fit", exact=True).click()
        canvas.locator("[data-kind=each] .au-out button").first.drag_to(card.locator(".au-in button"))
        self.assertEqual(canvas.locator(".au-world path").count(),2)
        root.get_by_text("Run all",exact=True).click()
        root.get_by_text("Complete",exact=True).wait_for()
        self.assertEqual(pg.evaluate("calls.map(p=>p.output[1].inputs.image)"),["automation/a.png","automation/b.png"])
        self.assertTrue(pg.evaluate("calls.every(p=>p.output[1].class_type==='LoadImage' && p.workflow.nodes[0].type==='SpacesAutomationImage')"))
        self.assertEqual(self.errors,[])

    def test_automation_workflow(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4000)
        pg.on("dialog", lambda d: d.accept())
        pg.evaluate("""async () => {
            const {app} = await import('/scripts/app.js');
            app.graphToPrompt = async () => ({workflow:{nodes:[],extra:{linearData:{
                inputs:[["uuid:4:text","text"]],outputs:[5]}}},output:{
                4:{class_type:"Text",inputs:{text:"test",seed:42}},
                5:{class_type:"SaveImage",inputs:{images:["4",0]}}
            }});
            window.calls=[];
            __api.queuePrompt = async (num,p) => {
                calls.push(p.output[4].inputs.text);
                return {prompt_id:"abc"};
            };
            const fetchApi = window.__fetchApi;
            window.__fetchApi = async (url,...args) => {
                if(url==="/history/abc")return Response.json({abc:{outputs:{5:{images:[{filename:"img.png"}]}}}});
                if(url==="/imageviewer/automation")return Response.json({path:"/out/img.png"});
                return fetchApi(url,...args);
            };
            __panel.newSpaceTab('automation');
        }""")
        root = self.automation_ui(pg)
        self.expand_library(root, "Sources", "ComfyUI Workflows / Apps")
        root.get_by_text("Variations", exact=True).click()
        root.locator("textarea").fill("one\ntwo")
        root.locator("textarea").blur()
        root.get_by_text("Current canvas", exact=True).click()
        root.locator(".au-out button").first.click()
        root.locator("[data-kind=workflow] .au-in button").click()
        self.assertEqual(root.locator(".au-world path").count(), 1)
        root.get_by_text("Test one", exact=True).click()
        root.get_by_text("Test complete", exact=False).wait_for()
        self.assertEqual(pg.evaluate("calls"), ["one"])
        root.get_by_text("Resume", exact=True).click()
        root.get_by_text("Complete", exact=True).wait_for()
        self.assertEqual(pg.evaluate("calls"), ["one", "two"])
        self.assertEqual(self.errors, [])

    def test_automation_match_a_look(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4000)
        pg.on("dialog", lambda d: d.accept())
        pg.evaluate("""() => {
            window.plates = [];
            const fetchApi = window.__fetchApi;
            window.__fetchApi = async (url, opts) => {
                if (url === "/imageviewer/automation") {
                    const doc = JSON.parse(opts.body).data;
                    plates.push(doc.nodes.filter(n => n.type === 'read').map(n => n.file));
                    return Response.json({path:'/out/grade.comp.json'});
                }
                if (url === "/imageviewer/comp_render") return Response.json({job:'render'});
                if (url === "/imageviewer/comp_render?job=render")
                    return Response.json({state:'done', result:{path:'/out/grade.png'}});
                return fetchApi(url,opts);
            };
            __panel.newSpaceTab('automation');
        }""")
        root = self.automation_ui(pg)
        root.get_by_text("Match a look", exact=True).click()
        self.assertEqual(root.locator(".au-world path").count(), 6)
        root.locator("textarea").fill("/seq/a.png\n/seq/b.png")
        root.locator(".au-head", has_text="Look frame").click()
        root.locator("textarea").fill("/seq/look.png")
        root.get_by_text("Test one", exact=True).click()
        root.get_by_text("Test complete", exact=False).wait_for()
        self.assertEqual(pg.evaluate("plates"), [["/seq/a.png", "/seq/look.png"]])
        self.assertEqual(self.errors, [])

    def test_automation_subgraph_round_trip(self):
        pg = self.page("tabs")
        pg.set_default_timeout(6000)
        pg.on("dialog",lambda d:d.accept())
        pg.evaluate("""() => {
            window.team=[];
            const orig=window.__fetchApi;
            window.__fetchApi=async (url,opts)=>{
                if (url==="/imageviewer/automation") {
                    const {action,data}=JSON.parse(opts.body);
                    if (action==="team") return Response.json({items:team});
                    if (action==="publish") { team.push(data); return Response.json({id:data.id}); }
                    if (action==="fetch") return Response.json(team.find(x=>x.id===data));
                }
                return orig(url,opts);
            };
            __panel.newSpaceTab("automation");
        }""")
        root = self.automation_ui(pg)
        canvas = root.locator(".au-stage")
        lib = self.expand_library(root, "Subgraphs")
        root.locator(".au-empty").get_by_text("Matchmove plates",exact=True).click()
        canvas.locator("[data-kind=group] .au-head").dblclick()
        self.assertEqual(canvas.locator(".au-node").count(),10)
        self.assertEqual(canvas.locator(".au-in .wired").count(),11)
        root.get_by_text("Create subgraph",exact=True).click()
        self.assertEqual(canvas.locator(".au-node").count(),2)
        root.get_by_label("Node name",exact=True).fill("Studio cameras")
        root.get_by_label("Node name",exact=True).blur()
        root.get_by_text("Save to library",exact=True).click()
        lib.get_by_text("Studio cameras · v1",exact=True).wait_for()
        root.get_by_text("Save to library",exact=True).click()
        lib.get_by_text("Studio cameras · v2",exact=True).wait_for()
        root.get_by_text("Publish to team",exact=True).click()
        lib.get_by_text("Team · Studio cameras · v1",exact=True).click()
        self.assertEqual(pg.evaluate("team.length"),1)
        canvas.locator("[data-kind=group]").nth(1).wait_for()
        root.get_by_text("Expose ports & parameters",exact=True).click()
        root.get_by_text("In · Track features · Features",exact=True).click()
        root.get_by_label("Track features · Features",exact=True).wait_for()
        self.assertEqual(self.errors,[])

    def test_automation_typed_agent_and_storyboard(self):
        pg = self.page("tabs")
        pg.set_default_timeout(6000)
        pg.on("dialog",lambda d:d.accept())
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        root.locator(".au-empty").get_by_text("Storyboard from script",exact=True).click()
        root.locator(".au-stage [data-kind=group] .au-head").dblclick()
        clip = root.locator(".au-stage [data-kind=createClip]")
        clip.get_by_text("Create clip", exact=True).wait_for()
        clip.locator(".au-out").get_by_text("Clip", exact=True).wait_for()
        root.locator(".au-stage [data-kind=timeline] .au-in .wired").wait_for()
        root.locator(".au-stage [data-kind=structured] .au-sub").click()
        root.get_by_text("Add output",exact=True).click()
        root.get_by_role("combobox",name="Output type 2",exact=True).select_option("int")
        root.get_by_label("Output 2",exact=True).fill("Scene number")
        root.get_by_label("Output 2",exact=True).blur()
        root.locator(".au-stage").get_by_text("Scene number",exact=True).wait_for()
        root.get_by_role("combobox",name="Execution",exact=True).select_option("batch")
        root.get_by_role("combobox",name="Agent",exact=True).select_option("spaces")
        root.get_by_label("Inspect attached media",exact=True).uncheck()
        self.assertFalse(root.get_by_label("Inspect attached media",exact=True).is_checked())
        self.assertEqual(self.errors,[])

    def test_automation_matchmove_plates(self):
        pg = self.page("tabs")
        pg.set_default_timeout(7000)
        pg.on("dialog",lambda d:d.accept())
        pg.evaluate("""() => {
            window.tasks = [];
            window.saved = [];
            window.tracks = [];
            window.agentYViewerBridge = {automation: async (action,body) => {
                if (action !== "tasks") throw Error("Unexpected call");
                if (body.action === "enqueue") { tasks.push(body); return {id:body.id}; }
                return {result:{scene:{placements:[3,2,1].map(plate=>({plate,position:[plate,2,8],
                    target:[plate,2,0],roll:0,scale:plate*2,fov:55})),
                    objects:[{name:"Station",shape:"box",position:[0,1,0],rotation:[0,0,0],scale:[6,2,5],color:"#aaaaaa"}],
                    lights:[{type:"point",name:"Lamp",intensity:90,position:[1,3,1],rotation:[0,0,0],color:"#ff9911"}]}}};
            }};
            const fetchApi = window.__fetchApi;
            window.__fetchApi = async (url, opts) => {
                if (url.startsWith("/imageviewer/mm_plate?")) {
                    const path = new URL(url,location.href).searchParams.get("path"), still = path.endsWith("png");
                    return Response.json({path,name:path.slice(1),kind:still?"still":"video",width:800,height:400,
                        frames:still?1:2,fps:25});
                }
                if (url.startsWith("/imageviewer/mm_frame?")) return new Response("mock");
                if (url === "/imageviewer/mm_track") {
                    tracks.push(JSON.parse(opts.body).path);
                    return Response.json({job:"track"});
                }
                if (url === "/imageviewer/mm_job?job=track") return Response.json({state:"done",tracks:[{}]});
                if (url === "/imageviewer/mm_solve") return Response.json({job:"solve"});
                if (url === "/imageviewer/mm_job?job=solve") {
                    const R = [[1,0,0],[0,1,0],[0,0,1]];
                    return Response.json({state:"done",result:{mode:"free",rms:0.31,focal_px:400,
                        frames:{0:{R,t:[2,0,0]},1:{R,t:[1,0,0]}},points:[{X:[-2,0,5],error:.2}]}});
                }
                if (url.startsWith("/imageviewer/scene")) {
                    if (!opts?.body) return Response.json({scene:saved[0].scene});
                    saved.push(JSON.parse(opts.body));
                    return Response.json({path:"/out/matchmove.scene.json"});
                }
                return fetchApi(url,opts);
            };
            __panel.newSpaceTab("automation");
        }""")
        root = self.automation_ui(pg)
        root.locator(".au-empty").get_by_text("Matchmove plates",exact=True).click()
        root.locator("textarea").fill("/a.mov\n/b.mov\n/c.png")
        root.locator("[data-kind=group] .au-head").click()
        self.assertEqual(root.get_by_role("combobox",name="Agent",exact=True).input_value(),"codex")
        root.get_by_role("combobox",name="Camera motion").select_option("free")
        root.get_by_text("Run all",exact=True).click()
        root.get_by_text("Complete",exact=True).wait_for()
        self.assertEqual(pg.evaluate("tracks"),["/a.mov","/b.mov"])
        self.assertEqual(pg.evaluate("[tasks.length,tasks[0].kind,saved.length]"),[1,"matchmove",2])
        self.assertEqual(pg.evaluate("tasks[0].plates.map(p=>p.images.length)"),[2,2,1])
        self.assertEqual(pg.evaluate("tasks[0].plates[0].landmarks"),[{"uv":[.5,.5],"xyz":[0,0,-5]}])
        self.assertTrue(pg.evaluate("""async () => {
            const {parseScene}=await import("/extensions/viewer/imageViewer_scene3d.js");
            const scene=parseScene(saved[1].scene);
            const [a,b,c]=scene.items.filter(i=>i.kind==="camera" && i.parent);
            return scene.length===2 && scene.fps===25 && a.id===scene.activeCamera &&
                a.tracks.position[1].v[0]===2 && b.tracks.position[1].v[0]===4 &&
                scene.items.some(i=>i.id===b.parent && i.position[0]===2) &&
                scene.items.some(i=>i.kind==="primitive" && i.name==="Station") &&
                scene.items.some(i=>i.parent===b.id && !i.visible && i.src.path==="/b.mov") &&
                a.fov!==55 && c.fov===55 && !c.tracks.position && c.reference.src.path==="/c.png";
        }"""))
        root.locator(".au-state").nth(9).click()
        root.get_by_text("3D scene ↗",exact=True).wait_for()
        root.get_by_text("0.31 px RMS",exact=False).wait_for()
        self.assertEqual(self.errors,[])

    def test_automation_environment_scene(self):
        pg = self.page("tabs")
        pg.set_default_timeout(6000)
        pg.on("dialog",lambda d:d.accept())
        pg.evaluate("""() => {
            window.turns = [];
            window.tasks = [];
            window.saved = [];
            window.agentYViewerBridge = {automation: async (action,body) => {
                if (action === "start") { turns.push(body); return {turn_id:"one"}; }
                if (action === "status") return {status:"done",reply:"/out/station.png",
                    files:[{kind:"image",path:"/out/test.png"},{kind:"image",path:"/out/station.png"}]};
                if (action !== "tasks") throw Error("Unexpected call");
                if (body.action === "enqueue") { tasks.push(body); return {id:body.id}; }
                if (!window.readyScene) return {pending:1};
                return {result:{scene:{camera:{position:[0,2,8],target:[0,1,0],fov:48,resolution:[1920,800]},
                    objects:[{name:"Platform",shape:"box",position:[0,1,0],rotation:[0,0,0],scale:[6,2,5],color:"#aaaaaa"}],
                    lights:[{type:"point",name:"Lamp",intensity:90,position:[1,3,1],rotation:[0,0,0],color:"#ff9911"}]}}};
            }};
            const fetchApi = window.__fetchApi;
            window.__fetchApi = async (url, opts) => {
                if (url === "/imageviewer/automation") return Response.json({path:JSON.parse(opts.body).source});
                if (url === "/imageviewer/scene") {
                    saved.push(JSON.parse(opts.body));
                    return Response.json({path:"/out/station.scene.json"});
                }
                return fetchApi(url,opts);
            };
            __panel.newSpaceTab("automation");
        }""")
        root = self.automation_ui(pg)
        root.get_by_text("Environment to 3D",exact=True).click()
        root.locator("textarea").fill("Desert station at sunset")
        root.locator("[data-kind=group] .au-head").click()
        self.assertEqual(root.get_by_role("combobox",name="Agent",exact=True).input_value(),"codex")
        root.get_by_text("Run all",exact=True).click()
        root.get_by_text("Copy Codex prompt",exact=True).wait_for()
        self.assertIn("Desert station",pg.evaluate("turns[0].message"))
        self.assertEqual(pg.evaluate("tasks[0].files"),["/out/station.png"])
        self.assertEqual(pg.evaluate("tasks[0].brief"),"Desert station at sunset")
        self.assertEqual(pg.evaluate("tasks[0].kind"),"buildScene")
        self.assertEqual(pg.evaluate("saved.length"),0)
        pg.evaluate("window.readyScene=true")
        root.get_by_text("Complete",exact=True).wait_for()
        self.assertEqual(pg.evaluate("[turns.length,tasks.length,saved.length]"),[1,1,1])
        self.assertTrue(pg.evaluate("""async () => {
            const {parseScene}=await import("/extensions/viewer/imageViewer_scene3d.js");
            const scene=parseScene(saved[0].scene);
            return saved[0].rule && !saved[0].current &&
                scene.items.some(i=>i.kind==="camera" && i.id===scene.activeCamera && i.fov===48 &&
                    i.resolution[1]===800 && i.reference.src.path==="/out/station.png") &&
                scene.items.some(i=>i.kind==="primitive" && i.name==="Platform" && i.scale[0]===6) &&
                scene.items.some(i=>i.kind==="light" && i.light.intensity===90);
        }"""))
        root.locator(".au-state").last.click()
        root.get_by_text("3D scene ↗",exact=True).wait_for()
        self.assertEqual(self.errors,[])

    def test_automation_concept_rejects_unverified_outputs(self):
        pg = self.page("tabs")
        pg.set_default_timeout(5000)
        pg.on("dialog",lambda d:d.accept())
        pg.evaluate("""() => {
            window.requests=[];
            window.agentYViewerBridge={automation:async (action,body)=>{
                if (action==="start") return {turn_id:"one"};
                if (action==="status") return {status:"done",reply:"/other/file.png",
                    files:[{kind:"image",path:"/out/a.png"},{kind:"image",path:"/out/b.png"}]};
                requests.push(action);
                throw Error("Unexpected request");
            }};
            __panel.newSpaceTab("automation");
        }""")
        root = self.automation_ui(pg)
        root.get_by_text("Environment to 3D",exact=True).click()
        root.locator("textarea").fill("Desert station at sunset")
        root.get_by_text("Run all",exact=True).click()
        root.get_by_text("Needs attention",exact=True).wait_for()
        root.get_by_text("error",exact=True).click()
        root.get_by_text("Expected one generated image",exact=False).wait_for()
        self.assertEqual(pg.evaluate("requests"),[])
        self.assertEqual(self.errors,[])

    def test_automation_external_review(self):
        pg = self.page("tabs")
        pg.set_default_timeout(6000)
        pg.on("dialog", lambda d: d.accept())
        pg.evaluate("""() => {
            window.tasks=[];
            window.agentYViewerBridge={automation:async (type,data) => {
                if(type!=="tasks") throw Error("Unexpected internal agent call");
                if(data.action==="enqueue"){ tasks.push(data); return {id:data.id}; }
                if(!window.finish) return {pending:1};
                return {result:{state:"passed",summary:"sun consistent",windows:[
                    {first:1,last:2,summary:"sun consistent",state:"passed",checks:[
                        {shot:1,criterion:"lighting",result:"pass",note:"left"}]}]}};
            }};
            __panel.newSpaceTab("automation");
        }""")
        root = self.automation_ui(pg)
        root.get_by_text("Review a sequence", exact=True).click()
        root.locator("textarea").fill("/seq/a.png\n/seq/b.png")
        root.locator(".au-head", has_text="Look frame").click()
        root.locator("textarea").fill("/seq/look.png")
        root.locator(".au-head", has_text="Sequence QA").click()
        root.get_by_label("Reviewer").select_option("continuity")
        root.get_by_text("Configure roles…",exact=True).click()
        root.get_by_label("Continuity Supervisor").select_option("codex")
        root.get_by_text("Done",exact=True).click()
        root.get_by_text("Run all",exact=True).click()
        root.get_by_text("Copy Codex prompt",exact=True).wait_for()
        job = pg.evaluate("tasks[0]")
        self.assertEqual(job["files"],["/seq/a.png","/seq/b.png"])
        self.assertEqual(job["provider"],"codex")
        self.assertIn(job["run"],root.get_by_label("MCP prompt").input_value())
        root.get_by_text("Pause",exact=True).click()
        root.get_by_text("Resume",exact=True).wait_for()
        pg.evaluate("window.finish=true")
        root.get_by_text("Resume",exact=True).click()
        root.get_by_text("Needs attention",exact=True).wait_for()
        self.assertEqual(pg.evaluate("tasks.length"),1)
        self.assertEqual(root.get_by_text("waiting",exact=True).count(),2)
        root.locator(".au-runs tr").nth(1).locator("button").nth(2).click()
        self.assertIn("lighting",root.locator(".au-inspector").inner_text())
        self.assertEqual(self.errors,[])

    def test_automation(self):
        pg = self.page("tabs")
        pg.set_default_timeout(4000)
        pg.on("dialog", lambda d: d.accept())
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        root = self.automation_ui(pg)
        root.get_by_text("Review a sequence", exact=True).click()
        self.assertEqual(root.locator(".au-node").count(), 4)
        self.assertEqual(root.locator(".au-world path").count(), 4)
        root.locator("textarea").fill("/seq/a.png\n/seq/b.png")
        root.locator("textarea").blur()
        root.locator(".au-head", has_text="Look frame").click()
        root.locator("textarea").fill("/seq/look.png")
        root.locator("textarea").blur()
        pg.evaluate("""() => {window.agentYViewerBridge = {automation:async (action,body) => {
            window.reviewed = body.files;
            return {state:'passed',summary:'consistent',windows:[]};
        }}}""")
        root.get_by_text("Run all", exact=True).click()
        root.get_by_text("Needs attention", exact=True).wait_for()
        self.assertEqual(pg.evaluate("window.reviewed"), ["/seq/a.png", "/seq/b.png"])
        for _ in range(2):
            root.get_by_text("waiting", exact=True).first.click()
            root.get_by_text("Approve", exact=True).click()
        root.get_by_text("Resume", exact=True).click()
        root.get_by_text("Complete", exact=True).wait_for()
        self.assertEqual(root.locator(".au-state",has_text="Approved").count(), 2)
        pg.reload()
        pg.wait_for_function("window.__ready")
        pg.evaluate("()=>__panel.newSpaceTab('automation')")
        self.open_automations(pg).get_by_text("Review a sequence", exact=True).click()
        root.get_by_role("button", name="Run", exact=True).click()
        self.assertEqual(root.locator(".au-state",has_text="Approved").count(), 2)
        self.assertEqual(self.errors, [])

    # ---- #83: the dock drag -----------------------------------------------------------------------------------

    @staticmethod
    def layout(pg):
        return pg.evaluate("""()=>{const L=__panel.dockRailsView();return Object.fromEntries(['left','right','bottom'].map(s=>
            [s,L[s].panels.filter(p=>!p.hidden&&!p.behind).map(p=>p.id)]))}""")

    @staticmethod
    def header(pg, sel):
        return pg.evaluate("""(s)=>{const e=__panel.shadowRoot.querySelector(s+' > .panel-titlebar');
            const r=e.getBoundingClientRect();return [r.left+50,r.top+r.height/2]}""", sel)

    @staticmethod
    def drag(pg, src, to, steps=12, escape=False):
        pg.mouse.move(*src)
        pg.mouse.down()
        for i in range(1, steps + 1):
            pg.mouse.move(src[0] + (to[0] - src[0]) * i / steps, src[1] + (to[1] - src[1]) * i / steps)
        pg.wait_for_timeout(50)
        if escape:
            pg.keyboard.press("Escape")
        pg.mouse.up()
        pg.wait_for_timeout(200)

    def dock_page(self):
        pg = self.page("dock")
        pg.evaluate("()=>{const P=__panel;P.setPanelDocked('agentChat',true);P.setPanelDocked('browser',true);P.applyDockLayout();}")
        pg.wait_for_timeout(300)
        return pg

    def test_panel_moves_past_the_agent_panel(self):
        pg = self.dock_page()
        self.assertEqual(self.layout(pg)["right"], ["params", "browser", "agentChat"])
        self.drag(pg, self.header(pg, "#params-panel"), (300, 300))      # across the Files and agentY panels, to the left edge
        self.assertEqual(self.layout(pg)["left"], ["params"])
        self.drag(pg, self.header(pg, "#browser-panel"), (600, 720))     # the bottom edge
        self.assertEqual(self.layout(pg)["bottom"], ["browser"])

    def test_the_agent_panel_itself_can_be_dragged_anywhere(self):
        pg = self.dock_page()
        for to, side in (((600, 720), "bottom"), ((300, 300), "left"), ((1200, 400), "right")):
            self.drag(pg, self.header(pg, "#agent-chat-panel"), to)
            self.assertIn("agentChat", self.layout(pg)[side], side)

    def test_escape_cancels_one_drag_and_the_next_still_works(self):
        # The cancel flag was never cleared: after one Escape no drag could drop again until a reload.
        pg = self.dock_page()
        self.drag(pg, self.header(pg, "#params-panel"), (300, 300), escape=True)
        self.assertEqual(self.layout(pg)["right"], ["params", "browser", "agentChat"], "Escape cancels the drop")
        self.assertFalse(pg.evaluate("()=>__panel.container.classList.contains('dock-drag-on')"))
        self.drag(pg, self.header(pg, "#agent-chat-panel"), (300, 300))
        self.assertIn("agentChat", self.layout(pg)["left"])

    def test_a_lost_pointer_ends_the_drag(self):
        pg = self.dock_page()
        hx, hy = self.header(pg, "#params-panel")
        pg.mouse.move(hx, hy)
        pg.mouse.down()
        pg.mouse.move(hx - 100, hy + 100)
        pg.mouse.move(hx - 200, hy + 200)
        self.assertTrue(pg.evaluate("()=>__panel.dockOverlay.classList.contains('active')"))
        pg.evaluate("()=>{const b=__panel.shadowRoot.querySelector('#params-panel > .panel-titlebar');"
                    "b.dispatchEvent(new PointerEvent('lostpointercapture',{bubbles:true}))}")
        self.assertFalse(pg.evaluate("()=>__panel.dockOverlay.classList.contains('active')"))
        pg.mouse.up()

    # ---- #84: the Motion tab ---------------------------------------------------------------------------------

    def motion_page(self):
        pg = self.page("motion")
        pg.evaluate("()=>__panel.mgOpenFile('D:/out/title_card.mgscene.json')")
        pg.wait_for_function(f"()=>__panel._mg && __panel._mg.tabs['{TITLE_TAB}'] && __panel._mg.tabs['{TITLE_TAB}'].editor",
                             timeout=10000)
        pg.wait_for_timeout(300)
        return pg

    def test_a_scene_opens_as_a_tab_with_the_preview_in_the_main_canvas(self):
        pg = self.motion_page()
        info = pg.evaluate("""()=>{const P=__panel, sr=P.shadowRoot, vp=sr.getElementById('viewport');
            const host=vp.querySelector('.motion-view'), v=vp.getBoundingClientRect(), h=host.getBoundingClientRect();
            const ids=%s;
            return {tab:P.activeTab, stage:!!host.querySelector('.mg-stage'),
                covers: Math.abs(v.width-h.width)<2 && Math.abs(v.height-h.height)<2,
                docked:ids.map(i=>P.isPanelDocked(i)),
                parts:ids.map(i=>!!P._dockPanelEl(i).querySelector('.mg-part')),
                emptyPanels: sr.querySelectorAll('#motion-panel').length}}""" % MG_PANELS)
        self.assertEqual(info["tab"], TITLE_TAB)
        self.assertTrue(info["stage"] and info["covers"])
        self.assertEqual(info["docked"], [True, True])
        self.assertEqual(info["parts"], [True, True])
        self.assertEqual(info["emptyPanels"], 0)
        self.assertEqual(self.errors, [])

    def test_the_panels_follow_the_tab(self):
        pg = self.motion_page()
        pg.evaluate("""()=>{const P=__panel;P.allTabs.other=[{path:'D:/a.png',name:'a.png',external:true}];P.tabLabels.other='other';
            P.tabOrder.push('other');P._rebuildTabBar(null);P.switchTab('other')}""")
        self.assertEqual(pg.evaluate("()=>%s.map(i=>__panel.isPanelDocked(i))" % MG_PANELS), [False, False])
        self.assertEqual(pg.evaluate("()=>getComputedStyle(__panel.shadowRoot.querySelector('.motion-view')).display"), "none")
        pg.evaluate(f"()=>__panel.switchTab('{TITLE_TAB}')")
        self.assertEqual(pg.evaluate("()=>%s.map(i=>__panel.isPanelDocked(i))" % MG_PANELS), [True, True])

    def test_motion_panels_are_normal_dock_panels(self):
        pg = self.motion_page()
        self.assertIn("motionProps", self.layout(pg)["right"])
        self.drag(pg, self.header(pg, "#motionProps-panel"), (300, 300))
        self.assertIn("motionProps", self.layout(pg)["left"])
        # it still holds the editor's properties
        self.assertTrue(pg.evaluate("()=>!!__panel._dockPanelEl('motionProps').querySelector('.mg-part')"))

    def test_no_scene_shows_the_open_state_and_no_empty_panel(self):
        pg = self.page("motion")
        pg.evaluate("()=>__panel.mgBarOpen()")
        pg.wait_for_timeout(300)
        self.assertEqual(pg.evaluate("()=>__panel.shadowRoot.querySelector('.mg-open-title')?.textContent"), "Open a motion scene")
        self.assertTrue(pg.evaluate("()=>!!__panel.shadowRoot.querySelector('.mg-open-btn')"))
        # the Open button asks for a file (the viewer's file picker over the allowed folders)
        pg.evaluate("()=>__panel.shadowRoot.querySelector('.mg-open-btn').click()")
        pg.wait_for_timeout(300)
        self.assertTrue(pg.evaluate("()=>!!__panel.container.querySelector('.pick-dlg')"))
        # opening a scene replaces the empty tab
        pg.evaluate("()=>__panel.mgOpenFile('D:/out/lower_third.mgscene.json')")
        pg.wait_for_function("()=>!__panel.allTabs['motion:'] && __panel.activeTab.endsWith('lower_third.mgscene.json')")

    def test_edit_in_motion_from_the_history_strip(self):
        pg = self.page("motion")
        pg.evaluate("""()=>{const P=__panel, key='agentY';
            const mp4={kind:'video',path:'D:/out/title_card.mp4',name:'title_card.mp4',external:true,fps:30};
            const other={kind:'video',path:'D:/out/unrelated.mp4',name:'unrelated.mp4',external:true,fps:30};
            P.allTabs[key]=[mp4,other]; P.tabLabels[key]='agentY'; P.tabOrder.push(key); P._rebuildTabBar(null);
            P.pushHistorySnapshot(key,[other]); P.pushHistorySnapshot(key,[mp4]); P._historyPanelSig=null; P.setPanelDocked('history',true); P.renderHistoryPanel();}""")
        pg.wait_for_timeout(500)
        thumbs = pg.locator(".history-thumb")
        self.assertEqual(thumbs.count(), 2)
        thumbs.nth(1).click(button="right")           # a film with no scene: no entry
        pg.wait_for_timeout(500)
        items = pg.evaluate("()=>[...__panel.shadowRoot.querySelectorAll('#thumb-ctx-menu .thumb-ctx-item')].map(e=>e.textContent)")
        self.assertFalse([i for i in items if "Edit in Motion" in i], items)
        pg.evaluate("()=>__panel.shadowRoot.querySelector('#thumb-ctx-menu')?.remove()")
        thumbs.nth(0).click(button="right")           # the rendered film of a scene
        pg.wait_for_function("()=>!!__panel.shadowRoot.querySelector('#thumb-ctx-menu .mg-edit-item')")
        pg.evaluate("()=>__panel.shadowRoot.querySelector('#thumb-ctx-menu .mg-edit-item').click()")
        pg.wait_for_function(f"()=>__panel.activeTab==='{TITLE_TAB}'", timeout=10000)

    def test_the_agent_open_message_opens_the_scene(self):
        pg = self.page("motion")
        pg.evaluate("()=>{const all=document.querySelectorAll('comfyui-image-viewer-panel'); all[1].style.display=''}")
        pg.evaluate("()=>window.__api.dispatch('imageviewer.mg.open', {path:'D:/out/logo_reveal.mgscene.json'})")
        pg.wait_for_function("()=>{const g=document.querySelectorAll('comfyui-image-viewer-panel')[1];"
                             " return g.activeTab==='motion:D:/out/logo_reveal.mgscene.json' && g._mgOn}", timeout=10000)


    # ---- the Motion timeline: layer list, scrubbing, the viewer's own transport ----------------------------------------

    @staticmethod
    def ed(pg, expr):
        return pg.evaluate("()=>{const e=__panel._mg.tabs[__panel.activeTab].editor; return (%s)}" % expr)

    @staticmethod
    def centre(pg, sel, nth=0):
        return pg.evaluate("""([s,n])=>{const e=__panel._dockPanelEl('motionTimeline').querySelectorAll(s)[n];
            const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}""", [sel, nth])

    @staticmethod
    def frame_x(pg, f):
        """Screen x of frame f in the timeline (its ruler track), the ruler's y and the pixels per frame."""
        return pg.evaluate("""(f)=>{const p=__panel._dockPanelEl('motionTimeline');const t=p.querySelector('.mg-ruler .mg-ttrack');
            const r=t.getBoundingClientRect();const k=r.width/(__panel._mg.tabs[__panel.activeTab].editor.comp().duration);
            return [r.left+f*k, r.top+r.height/2, k]}""", f)

    def bar(self, pg):
        return pg.evaluate("""()=>({cur:__panel.currentFrame, curEl:__panel.container.querySelector('#cur-f').innerText,
            slider:+__panel.timeline.value, max:+__panel.timeline.max, total:+__panel.container.querySelector('#total-f').value,
            fps:+__panel.container.querySelector('#fps-in').value, playing:!!__panel.isPlaying,
            ed:__panel._mg.tabs[__panel.activeTab].editor.state.frame})""")

    def test_the_layer_list_is_the_timelines_left_column(self):
        pg = self.motion_page()
        self.assertFalse(pg.evaluate("()=>!!__panel._dockPanelEl('motionLayers') || !!__panel.shadowRoot.querySelector('#motionLayers-panel')"))
        ids = lambda: self.ed(pg, "e.getScene().layers.map(l=>l.id)")
        top_first = lambda: pg.evaluate("()=>[...__panel._dockPanelEl('motionTimeline').querySelectorAll('.mg-layer-row')].map(r=>r.dataset.layer)")
        self.assertEqual(top_first(), list(reversed(ids())))
        # select: click the label
        first = top_first()[0]
        pg.locator("#motionTimeline-panel .mg-layer-row .mg-tlabel").nth(1).click()
        self.assertEqual(self.ed(pg, "e.state.sel"), top_first()[1])
        # hide and lock: the eye and the lock of a row
        pg.locator("#motionTimeline-panel .mg-layer-row .mg-eye").nth(0).click()
        self.assertTrue(self.ed(pg, "!!e.getScene().layers.find(l=>l.id=='%s').hidden" % first))
        pg.locator("#motionTimeline-panel .mg-layer-row .mg-lock").nth(0).click()
        self.assertTrue(self.ed(pg, "!!e.getScene().layers.find(l=>l.id=='%s').locked" % first))
        pg.locator("#motionTimeline-panel .mg-layer-row .mg-eye").nth(0).click()
        self.assertFalse(self.ed(pg, "!!e.getScene().layers.find(l=>l.id=='%s').hidden" % first))
        # rename: double-click the name, type, Enter
        pg.locator("#motionTimeline-panel .mg-layer-row .mg-name").nth(0).dblclick()
        inp = pg.locator("#motionTimeline-panel input.mg-rename")
        self.assertEqual(inp.count(), 1)
        inp.fill("Hero title")
        inp.press("Enter")
        self.assertEqual(self.ed(pg, "e.getScene().layers.find(l=>l.id=='%s').name" % first), "Hero title")
        self.assertEqual(pg.locator("#motionTimeline-panel .mg-layer-row .mg-name").nth(0).inner_text(), "Hero title")
        # Escape leaves the name alone
        pg.locator("#motionTimeline-panel .mg-layer-row .mg-name").nth(0).dblclick()
        pg.locator("#motionTimeline-panel input.mg-rename").fill("nope")
        pg.keyboard.press("Escape")
        self.assertEqual(self.ed(pg, "e.getScene().layers.find(l=>l.id=='%s').name" % first), "Hero title")
        # reorder: drag the top row below the last one (real pointer)
        before = top_first()
        x, y0 = self.centre(pg, ".mg-layer-row .mg-name", 0)
        _, y1 = self.centre(pg, ".mg-layer-row .mg-name", len(before) - 1)
        pg.mouse.move(x, y0)
        pg.mouse.down()
        for i in range(1, 11):
            pg.mouse.move(x, y0 + (y1 + 8 - y0) * i / 10)
        pg.mouse.up()
        pg.wait_for_timeout(100)
        self.assertEqual(top_first(), before[1:] + before[:1])
        # undo takes it back (one edit)
        self.ed(pg, "e.undo()")
        self.assertEqual(top_first(), before)
        # add and delete from the timeline header
        n = len(before)
        pg.locator("#motionTimeline-panel .mg-ruler .mg-btn").nth(0).click()
        pg.locator("#motionTimeline-panel .mg-ctx div", has_text="Add Rectangle").click()
        self.assertEqual(len(top_first()), n + 1)
        self.assertEqual(self.ed(pg, "e.state.sel"), top_first()[0])
        pg.locator("#motionTimeline-panel .mg-ruler .mg-btn", has_text="\u2715").click()
        self.assertEqual(len(top_first()), n)
        # the context menu on a row
        pg.locator("#motionTimeline-panel .mg-layer-row .mg-tlabel").nth(1).click(button="right")
        pg.locator("#motionTimeline-panel .mg-ctx div", has_text="Duplicate").click()
        self.assertEqual(len(top_first()), n + 1)
        self.assertEqual(self.errors, [])

    def test_dragging_in_the_ruler_scrubs_without_losing_the_drag(self):
        pg = self.motion_page()
        x0, y, k = self.frame_x(pg, 0)
        # a click moves time to where it landed
        pg.mouse.click(x0 + 40 * k, y)
        self.assertEqual(self.bar(pg)["ed"], 40)
        self.assertEqual(self.bar(pg)["cur"], 40)
        # a drag keeps following the pointer across many moves (the old ruler handler lost it after the first)
        pg.mouse.move(x0 + 10 * k, y)
        pg.mouse.down()
        seen = []
        for f in range(10, 91, 10):
            pg.mouse.move(x0 + f * k, y)
            seen.append(self.bar(pg)["ed"])
        pg.mouse.up()
        self.assertEqual(seen, list(range(10, 91, 10)))
        b = self.bar(pg)
        self.assertEqual((b["ed"], b["cur"], b["slider"], b["curEl"]), (90, 90, 90, "90"))
        # the timeline itself is NOT rebuilt per move (the playhead moves in place)
        pg.evaluate("()=>{window.__tlin=__panel._dockPanelEl('motionTimeline').querySelector('.mg-tl-in')}")
        pg.mouse.move(x0 + 20 * k, y)
        pg.mouse.down()
        pg.mouse.move(x0 + 30 * k, y)
        pg.mouse.move(x0 + 50 * k, y)
        self.assertTrue(pg.evaluate("()=>__panel._dockPanelEl('motionTimeline').querySelector('.mg-tl-in')===window.__tlin"))
        pg.mouse.up()
        # past the end clamps
        pg.mouse.move(x0 + 20 * k, y)
        pg.mouse.down()
        pg.mouse.move(x0 + 100000, y)
        pg.mouse.up()
        self.assertEqual(self.bar(pg)["ed"], self.ed(pg, "e.comp().duration") - 1)
        self.assertEqual(self.errors, [])

    def test_the_playhead_itself_drags(self):
        pg = self.motion_page()
        x0, y, k = self.frame_x(pg, 0)
        pg.mouse.click(x0 + 30 * k, y)
        gx, gy = self.centre(pg, ".mg-ph-grip")
        self.assertAlmostEqual(gx, x0 + 30 * k, delta=2)
        pg.mouse.move(gx, gy)
        pg.mouse.down()
        for f in (35, 45, 60):
            pg.mouse.move(gx + (f - 30) * k, gy)
        pg.mouse.up()
        self.assertEqual(self.bar(pg)["ed"], 60)
        # no jump when the grip is taken off-centre
        gx, gy = self.centre(pg, ".mg-ph-grip")
        pg.mouse.move(gx + 4, gy)
        pg.mouse.down()
        pg.mouse.move(gx + 4 + 5 * k, gy)
        pg.mouse.up()
        self.assertEqual(self.bar(pg)["ed"], 65)

    def test_a_drag_on_the_track_background_moves_time_and_a_key_still_drags(self):
        pg = self.motion_page()
        x0, y, k = self.frame_x(pg, 0)
        # the second layer row's track (no key under the pointer at frame ~7)
        tx, ty = pg.evaluate("""()=>{const t=__panel._dockPanelEl('motionTimeline').querySelectorAll('.mg-layer-row .mg-ttrack')[1];
            const r=t.getBoundingClientRect();return [r.left, r.top+r.height/2]}""")
        pg.mouse.move(tx + 7 * k, ty)
        pg.mouse.down()
        pg.mouse.move(tx + 25 * k, ty)
        pg.mouse.move(tx + 55 * k, ty)
        pg.mouse.up()
        self.assertEqual(self.bar(pg)["ed"], 55)
        self.assertEqual(self.ed(pg, "e.state.sel"), self.ed(pg, "e.getScene().layers.slice().reverse()[1].id"))
        # a keyframe diamond is still its own drag, not a scrub
        dia = pg.locator("#motionTimeline-panel .mg-dia:not(.agg)")
        self.assertGreater(dia.count(), 0)
        box = dia.nth(0).bounding_box()
        bx, by = box["x"] + 5, box["y"] + 5
        pg.mouse.move(bx, by)
        pg.mouse.down()
        pg.mouse.move(bx + 3 * k, by)
        pg.mouse.move(bx + 6 * k, by)
        pg.mouse.up()
        self.assertTrue(self.ed(pg, "e.isDirty()"))
        self.assertEqual(self.errors, [])

    def test_a_layer_bar_trims_at_its_ends_and_slides_with_alt(self):
        pg = self.motion_page()
        dur = self.ed(pg, "e.comp().duration")
        x0, y, k = self.frame_x(pg, 0)
        bar = pg.locator("#motionTimeline-panel .mg-layer-row .mg-bar-range").first
        lid = pg.evaluate("(b)=>b.closest('.mg-layer-row').dataset.layer", bar.element_handle())
        b = bar.bounding_box()
        # the out end: 10 frames shorter
        ex, ey = b["x"] + b["width"] - 1, b["y"] + b["height"] / 2
        pg.mouse.move(ex, ey); pg.mouse.down(); pg.mouse.move(ex - 5 * k, ey); pg.mouse.move(ex - 10 * k, ey); pg.mouse.up()
        lay = lambda: self.ed(pg, f"(({{l}})=>({{in:l.in??0,out:l.out??e.comp().duration,keys:Object.values(l.tracks||{{}}).flat().map(k=>k.f)}}))({{l:e.getScene().layers.find(l=>l.id==='{lid}')}})")
        self.assertEqual(lay()["out"], dur - 10)
        keys0 = lay()["keys"]
        # Alt + the middle: the layer and its keys 4 frames later
        b = bar.bounding_box()
        mx, my = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
        pg.keyboard.down("Alt")
        pg.mouse.move(mx, my); pg.mouse.down(); pg.mouse.move(mx + 2 * k, my); pg.mouse.move(mx + 4 * k, my); pg.mouse.up()
        pg.keyboard.up("Alt")
        got = lay()
        self.assertEqual((got["in"], got["out"]), (4, dur - 6))
        self.assertEqual(got["keys"], [f + 4 for f in keys0])
        # one undo step each
        self.ed(pg, "e.undo()")
        self.assertEqual(lay()["in"], 0)
        self.assertEqual(self.errors, [])

    def test_the_viewers_bar_is_the_motion_transport(self):
        pg = self.motion_page()
        c = self.ed(pg, "e.comp()")
        b = self.bar(pg)
        self.assertEqual((b["max"], b["total"], b["fps"]), (c["duration"] - 1, c["duration"] - 1, c["fps"]))
        self.assertEqual(pg.evaluate("()=>__panel.fps"), c["fps"])
        # the editor has no transport of its own in the tab
        self.assertFalse(pg.evaluate("()=>!!__panel.shadowRoot.querySelector('.mg-transport')"))
        btn = lambda i: pg.locator("#" + i).first
        btn("s-next").click()
        btn("s-next").click()
        b = self.bar(pg)
        self.assertEqual((b["ed"], b["cur"]), (2, 2))
        btn("s-prev").click()
        self.assertEqual(self.bar(pg)["ed"], 1)
        btn("s-end").click()
        self.assertEqual(self.bar(pg)["ed"], c["duration"] - 1)
        btn("s-start").click()
        self.assertEqual(self.bar(pg)["ed"], 0)
        # scrub the viewer's own timeline slider: the scene's playhead follows (and the timeline panel's playhead too)
        box = pg.locator("#timeline").first.bounding_box()
        pg.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + box["height"] / 2)
        mid = self.bar(pg)
        self.assertAlmostEqual(mid["ed"], c["duration"] / 2, delta=c["duration"] * 0.06)
        self.assertEqual(mid["ed"], mid["slider"])
        gx = self.centre(pg, ".mg-ph-grip")[0]
        x0, y, k = self.frame_x(pg, 0)
        self.assertAlmostEqual(gx, x0 + mid["ed"] * k, delta=2)
        # and the other way: the timeline's playhead moves the viewer's slider and counter
        pg.mouse.click(x0 + 12 * k, y)
        b = self.bar(pg)
        self.assertEqual((b["slider"], b["cur"], b["curEl"], b["ed"]), (12, 12, "12", 12))
        # play from the viewer's bar: the scene runs, the playhead follows, pause holds
        btn("s-start").click()
        btn("play").click()
        pg.wait_for_timeout(700)
        b = self.bar(pg)
        self.assertTrue(b["playing"])
        self.assertGreater(b["ed"], 5)
        self.assertEqual(b["ed"], b["cur"])
        btn("play").click()
        held = self.bar(pg)
        pg.wait_for_timeout(300)
        self.assertFalse(held["playing"])
        self.assertEqual(self.bar(pg)["ed"], held["ed"])
        # scrubbing the scene's timeline while playing stops playback
        btn("play").click()
        pg.wait_for_timeout(100)
        pg.mouse.click(x0 + 3 * k, y)
        self.assertFalse(self.bar(pg)["playing"])
        self.assertEqual(self.bar(pg)["ed"], 3)
        # the last-frame box changes the scene's length (one undoable edit); the fps box its frame rate
        pg.locator("#total-f").first.fill("59")
        pg.locator("#total-f").first.press("Enter")
        self.assertEqual(self.ed(pg, "e.comp().duration"), 60)
        self.assertEqual(self.bar(pg)["max"], 59)
        pg.locator("#fps-in").first.fill("24")
        pg.locator("#fps-in").first.press("Enter")
        self.assertEqual(self.ed(pg, "e.comp().fps"), 24)
        self.ed(pg, "e.undo()")
        self.assertEqual(self.ed(pg, "e.comp().fps"), c["fps"])
        self.assertEqual(self.bar(pg)["fps"], c["fps"])
        self.assertEqual(self.errors, [])

    def test_leaving_the_motion_tab_gives_the_bar_back(self):
        pg = self.motion_page()
        pg.evaluate("""()=>{const P=__panel;P.allTabs.other=[{path:'D:/a.png',name:'a.png',external:true}];P.tabLabels.other='other';
            P.tabOrder.push('other');P._rebuildTabBar(null);P.switchTab('other')}""")
        self.assertTrue(pg.evaluate("()=>__panel.container.querySelector('#total-f').readOnly"))
        self.assertEqual(pg.evaluate("()=>__panel.fps"), 25)
        pg.evaluate(f"()=>__panel.switchTab('{TITLE_TAB}')")
        self.assertEqual(self.bar(pg)["fps"], 30)
        self.assertFalse(pg.evaluate("()=>__panel.container.querySelector('#total-f').readOnly"))

    def test_time_keys_take_one_path(self):
        pg = self.motion_page()
        c = self.ed(pg, "e.comp()")
        # the pointer over the viewer, the focus in the timeline panel: one step per press, one toggle per Space
        pg.mouse.move(700, 300)
        pg.evaluate("()=>{__panel.isHovered=true; __panel._dockPanelEl('motionTimeline').querySelector('.mg-part').focus()}")
        pg.keyboard.press("ArrowRight")
        self.assertEqual(self.bar(pg)["ed"], 1)
        pg.keyboard.press("ArrowRight")
        pg.keyboard.press("ArrowLeft")
        self.assertEqual(self.bar(pg)["ed"], 1)
        pg.keyboard.press("Shift+ArrowRight")
        self.assertEqual(self.bar(pg)["ed"], 11)
        pg.keyboard.press("Home")
        self.assertEqual(self.bar(pg)["ed"], 0)
        pg.keyboard.press("End")
        self.assertEqual(self.bar(pg)["ed"], c["duration"] - 1)
        pg.keyboard.press("Home")
        pg.keyboard.press("Space")
        self.assertTrue(self.bar(pg)["playing"])
        pg.keyboard.press("Space")
        self.assertFalse(self.bar(pg)["playing"])
        # not hovered: the editor still answers, through the same transport, still once
        pg.evaluate("()=>{__panel.isHovered=false}")
        pg.keyboard.press("ArrowRight")
        self.assertEqual(self.bar(pg)["ed"], 1)
        pg.keyboard.press("Space")
        self.assertTrue(self.bar(pg)["playing"])
        pg.keyboard.press("Space")
        self.assertFalse(self.bar(pg)["playing"])
        self.assertEqual(self.errors, [])

    def test_a_saved_layout_that_names_the_old_layers_panel_loads(self):
        pg = self.motion_page()
        old = {"left": {"width": 120, "panels": [{"id": "history", "size": 1, "hidden": True, "tab": "g1", "behind": False},
                                                 {"id": "motionLayers", "size": 1, "hidden": False, "tab": "g1", "behind": True}]},
               "right": {"width": 300, "panels": [{"id": "params", "size": 1, "hidden": False},
                                                  {"id": "motionProps", "size": 2, "hidden": False}]},
               "bottom": {"height": 240, "panels": [{"id": "motionTimeline", "size": 1, "hidden": False}]}}
        self.assertTrue(pg.evaluate("(d)=>__panel.applyDockData(d)", old))
        pg.wait_for_timeout(200)
        ids = pg.evaluate("()=>__panel.dockPanelEntries().map(p=>p.id)")
        self.assertNotIn("motionLayers", ids)
        self.assertEqual(len(ids), len(set(ids)))
        # the panel it shared a tab with is simply a panel now; nothing is left behind
        hist = pg.evaluate("()=>__panel.dockRailsView().left.panels.find(p=>p.id==='history')")
        self.assertFalse(hist.get("tab"))
        self.assertFalse(hist.get("behind"))
        self.assertNotIn("motionLayers", str(pg.evaluate("()=>__panel.serializeDock()")))
        self.assertEqual(pg.evaluate("()=>__panel.shadowRoot.querySelectorAll('#motionLayers-panel').length"), 0)
        # Motion panels are still up and still hold the editor
        self.assertTrue(pg.evaluate("()=>__panel.isPanelDocked('motionTimeline') && __panel.isPanelDocked('motionProps')"))
        self.assertTrue(pg.evaluate("()=>!!__panel._dockPanelEl('motionTimeline').querySelector('.mg-layer-row')"))
        # the same layout again (as a layout switch would hand it in)
        self.assertTrue(pg.evaluate("(d)=>__panel.applyDockData(d)", old))
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
