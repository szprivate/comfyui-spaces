"""The panel layout as a tree of splits (Sebastian 2026-11-19: "more panels side by side, or split panels horizontally
and vertically"): a panel dragged onto any edge of another panel, of the picture or of the whole area splits that
place; the splitters between them; the layout saved and read back; a layout of the old three rails read into it.

Needs Playwright and node; skipped without them. Run: python -m unittest tests.test_dock_split_browser
Serves tests/harness/dock.html (the REAL viewer js, ComfyUI stubbed) on a free port.
Screenshots with DOCK_SPLIT_SHOTS=<folder>.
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
SHOTS = os.environ.get("DOCK_SPLIT_SHOTS")

# The layout as a short string: V the picture, a panel by its id (hidden ones left out), a split as row(...) / col(...).
SHAPE = """()=>{const sh=(n)=>n.view?'V':n.id?(n.hidden?'':n.id):n.split+'('+n.children.map(sh).filter(Boolean).join(',')+')';
    const prune=(s)=>{let t=s;for(let i=0;i<9;i++)t=t.replace(/(row|col)\\(\\)/g,'').replace(/,,+/g,',').replace(/\\(,/g,'(').replace(/,\\)/g,')');return t};
    return prune(sh(__panel.dockLayout.root))}"""


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@unittest.skipIf(sync_playwright is None or shutil.which("node") is None, "needs playwright and node")
class DockSplitTests(unittest.TestCase):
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
        for channel in ("msedge", "chrome", None):
            try:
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

    def page(self):
        # A context of its own: the layout is kept in localStorage, which pages of one context share.
        ctx = self.browser.new_context(viewport={"width": 1500, "height": 950})
        self.addCleanup(ctx.close)
        pg = ctx.new_page()
        self.errors = []
        pg.on("pageerror", lambda e: self.errors.append(str(e)))
        pg.goto(f"http://127.0.0.1:{self.port}/dock.html")
        pg.wait_for_function("window.__ready===true", timeout=20000)
        pg.evaluate("()=>{const all=document.querySelectorAll('comfyui-image-viewer-panel'); if(all[1]) all[1].style.display='none'}")
        pg.evaluate("()=>{const P=__panel;P.dockPanelTo('browser','right');P.setPanelDocked('browser',true);P.setPanelDocked('history',true);}")
        pg.wait_for_timeout(200)
        return pg

    def shot(self, pg, name):
        if SHOTS:
            os.makedirs(SHOTS, exist_ok=True)
            pg.screenshot(path=os.path.join(SHOTS, name + ".png"))

    @staticmethod
    def rect(pg, sel):
        return pg.evaluate("""(s)=>{const e=s==='view'?__panel.dockViewEl:__panel.shadowRoot.querySelector(s);
            const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height}}""", sel)

    def header(self, pg, sel):
        r = self.rect(pg, sel + " > .panel-titlebar")
        # (clear of the switch at its left and the buttons at its right, also on the narrow History strip)
        return (r["l"] + min(60, r["w"] / 2), r["t"] + r["h"] / 2)

    @staticmethod
    def drag(pg, src, to, steps=12):
        pg.mouse.move(*src)
        pg.mouse.down()
        for i in range(1, steps + 1):
            pg.mouse.move(src[0] + (to[0] - src[0]) * i / steps, src[1] + (to[1] - src[1]) * i / steps)
        pg.wait_for_timeout(50)
        pg.mouse.up()
        pg.wait_for_timeout(200)

    def test_the_default_layout_is_the_rails_around_the_picture(self):
        pg = self.page()
        self.assertEqual(pg.evaluate(SHAPE), "col(row(col(history),V,col(params,browser)))")
        self.assertEqual(pg.evaluate("()=>[__panel._dockSideOf('history'), __panel._dockSideOf('params')]"), ["left", "right"])
        # the picture's place holds the viewport
        self.assertTrue(pg.evaluate("()=>__panel.dockViewEl.contains(__panel.viewport)"))
        self.assertEqual(self.errors, [])

    def test_a_panel_dropped_on_the_top_of_the_picture_goes_over_it(self):
        pg = self.page()
        v = self.rect(pg, "view")
        self.drag(pg, self.header(pg, "#browser-panel"), (v["l"] + v["w"] / 2, v["t"] + 20))
        self.assertEqual(pg.evaluate(SHAPE), "col(row(col(history),col(browser,V),col(params)))")
        b, v2 = self.rect(pg, "#browser-panel"), self.rect(pg, "view")
        self.assertLess(b["b"], v2["t"] + 1, "above the picture")
        self.assertAlmostEqual(b["w"], v2["w"], delta=8, msg="as wide as the picture")
        self.shot(pg, "1-files-over-the-picture")
        self.assertEqual(self.errors, [])

    def test_a_panel_dropped_on_the_side_of_another_puts_them_side_by_side(self):
        pg = self.page()
        p = self.rect(pg, "#params-panel")
        self.drag(pg, self.header(pg, "#browser-panel"), (p["l"] + 10, p["t"] + p["h"] / 2))
        self.assertEqual(pg.evaluate(SHAPE), "col(row(col(history),V,col(row(browser,params))))")
        b, p2 = self.rect(pg, "#browser-panel"), self.rect(pg, "#params-panel")
        self.assertLess(b["r"], p2["l"] + 1, "left of the parameters")
        self.assertAlmostEqual(b["t"], p2["t"], delta=2, msg="beside it, at one height")
        self.shot(pg, "2-side-by-side")
        # the splitter between them trades their width (the rail made wide enough for both to have room to give)
        pg.evaluate("()=>__panel.dockSetRailSize('right', 640)")
        b = self.rect(pg, "#browser-panel")
        sp = pg.evaluate("""()=>{const s=__panel.shadowRoot.querySelector('.stack-splitter.horizontal[data-after="browser"][data-before="params"]');
            const r=s.getBoundingClientRect();return [r.left+r.width/2, r.top+r.height/2]}""")
        before = b["w"]
        self.drag(pg, tuple(sp), (sp[0] - 60, sp[1]), steps=6)
        self.assertAlmostEqual(self.rect(pg, "#browser-panel")["w"], before - 60, delta=3)
        self.assertEqual(self.errors, [])

    def test_a_panel_dropped_on_the_edge_of_the_whole_area_spans_it(self):
        pg = self.page()
        m = self.rect(pg, "#dock-root")
        self.drag(pg, self.header(pg, "#history-panel"), (m["l"] + m["w"] / 2, m["b"] - 4))
        self.assertEqual(pg.evaluate(SHAPE), "col(row(V,col(params,browser)),history)")
        h = self.rect(pg, "#history-panel")
        self.assertAlmostEqual(h["w"], m["w"], delta=8, msg="as wide as everything")
        self.assertEqual(self.errors, [])

    def test_the_middle_of_a_panel_still_makes_a_tab(self):
        pg = self.page()
        p = self.rect(pg, "#params-panel")
        self.drag(pg, self.header(pg, "#history-panel"), (p["l"] + p["w"] / 2, p["t"] + p["h"] / 2))
        self.assertEqual(pg.evaluate("()=>[__panel.isPanelFront('history'), __panel.isPanelFront('params'), __panel.isPanelDocked('params')]"),
                         [True, False, True])
        self.assertEqual(self.errors, [])

    def test_the_layout_is_saved_and_read_back_and_an_old_one_is_read_into_it(self):
        pg = self.page()
        v = self.rect(pg, "view")
        self.drag(pg, self.header(pg, "#browser-panel"), (v["l"] + v["w"] / 2, v["b"] - 40))
        shape = pg.evaluate(SHAPE)
        self.assertEqual(shape, "col(row(col(history),col(V,browser),col(params)))")
        saved = pg.evaluate("()=>__panel.serializeDock()")
        self.assertEqual(saved["v"], 2)
        pg.evaluate("()=>__panel.applyDockData(__panel._defaultDockLayout())")
        self.assertNotEqual(pg.evaluate(SHAPE), shape)
        self.assertTrue(pg.evaluate("(d)=>__panel.applyDockData(d)", saved))
        self.assertEqual(pg.evaluate(SHAPE), shape)
        # A layout of the three rails, as 1.35 and before saved it.
        old = {"left": {"width": 200, "panels": [{"id": "params", "size": 1, "hidden": False}]},
               "right": {"width": 260, "panels": [{"id": "browser", "size": 1, "hidden": False}]},
               "bottom": {"height": 180, "panels": [{"id": "history", "size": 1, "hidden": False}]}}
        self.assertTrue(pg.evaluate("(d)=>__panel.applyDockData(d)", old))
        self.assertEqual(pg.evaluate(SHAPE), "col(row(col(params),V,col(browser)),row(history))")
        self.assertAlmostEqual(self.rect(pg, "#params-panel")["w"], 200, delta=2)  # the rail at its least: 200 + the card
        self.assertEqual(self.errors, [])

    def test_a_panel_put_back_where_it_shipped_finds_its_rail(self):
        pg = self.page()
        # every panel beside the picture in a split of their own: the rail is gone, and comes back for a panel
        v = self.rect(pg, "view")
        self.drag(pg, self.header(pg, "#history-panel"), (v["l"] + v["w"] / 2, v["t"] + 20))
        pg.evaluate("()=>__panel.dockPanelTo('history', 'left')")
        self.assertEqual(pg.evaluate("()=>__panel._dockSideOf('history')"), "left")
        self.assertEqual(self.errors, [])

    # ── spaces: a layout each ──

    TABS = """()=>{const P=__panel; for (const [k,v] of [['other',[{path:'D:/a.png',name:'a.png',external:true}]],['farm:',[]]]) {
        P.allTabs[k]=v; P.tabLabels[k]=k; P.tabOrder.push(k);} P._rebuildTabBar(null); P.switchTab('other');}"""

    def test_each_space_keeps_its_own_layout(self):
        pg = self.page()
        pg.evaluate(self.TABS)
        viewer = pg.evaluate(SHAPE)
        self.assertEqual(pg.evaluate("()=>__panel.dockSpace()"), "viewer")
        # The Farm seen for the first time starts from the layout as it is; a change there stays there.
        pg.evaluate("()=>__panel.switchTab('farm:')")
        self.assertEqual(pg.evaluate("()=>__panel.dockSpace()"), "farm")
        self.assertEqual(pg.evaluate(SHAPE), viewer)
        v = self.rect(pg, "view")
        self.drag(pg, self.header(pg, "#browser-panel"), (v["l"] + v["w"] / 2, v["t"] + 20))
        farm = pg.evaluate(SHAPE)
        self.assertNotEqual(farm, viewer)
        pg.evaluate("()=>__panel.switchTab('other')")
        self.assertEqual(pg.evaluate(SHAPE), viewer, "the Viewer's layout comes back with its tab")
        pg.evaluate("()=>__panel.switchTab('farm:')")
        self.assertEqual(pg.evaluate(SHAPE), farm)
        # Saved with both, read back with both - whichever space is up.
        saved = pg.evaluate("()=>__panel.serializeDock()")
        self.assertEqual((saved["space"], sorted(saved["spaces"])), ("farm", ["viewer"]))
        pg.evaluate("()=>__panel.switchTab('other')")
        pg.evaluate("(d)=>{__panel._dockSpaces={}; __panel.applyDockData(d)}", saved)
        self.assertEqual(pg.evaluate(SHAPE), viewer)
        pg.evaluate("()=>__panel.switchTab('farm:')")
        self.assertEqual(pg.evaluate(SHAPE), farm)
        # Reset: this space's panels back to how they shipped; the other space's stay.
        pg.evaluate("()=>__panel.dockSpaceReset()")
        self.assertEqual(pg.evaluate(SHAPE), "col(row(V,col(params)))")
        pg.evaluate("()=>__panel.switchTab('other')")
        self.assertEqual(pg.evaluate(SHAPE), viewer)
        self.assertEqual(self.errors, [])

    WIDTH = """(id)=>Math.round(__panel.shadowRoot.querySelector('#'+id+'-panel').getBoundingClientRect().width)"""

    def test_a_pane_whose_panels_are_all_folded_keeps_its_width(self):
        # Sebastian 2026-11-20: folding every panel of the right pane squeezed it to a few pixels.
        pg = self.page()
        self.assertEqual(pg.evaluate(SHAPE), "col(row(col(history),V,col(params,browser)))")
        before = [pg.evaluate(self.WIDTH, i) for i in ("params", "browser", "history")]
        for pid in ("params", "browser", "history"):
            pg.evaluate("(id)=>__panel.dockToggleCollapsed(id,true)", pid)
        pg.wait_for_timeout(200)
        after = [pg.evaluate(self.WIDTH, i) for i in ("params", "browser", "history")]
        self.assertEqual(after, before)
        # and the pane can still be resized: a splitter stands between it and the picture
        self.assertTrue(pg.evaluate("()=>!!__panel.shadowRoot.querySelector('.stack-splitter.horizontal[data-before=\"params\"], .stack-splitter.horizontal')"))
        self.shot(pg, "8-folded-pane-keeps-its-width")
        self.assertEqual(self.errors, [])

    def test_the_plus_in_a_title_bar_adds_a_panel_underneath(self):
        pg = self.page()
        pg.evaluate("()=>__panel.setPanelDocked('browser',false)")
        pg.wait_for_timeout(100)
        self.assertEqual(pg.evaluate(SHAPE), "col(row(col(history),V,col(params)))")
        pg.locator("#params-panel .ws-more:visible").click()
        pg.locator(".ws-popup button", has_text="Add panel").click()
        pg.wait_for_timeout(150)
        labels = pg.evaluate("""()=>[...__panel.shadowRoot.querySelectorAll('.pt-add-menu *')]
            .filter(e=>e.children.length===0).map(e=>e.textContent)""")
        self.assertIn("Files", labels)
        self.assertIn("Inspector", labels, "a kind that can multiply offers another of itself")
        self.shot(pg, "9-plus-menu")
        at = pg.evaluate("""()=>{const it=[...__panel.shadowRoot.querySelectorAll('.pt-add-menu *')]
            .find(e=>e.children.length===0&&e.textContent==='Files');const r=it.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}""")
        pg.mouse.click(*at)
        pg.wait_for_timeout(250)
        self.assertEqual(pg.evaluate(SHAPE), "col(row(col(history),V,col(params,browser)))")
        p, b = self.rect(pg, "#params-panel"), self.rect(pg, "#browser-panel")
        self.assertLess(p["b"], b["t"] + 1, "under it")
        self.assertAlmostEqual(p["w"], b["w"], delta=2)
        # The main view has one too; a kind that can multiply and is already open comes up as one MORE of it.
        self.assertTrue(pg.evaluate("()=>!!__panel.shadowRoot.querySelector('#view-add-btn')"))
        pg.evaluate("()=>__panel.dockPanelUnder('history','__view__')")
        self.assertEqual(pg.evaluate(SHAPE), "col(row(col(history),col(V,history@2),col(params,browser)))")
        self.assertTrue(pg.evaluate("()=>__panel.isPanelDocked('history')"), "the first one keeps its place")
        pg.evaluate("()=>__panel.dockCloseInstance('history@2')")
        self.assertEqual(pg.evaluate(SHAPE), "col(row(col(history),V,col(params,browser)))")
        self.shot(pg, "10-added-under")
        self.assertEqual(self.errors, [])

    def test_a_panel_instance_is_saved_with_the_layout_and_closed_for_good(self):
        pg = self.page()
        made = pg.evaluate("""()=>{const P=__panel;
            P.dockPanelUnder('browser','browser');
            const el=P._dockPanelEl('browser@2');
            return { id: P.dockPanelEntries().some(e=>e.id==='browser@2'),
                     title: el && el.querySelector('.pt-name').textContent,
                     cls: el && el.className.includes('dock-instance') };}""")
        self.assertTrue(made["id"])
        self.assertEqual(made["title"], "Files 2")
        self.assertTrue(made["cls"])
        # The layout carries it, and reading it back makes its element again.
        pg.evaluate("()=>{const P=__panel;window.__ser=JSON.parse(JSON.stringify(P.serializeDock()));P.dockCloseInstance('browser@2');}")
        self.assertFalse(pg.evaluate("()=>__panel.dockPanelEntries().some(e=>e.id==='browser@2')"))
        pg.evaluate("()=>__panel.applyDockData(window.__ser)")
        pg.wait_for_timeout(150)
        self.assertTrue(pg.evaluate("()=>__panel.dockPanelEntries().some(e=>e.id==='browser@2'&&!e.hidden)"))
        self.assertTrue(pg.evaluate("()=>!!__panel._dockPanelEl('browser@2')"))
        # Its close takes it for good; the first browser stays.
        pg.evaluate("()=>__panel.dockCloseInstance('browser@2')")
        self.assertFalse(pg.evaluate("()=>!!__panel._dockPanelEl('browser@2')"))
        self.assertTrue(pg.evaluate("()=>__panel.isPanelDocked('browser')"))
        self.assertEqual(self.errors, [])

    def test_a_second_node_graph_views_the_same_network(self):
        pg = self.page()
        out = pg.evaluate("""async () => {
            const P = window.__panel;
            const sleep = (ms) => new Promise(r => setTimeout(r, ms));
            const comp = { format: { width: 640, height: 480, frames: 10, fps: 24 },
                nodes: [ { id: "1", type: "constant", name: "Plate", x: 40, y: 40, inputs: [] },
                         { id: "2", type: "output", name: "Output", x: 40, y: 200, inputs: ["1"] } ],
                output: "2" };
            const f = window.__fetchApi;
            window.__fetchApi = async (p, o) => {
                if (p.startsWith("/imageviewer/comp?")) return { ok: true, json: async () => ({ path: "/tmp/x.comp.json", comp }) };
                if (p.startsWith("/imageviewer/comp")) return { ok: true, json: async () => ({}) };
                return f ? f(p, o) : { ok: false, status: 404, json: async () => ({}) };
            };
            await P.compOpenFile("/tmp/x.comp.json");
            await sleep(600);
            const ed = P._cpActive() && P._cpActive().editor;
            if (!ed) return { err: "no editor" };
            P.dockPanelUnder("compGraph", "compGraph");
            await sleep(250);
            const el = P._dockPanelEl("compGraph@2");
            if (!el) return { err: "no instance" };
            const count = el.querySelectorAll(".cp-node").length;
            // Its own zoom: the world transform differs from the first graph's.
            const g = el.querySelector(".cp-graph");
            const r0 = g.getBoundingClientRect();
            g.dispatchEvent(new WheelEvent("wheel", { clientX: r0.left + 100, clientY: r0.top + 80, deltaY: -300, bubbles: true, cancelable: true }));
            await sleep(100);
            const differ = el.querySelector(".cp-world").style.transform !== P.compGraphPanel.querySelector(".cp-world").style.transform;
            // One model: a move through the editor redraws both; a click selects in both.
            const id = el.querySelector(".cp-node").dataset.id;
            ed.setNodes({ [id]: { x: 300 } });
            await sleep(150);
            const moved = el.querySelector('.cp-node[data-id="' + id + '"]').style.left === "300px"
                && P.compGraphPanel.querySelector('.cp-node[data-id="' + id + '"]').style.left === "300px";
            const saved = P.serializeDock().inst && P.serializeDock().inst["compGraph@2"];
            P.dockCloseInstance("compGraph@2");
            return { count, differ, moved, saved: !!(saved && saved.view),
                     primary: P.compGraphPanel.querySelectorAll(".cp-node").length };
        }""")
        self.assertNotIn("err", out)
        self.assertGreaterEqual(out["count"], 2)
        self.assertTrue(out["differ"], "a viewport of its own")
        self.assertTrue(out["moved"], "the same network, redrawn in both")
        self.assertTrue(out["saved"], "its viewport saved with the layout")
        self.assertGreaterEqual(out["primary"], 2)
        self.assertEqual(self.errors, [])

    def test_virtual_camera_wifi_pairing(self):
        pg = self.page()
        pg.goto(f"http://127.0.0.1:{self.port}/tabs.html")
        pg.wait_for_function("window.__ready===true", timeout=20000)
        pg.set_default_timeout(5000)
        pg.evaluate("""async () => {
            await __panel.spaceOpen('3d');
            await __panel.previzAddMesh('box');
            __panel.setPanelDocked('vcam', true);
            window.sent=[];
            window.WebSocket=class {
                constructor(){this.readyState=1; this.bufferedAmount=0; window.socket=this;}
                send(x){sent.push(x);}
                close(){}
            };
            window.receive=msg=>socket.onmessage({data:JSON.stringify(msg)});
            Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}});
        }""")
        body = pg.locator("#vcam-panel .vc-body:visible")
        body.get_by_role("button", name="Pair phone / Quest via Wi-Fi", exact=True).click(timeout=5000)
        pg.evaluate("""() => {
            receive({event:'addresses',options:['192.168.1.42']});
            receive({event:'pair',url:'https://192.168.1.42:9443/#private',pin:'001234',
                     canOpenWifi:true,customCert:false});
        }""")
        address = body.get_by_label("Quest address")
        private = body.get_by_label("Private pairing link")
        self.assertFalse(private.is_visible())
        self.assertEqual(address.input_value(), "https://192.168.1.42:9443")
        body.get_by_text("Copy address", exact=True).click()
        self.assertEqual(pg.evaluate("copied"), address.input_value())
        launch = body.get_by_text("Open Wi-Fi page via USB", exact=True)
        launch.click()
        self.assertTrue(launch.is_disabled())
        self.assertEqual(pg.evaluate("sent"), ["192.168.1.42", "open-quest-wifi"])
        pg.evaluate("receive({event:'wifiPage',error:'Check the cable.'})")
        self.assertTrue(launch.is_enabled())
        self.assertIn("Check the cable", body.inner_text())
        self.assertIn("001234", body.inner_text())
        launch.click()
        pg.evaluate("receive({event:'wifiPage'})")
        self.assertIn("Check Quest Browser", body.inner_text())
        body.get_by_text("Phone QR code & private link", exact=True).click()
        body.get_by_text("Copy pairing link", exact=True).click()
        self.assertEqual(pg.evaluate("copied"), "https://192.168.1.42:9443/#private")
        pg.evaluate("() => { navigator.clipboard.writeText=async()=>{throw Error()}; document.execCommand=()=>false; }")
        body.get_by_text("Copy address", exact=True).click()
        self.assertEqual(address.evaluate("e=>e.value.slice(e.selectionStart,e.selectionEnd)"), address.input_value())
        self.assertIn("Ctrl+C", body.inner_text())
        pg.evaluate("receive({event:'paired'})")
        self.assertEqual(address.count(), 0)
        self.assertEqual(self.errors, [])

    def test_virtual_camera_scene_update(self):
        pg = self.page()
        pg.goto(f"http://127.0.0.1:{self.port}/tabs.html")
        pg.wait_for_function("window.__ready===true", timeout=20000)
        pg.evaluate("""async () => {
            const p=__panel;
            await p.spaceOpen('3d');
            await p.previzAddMesh('box');
            const loc=p.previzAddLocator();
            window.locatorId=loc.id;
            loc.tracks.position=[{f:0,v:[0,0,0],ease:'linear'},{f:11,v:[11,0,0],ease:'linear'}];
            await p.previzChanged({reload:true});
            p._previzRenderNames={[p.activeTab]:"Reel_0050"};
            p.setPanelDocked('vcam', true);
            const scene=p.previzScene(), box=scene.items.find(i=>i.kind==='mesh');
            scene.length=12;
            box.tracks.position=[{f:0,v:[0,0,0],ease:'linear'},{f:11,v:[2,0,0],ease:'linear'}];
            window.messages=[];
            window.WebSocket=class {
                constructor(){this.readyState=1;this.bufferedAmount=0;window.socket=this;}
                send(x){
                    if(x instanceof Blob) {
                        window.streamed=x.type;
                        createImageBitmap(x).then(image=>{
                            window.streamShape=[image.width,image.height];
                            image.close();
                        });
                        return;
                    }
                    if(typeof x!=='string') return;
                    const m=JSON.parse(x);
                    messages.push(m);
                    if(m.type==='endScene') setTimeout(()=>input({action:'sceneReady'}),0);
                }
                close(){}
            };
            window.input=data=>socket.onmessage({data:JSON.stringify({event:'input',data})});
        }""")
        body = pg.locator("#vcam-panel .vc-body:visible")
        self.assertTrue(body.get_by_role("button", name="Pair phone / Quest via Wi-Fi", exact=True).is_visible())
        bypass = body.get_by_label("Bypass size limits")
        self.assertFalse(bypass.is_checked())
        mode = body.get_by_label("Send")
        for choice in ("snapshot", "off"):
            mode.select_option(choice)
            self.assertFalse(bypass.is_visible())
        mode.select_option("animated")
        self.assertTrue(bypass.is_visible())
        body.get_by_text("Pair Quest via USB", exact=True).click()
        pg.evaluate("""() => {
            socket.onmessage({data:JSON.stringify({event:'paired'})});
            input({action:'preview',mode:'standby'});
            window.streamed=null;
            const cam=__panel._modelView().activeCameraObject();
            window.expectedStart={p:cam.position.toArray(),q:cam.quaternion.toArray()};
            window.actualStart=messages.filter(m=>m.type==='settings').at(-1).startCamera;
            input({action:'preview',mode:'desktop'});
            input({action:'transport',command:'seek',frame:3});
        }""")
        pg.wait_for_function("messages.some(m=>m.type==='timeline' && m.frame===3)",timeout=5000)
        pg.wait_for_function("window.streamed==='image/jpeg'",timeout=5000)
        for key in ("p","q"):
            actual=pg.evaluate("actualStart."+key)
            for a,b in zip(actual,pg.evaluate("expectedStart."+key),strict=True):
                self.assertAlmostEqual(a,b,places=6)
        body.get_by_label("Aspect ratio").select_option(label="9:16")
        pg.evaluate("""() => {
            input({action:"decoded"});
            input({p:[0,0,0],q:[0,0,0,1],source:"Passthrough hands"});
        }""")
        pg.wait_for_function("window.streamShape?.join('x')==='450x800'",timeout=5000)
        body.get_by_label("Aspect ratio").select_option(label="Use camera")
        self.assertFalse(pg.evaluate("messages.some(m=>m.type==='beginScene')"))
        # A rejected transfer can be retried from the same paired panel.
        pg.evaluate("""() => {
            const view=__panel._modelView();
            window.extraLights=Array.from({length:17},()=>new view.libs.THREE.AmbientLight());
            view.scene.add(...extraLights);
            input({action:'scene'});
        }""")
        pg.wait_for_function("messages.some(m=>m.type==='sceneError' && m.message.includes('16 lights'))",timeout=5000)
        self.assertFalse(pg.evaluate("messages.some(m=>m.type==='beginScene')"))
        bypass.check()
        self.assertTrue(body.get_by_text("Large transfers can exhaust memory",exact=False).is_visible())
        body.get_by_text("Update scene",exact=True).click()
        pg.wait_for_function("messages.some(m=>m.type==='endScene')", timeout=10000)
        self.assertTrue(pg.evaluate("messages.some(m=>m.type==='beginScene' && m.counts.lights>=17)"))
        pg.evaluate("() => { __panel._modelView().scene.remove(...extraLights); }")
        body.get_by_text("12 frames", exact=True).wait_for(timeout=5000)
        self.assertTrue(pg.evaluate("messages.some(m=>m.type==='scenePart' && m.data.includes('motion'))"))
        pg.evaluate("""() => {
            input({action:'preview',mode:'standby'});
            __panel.setFrame(6);
            messages.length=0;
        }""")
        self.assertFalse(body.get_by_text("Record take", exact=True).is_visible())
        pg.wait_for_function("messages.some(m=>m.type==='timeline' && m.frame===6)",timeout=5000)
        state = pg.evaluate("""() => {
            const p=__panel;
            p.playbackRange={start:2,end:9};
            const run=(command,frame)=>{
                input({action:'transport',command,frame});
                return [p.currentFrame,p.isPlaying];
            };
            const states=[run('toggle'),run('toggle'),run('start'),run('prev'),run('next'),
                run('seek',99),run('toggle'),run('seek',5),run('seek',null),run('end')];
            const clock=messages.filter(m=>m.type==='timeline').at(-1);
            input({action:'preview',mode:'local'});
            states.push(run('prev'));
            p.playbackRange=null;
            return {states,clock};
        }""")
        self.assertEqual(state["states"], [[6,True],[6,False],[2,False],[2,False],[3,False],
            [9,False],[2,True],[5,False],[5,False],[9,False],[8,False]])
        self.assertEqual(state["clock"], {"type":"timeline","frame":9,"start":2,"end":9,"playing":False,"rate":0,
            "camera":"Perspective","timecode":"00:00:00:09"})
        body.locator("summary",has_text="Quest scene").click()
        bypass.uncheck()
        body.get_by_text("Update scene",exact=True).click()
        pg.wait_for_function("messages.some(m=>m.type==='endScene')", timeout=10000)
        self.assertFalse(pg.evaluate("messages.some(m=>m.key?.startsWith('geometries/'))"))
        pg.wait_for_function("messages.some(m=>m.type==='settings' && !m.recording)", timeout=5000)
        pg.evaluate("""() => {
            input({action:"preview",mode:"standby"});
            const standby=messages.filter(m=>m.type==="settings").at(-1);
            input({action:"tracking",mountIndex:standby.mounts.findIndex(n=>n.startsWith("Locator ·")),moveSpeed:.25,turnSpeed:2});
            input({mm:50,focus:2.5,aperture:1.8,ev:-1});
            input({action:"preview",mode:"ar-local"});
            window.originalFov=__panel._modelView().activeCameraObject().fov;
            const before=messages.filter(m=>m.type==="settings").at(-1);
            input({action:"format",ratioIndex:before.ratios.indexOf("9:16"),filmIndex:before.films.indexOf("Super 35")});
            window.fmt=messages.filter(m=>m.type==="settings").at(-1);
            input({p:[4,3,2],q:[0,0,0,1],source:"Passthrough hands",filtered:true});
        }""")
        self.assertEqual(pg.evaluate("[fmt.moveSpeed,fmt.turnSpeed,fmt.constrained]"),[.25,2,True])
        self.assertAlmostEqual(pg.evaluate("fmt.aspect"),9/16)
        pg.evaluate("__panel.setFrame(10)")
        pg.wait_for_timeout(40)
        pg.evaluate('input({p:[4,3,2],q:[0,0,0,1],source:"Passthrough hands"})')
        self.assertEqual(pg.evaluate('messages.filter(m=>m.type==="roomPose").at(-1).mountFrame'),10)
        self.assertAlmostEqual(pg.evaluate('messages.filter(m=>m.type==="roomPose").at(-1).p[0]'),6,places=5)
        self.assertAlmostEqual(pg.evaluate("fmt.filmHeight"),24.89*16/9)
        self.assertEqual(body.get_by_label("Aspect ratio").input_value(),"9:16")
        body.get_by_text("Record take",exact=True).click(timeout=5000)
        self.assertTrue(body.get_by_label("Film back").is_disabled())
        pg.evaluate("""() => {
            input({action:"format",ratioIndex:0,filmIndex:0});
            input({p:[5,3,2],q:[0,0,0,1],source:"Passthrough hands"});
        }""")
        body.get_by_text("Stop & save",exact=True).click(timeout=5000)
        saved = pg.evaluate("""() => {
            const take=__panel.previzScene().items.at(-1);
            input({action:"preview",mode:"standby"});
            return [take.kind,take.tracks.position[0].v,take.focusDistance,take.fStop,take.previewEV,
                take.resolution,take.filmback,take.parent===locatorId];
        }""")
        self.assertEqual(saved, ["camera",[-4,3,2],2.5,1.8,-1,[1080,1920],[24.89,18.66],True])
        self.assertAlmostEqual(pg.evaluate("__panel._modelView().activeCameraObject().fov"),pg.evaluate("originalFov"))
        self.assertFalse(body.get_by_text("Record take",exact=True).is_visible())
        body.get_by_text("Disconnect",exact=True).click()
        self.assertTrue(body.get_by_text("Pair Quest via USB",exact=True).is_visible())
        self.assertEqual(self.errors, [])

    def test_quest_live_camera_switch(self):
        pg = self.page()
        pg.goto(f"http://127.0.0.1:{self.port}/tabs.html")
        pg.wait_for_function("window.__ready===true",timeout=20000)
        pg.evaluate("""async () => {
            const p=__panel;
            await p.spaceOpen("3d");
            await p.previzAddMesh("box");
            const car=p.previzAddLocator();
            car.tracks.position=[{f:0,v:[0,0,0],ease:"linear"},{f:10,v:[10,0,0],ease:"linear"}];
            const a=p.previzAddCamera(), b=p.previzAddCamera();
            a.name="Chase";a.position=[1,2,3];a.rotation=[0,0,0];
            b.name="Side";b.position=[7,8,9];b.focusDistance=13;
            await p.previzChanged({reload:true});
            p.previzConstrain("parent",{driven:a.id,targets:[car.id],maintainOffset:true});
            p.previzLookThroughHere(a.id);
            p.setPanelDocked("vcam",true);
            window.messages=[];
            window.WebSocket=class {
                constructor(){this.readyState=1;this.bufferedAmount=0;window.socket=this;}
                send(x){if(typeof x==="string")messages.push(JSON.parse(x));}
                close(){}
            };
            window.latest=type=>messages.filter(m=>m.type===type).at(-1);
            window.input=data=>socket.onmessage({data:JSON.stringify({event:"input",data})});
            window.switchCam=command=>input({action:"camera",command});
            window.live=()=>p._modelView().activeCameraObject().position.toArray();
        }""")
        body=pg.locator("#vcam-panel .vc-body:visible")
        body.get_by_text("Pair Quest via USB",exact=True).click(timeout=5000)
        pg.evaluate("""() => {
            socket.onmessage({data:JSON.stringify({event:"paired"})});
            input({action:"preview",mode:"standby"});
            input({action:"preview",mode:"desktop"});
            input({p:[0,0,0],q:[0,0,0,1]});
        }""")
        self.assertEqual(pg.evaluate("latest('timeline').camera"),"Chase")
        self.assertTrue(pg.evaluate("latest('settings').constrained"))
        pg.wait_for_timeout(30)
        displacement=pg.evaluate("""() => {
            input({p:[1,0,0],q:[0,0,0,1]});
            const x=live()[0];
            __panel._modelView().applyFrame(6);
            const moved=live()[0];
            __panel._modelView().applyFrame(0);
            return [x,moved,live()[0]];
        }""")
        self.assertGreater(displacement[0],1)
        self.assertAlmostEqual(displacement[1],displacement[0]+6)
        self.assertAlmostEqual(displacement[2],displacement[0])
        pg.evaluate("switchCam('next')")
        self.assertEqual(pg.evaluate("latest('timeline').camera"),"Side")
        self.assertEqual(pg.evaluate("latest('settings').startCamera.p"),[7,8,9])
        self.assertEqual(pg.evaluate("latest('settings').focus"),13)
        pg.evaluate("switchCam('prev')")
        self.assertEqual(pg.evaluate("latest('timeline').camera"),"Chase")
        pg.evaluate("""() => {
            input({p:[1,0,0],q:[0,0,0,1],cameraVersion:1});
            input({p:[0,0,0],q:[0,0,0,1],cameraVersion:2});
            input({action:"record"});switchCam("next");
        }""")
        self.assertTrue(pg.evaluate("latest('settings').recording"))
        self.assertEqual(pg.evaluate("latest('timeline').camera"),"Chase")
        body.get_by_text("Stop & save",exact=True).click(timeout=5000)
        self.assertEqual(pg.evaluate("__panel.previzScene().items.at(-1).name"),"Chase_take001")
        pg.evaluate("switchCam('new')")
        pg.wait_for_function("latest('settings').cameraVersion===3",timeout=5000)
        self.assertEqual(pg.evaluate("latest('timeline').camera"),"Camera")
        self.assertEqual(pg.evaluate("__panel.previzScene().items.at(-1).id===__panel.previzLookingThrough()"),True)
        self.assertEqual(pg.evaluate("latest('settings').startCamera.p"),[1,2,3])
        self.assertEqual(self.errors,[])

    def test_virtual_camera_in_3d_add_menu(self):
        pg = self.page()
        pg.goto(f"http://127.0.0.1:{self.port}/tabs.html")
        pg.wait_for_function("window.__ready===true", timeout=20000)
        pg.evaluate("async () => { await __panel.spaceOpen('3d'); await __panel.previzAddMesh('box'); }")
        pg.locator("#params-panel .ws-more:visible").first.click(timeout=5000)
        pg.locator(".ws-popup button", has_text="Add panel").click()
        menu = pg.locator(".pt-add-menu")
        labels = menu.inner_text().splitlines()
        self.assertLess(labels.index("3D"), labels.index("Virtual Camera"))
        self.assertLess(labels.index("Virtual Camera"), labels.index("MATCHMOVE"))
        menu.get_by_text("Virtual Camera", exact=True).click(timeout=5000)
        pg.locator("#vcam-panel .vc-body:visible").wait_for(timeout=5000)
        self.assertIn("params,vcam", pg.evaluate(SHAPE))
        pg.locator("#vcam-panel .ws-more:visible").click(timeout=5000)
        pg.locator(".ws-popup button", has_text="Add panel").click()
        self.assertIn("✓  Virtual Camera", menu.text_content())
        self.assertEqual(self.errors, [])

    def test_shader_panel_navigation_and_docking(self):
        pg = self.page()
        pg.goto(f"http://127.0.0.1:{self.port}/tabs.html")
        pg.wait_for_function("window.__ready===true", timeout=20000)
        # A minimal catalog keeps the graph gestures independent of a Blender install.
        def node(name, inputs, outputs):
            def sockets(names):
                return [dict(id=k, name=k, type="SHADER") for k in names]
            return dict(label=name, group="Shader", inputs=sockets(inputs), outputs=sockets(outputs), settings={})
        catalog = dict(BsdfPrincipled=node("Principled", [], ["BSDF"]),
                       OutputMaterial=node("Output", ["Surface"], []), TexNoise=node("Noise", [], ["Fac"]))
        pg.route("**/imageviewer/blender", lambda route: route.fulfill(json=catalog))
        pg.evaluate("""async () => {
            const p = __panel;
            await p.spaceOpen("3d");
            await p.previzAddMesh("box");
            p.setPanelDocked("shader3d", true);
        }""")
        pg.locator("#shader3d-panel .shader-start:visible").click(timeout=5000)
        canvas = pg.locator(".shader-dock .canvas")
        canvas.wait_for(timeout=5000)
        pg.wait_for_timeout(150)

        def transform():
            return canvas.evaluate("""el => {
                const m = new DOMMatrix(getComputedStyle(el.querySelector(".board")).transform);
                return [m.a, m.e, m.f];
            }""")

        box = canvas.bounding_box()
        x, y = box["x"]+50, box["y"]+40
        scale, left, top = transform()
        pg.mouse.move(x, y)
        pg.mouse.wheel(0, -180)
        pg.wait_for_timeout(200)
        zoom, dx, dy = transform()
        self.assertGreater(zoom, scale)
        self.assertAlmostEqual((50-dx)/zoom, (50-left)/scale, delta=.1)
        self.assertAlmostEqual((40-dy)/zoom, (40-top)/scale, delta=.1)
        self.drag(pg, (x, y), (x+45, y+20))
        self.assertAlmostEqual(transform()[1], dx+45, delta=1)
        self.assertAlmostEqual(transform()[2], dy+20, delta=1)
        pg.keyboard.press("f")
        self.assertEqual(transform(), [scale, left, top])

        pg.locator(".shader-dock").get_by_text("+ Add", exact=True).click()
        view = self.rect(pg, "view")
        self.drag(pg, self.header(pg, "#shader3d-panel"), (view["l"]+35, view["t"]+view["h"]/2))
        self.assertLessEqual(self.rect(pg, "#shader3d-panel")["r"], self.rect(pg, "view")["l"])
        saved = pg.evaluate("() => __panel.serializeDock()")
        pg.evaluate("() => __panel.dockPanelTo('shader3d', 'bottom')")
        self.assertTrue(pg.evaluate("layout => __panel.applyDockData(layout)", saved))
        self.assertLessEqual(self.rect(pg, "#shader3d-panel")["r"], self.rect(pg, "view")["l"])
        pg.locator("#shader3d-panel .ws-more:visible").click()
        pg.locator(".ws-popup button", has_text="Close panel").click()
        pg.evaluate('() => __panel.setPanelDocked("shader3d", true)')
        self.assertEqual(canvas.locator("article").count(), 3)
        self.assertEqual(self.errors, [])

    def test_a_second_parameters_panel_is_a_channel_box_with_its_own_pin(self):
        # tabs.html: the bare viewer; a 3D space makes the Parameters panel the Channel Box.
        pg = self.page()
        pg.goto(f"http://127.0.0.1:{self.port}/tabs.html")
        pg.wait_for_function("window.__ready===true", timeout=20000)
        out = pg.evaluate("""async () => {
            const P = window.__panel;
            const sleep = (ms) => new Promise(r => setTimeout(r, ms));
            P.spaceOpen("3d");
            await sleep(400);
            await P.previzAddPrimitive("box");
            await sleep(200);
            const boxId = P.previzSelectedIds()[0];
            P.setPanelDocked("params", true);
            await sleep(200);
            P.dockPanelUnder("params", "params");
            await sleep(250);
            const el = P._dockPanelEl("params@2");
            if (!el) return { err: "no instance" };
            const title = el.querySelector(".params-title").textContent;
            const rows = el.querySelectorAll(".cb-row").length;
            await P.previzAddPrimitive("sphere");
            await sleep(250);
            const sphId = P.previzSelectedIds()[0];
            const nameOf = (root) => { const n = root.querySelector(".cb-name"); return n ? n.value : null; };
            const follows = nameOf(el);
            el.querySelector(".params-lock-btn").click();
            await sleep(150);
            P.previzSelect(boxId);
            await sleep(250);
            const primaryAfter = nameOf(P.paramsPanel), pinned = nameOf(el);
            const scene = P.previzScene();
            const item = (id) => scene.items.find(i => i.id === id);
            const inp = el.querySelector('.cb-row[data-ch="position.0"] .cb-val');
            inp.value = "5";
            inp.dispatchEvent(new Event("change", { bubbles: true }));
            await sleep(250);
            const boxX = item(boxId).position[0], sphX = item(sphId).position[0];
            const saved = P.serializeDock().inst && P.serializeDock().inst["params@2"];
            return { title, rows, follows, primaryAfter, pinned, boxX, sphX,
                     saved: !!(saved && saved.locked && saved.pin && saved.pin.itemId === sphId) };
        }""")
        self.assertNotIn("err", out)
        self.assertEqual(out["title"], "Inspector")
        self.assertGreater(out["rows"], 5)
        self.assertEqual(out["follows"], "Sphere", "unlocked, it follows the selection")
        self.assertEqual(out["primaryAfter"], "Box")
        self.assertEqual(out["pinned"], "Sphere", "locked, it keeps its item")
        self.assertEqual(out["boxX"], 0, "the edit went to the pinned item, not the selection")
        self.assertEqual(out["sphX"], 5)
        self.assertTrue(out["saved"], "the pin saved with the layout")
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
