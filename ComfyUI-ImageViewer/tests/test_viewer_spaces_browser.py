"""Renders go into the one Viewer tab as groups, and the bar opens each space, in a real browser.

The REAL viewer js against stubbed ComfyUI scripts (tests/harness/tabs.html):

- a send naming a tab (the agent's, or a Send to Viewer node's) is a group of the Viewer tab, not a tab;
- a new render is put on screen only while the newest one is (live, or the top snapshot picked); looking
  at an older one, or at another tab, it waits in the History;
- a Roto / SAM3 node's picture is a group of the Viewer tab too, and its tool coming up from the canvas
  selection shows that node's newest picture there;
- "Open 3D…" / "Open Edit…" bring up the tab of that kind that is open, else make an empty one;
- "Open Viewer…" brings up the Viewer tab (made empty when there is none) and the Viewer space's own panel
  layout: the picture in the middle, the History on the left, the File browser and Parameters on the right.

Needs Playwright with an installed Edge or Chrome and node; skipped without them.
Run: python -m unittest tests.test_viewer_spaces_browser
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

SETUP = """async () => {
  const P = window.__panel;
  const { app } = await import('/scripts/app.js');   // the stand-in's graph is empty
  app.graph.nodes = app.graph.nodes || []; app.graph.links = app.graph.links || {};
  P.setViewerToggleState(true);
  window.__send = (name, tab, extra = {}) => P.updateData({ unique_id: '50', tab_name: tab,
      tabs: { tab: [{ path: `D:/out/${name}.png`, filename: `${name}.png`, type: 'output', ...extra }] } }, null);
  window.__shown = () => { const f = (P.allTabs[P.activeTab] || [])[P.isViewingHistory ? 0 : 0] || {};
      const s = P.agentViewerState(); return { tab: P.activeTab, item: s.item ? s.item.path : null, group: s.item ? s.item.group : null,
      tabs: Object.keys(P.allTabs), history: P.history.all.length }; };
}"""


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@unittest.skipIf(sync_playwright is None or shutil.which("node") is None, "needs playwright and node")
class ViewerSpacesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = _free_port()
        env = dict(os.environ, PORT=str(cls.port), HARNESS_MEDIA="1")
        cls.server = subprocess.Popen(["node", os.path.join(ROOT, "tests", "harness", "server.mjs"), ROOT], env=env,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{cls.port}/tabs.html", timeout=1).read()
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

    def skin_page(self):
        pg = self.page(desktop_host=True)
        pg.evaluate("""async () => {
            const { app } = await import('/scripts/app.js');
            const S = await import('/extensions/viewer/imageViewer_settings.js');
            const p = __panel, defs = S.viewerSettings(() => p);
            const vals = Object.fromEntries(defs.map(d => [d.id,d.defaultValue]));
            app.extensionManager.setting = {
                get: id => vals[id],
                set: async (id,v) => {
                    const old = vals[id];
                    vals[id] = v;
                    defs.find(d => d.id === id)?.onChange?.(v,old);
                }
            };
            await S.applyStartupPrefs();
            window.settings = app.extensionManager.setting;
            const page = S.renderViewerSettingsPage();
            window.skin = page.querySelector('[data-id="ImageViewer.Colours.Preset"] select');
            window.choose = value => {
                skin.value = value;
                skin.dispatchEvent(new Event('change'));
            };
            p._themeApply();
        }""")
        return pg

    def test_workspace_skins_follow_accent_and_reach_open_windows(self):
        pg = self.skin_page()
        pg.evaluate("""() => {
            const p = __panel;
            p.setPanelDocked('history',true);
            window.group = p.movePanel('history');
            window.appearance = () => [
                getComputedStyle(p.container).colorScheme,
                group.win.getComputedStyle(p.historyPanel).backgroundColor,
                getComputedStyle(p.shadowRoot.querySelector('#viewport')).backgroundColor
            ];
        }""")
        self.assertEqual(pg.evaluate("skin.value"), "slate")
        slate = ["dark", "rgb(34, 41, 49)", "rgb(16, 20, 26)"]
        daylight = ["light", "rgb(246, 247, 246)", "rgb(25, 27, 30)"]
        self.assertEqual(pg.evaluate("appearance()"), slate)
        pg.evaluate("choose('daylight')")
        self.assertEqual(pg.evaluate("appearance()"), daylight)
        pg.evaluate("""() => {
            const style = document.documentElement.style;
            style.setProperty('--background','#080808');
            style.setProperty('--primary','#1965cb');
        }""")
        pg.wait_for_function("getComputedStyle(__panel.container).getPropertyValue('--sp-accent').trim()==='#1965cb'",
                             timeout=3000)
        self.assertEqual(pg.evaluate("appearance()"), daylight)
        pg.evaluate("choose('slate')")
        self.assertEqual(pg.evaluate("appearance()"), slate)
        pg.evaluate("choose('paint')")
        self.assertEqual(pg.evaluate("appearance()[1]"), "rgb(27, 27, 31)")
        pg.evaluate("choose('daylight')")
        pg.wait_for_function("settings.get('ImageViewer.Colours.Panel') === 'f6f7f6'", timeout=3000)
        pg.evaluate("settings.set('ImageViewer.Colours.Panel', 'dfdfdf')")
        self.assertEqual(pg.evaluate("settings.get('ImageViewer.Colours.Preset')"), "custom")
        self.assertEqual(pg.evaluate("appearance()[1]"), "rgb(223, 223, 223)")
        pg.evaluate("__panel.movePanel('history',null)")
        self.assertEqual(self.errors, [])

    def test_automation_skins_follow_canvas_and_detached_inspector(self):
        pg = self.skin_page()
        pg.set_default_timeout(5000)
        pg.evaluate("""() => {
            // The desktop harness also mounts a second full-screen viewer.
            for (const p of document.querySelectorAll('comfyui-image-viewer-panel')) {
                if (p !== __panel) p.remove();
            }
            __panel.newSpaceTab('automation');
            __panel.setPanelDocked('params',true);
        }""")
        root = pg.locator(".au-root:visible")
        root.get_by_text("Match a look", exact=True).click()
        pg.evaluate("""() => {
            const p = __panel;
            const background = el => el.ownerDocument.defaultView.getComputedStyle(el).backgroundColor;
            window.automationColors = () => [
                background(p.container.querySelector('.au-root')),
                background(p.container.querySelector('.au-stage')),
                background(p.paramsPanel.querySelector('.au-inspector')),
                background(p.paramsPanel.querySelector('.au-inspector input'))
            ];
        }""")
        slate = ["rgb(34, 41, 49)", "rgb(16, 20, 26)", "rgb(34, 41, 49)", "rgb(24, 31, 39)"]
        daylight = ["rgb(246, 247, 246)", "rgb(229, 230, 229)", "rgb(246, 247, 246)", "rgb(230, 233, 235)"]
        self.assertEqual(pg.evaluate("automationColors()"), slate)
        pg.evaluate("choose('daylight')")
        self.assertEqual(pg.evaluate("automationColors()"), daylight)
        pg.evaluate("__panel.movePanel('params')")
        for skin, colors in [("slate",slate), ("daylight",daylight)]:
            pg.evaluate("name=>choose(name)", skin)
            self.assertEqual(pg.evaluate("automationColors()"), colors)
        pg.evaluate("__panel.movePanel('params',null)")
        root.get_by_role("button", name="Add node", exact=True).click()
        self.assertEqual(root.locator(".au-node-menu").evaluate("e=>getComputedStyle(e).backgroundColor"), daylight[0])
        pg.keyboard.press("Escape")
        root.get_by_role("button", name="Run", exact=True).click()
        self.assertEqual(root.locator(".au-runs").evaluate("e=>getComputedStyle(e).backgroundColor"), daylight[1])
        self.assertEqual(self.errors, [])

    def test_desktop(self):
        pg = self.page(True)
        pg.evaluate("""() => {
            const app = document.createElement('div')
            app.id = 'vue-app'
            const close = document.createElement('button')
            close.textContent = 'X'
            app.append(close)
            window.addEventListener('keydown', e => {
                if (e.key === 'Shift') close.style.visibility = 'visible'
            })
            document.body.prepend(app)
            window.original = __panel.historyPanel
            if (!__panel.isPanelFront('comfyGraph')) throw Error("Graph missing from default Viewer")
        }""")
        pg.wait_for_function("document.querySelector('#vue-app').style.visibility === 'visible'", timeout=3000)
        self.assertTrue(pg.evaluate("""() => {
            const r = document.querySelector('#vue-app').getBoundingClientRect()
            const slot = __panel.comfyGraphPanel.lastElementChild.getBoundingClientRect()
            return !document.querySelector('#vue-app').inert && getComputedStyle(document.querySelector('#vue-app')).opacity === '1'
                && r.width > 100 && r.height > 50 && Math.abs(r.width-slot.width)<1
        }"""))
        pg.evaluate("""() => {
            const p = __panel
            p.comfyGraphPanel.querySelector(".ws-more").click()
            const menu = p.shadowRoot.querySelector(".ws-popup:popover-open")
            if (!menu) throw Error("Graph menu outside the top layer")
            const r = menu.getBoundingClientRect()
            if (!menu.contains(p.shadowRoot.elementFromPoint(r.x+10,r.y+10))) throw Error("Graph menu covered")
            p._previzCloseAddMenu()
            p.togglePanelDocked('comfyGraph')
            p.setPanelDocked('history',true)
            window.g = p.movePanel('history')
            p.movePanel('params',g)
            window.saved = p.serializeDock()
        }""")
        pg.wait_for_function("document.querySelector('#vue-app').style.visibility === 'hidden'", timeout=3000)
        pg.keyboard.down('Shift')
        self.assertTrue(pg.evaluate('''() => {
            const app = document.querySelector('#vue-app')
            return getComputedStyle(app.firstChild).visibility === 'visible'
                && getComputedStyle(app).opacity === '0' && app.inert
        }'''))
        pg.keyboard.up('Shift')
        self.assertEqual(pg.evaluate("saved.windows[0].ids"), ["history","params"])
        self.assertTrue(pg.evaluate("original.ownerDocument === g.win.document && original.clientWidth>0 && original.clientHeight>0"))
        pg.evaluate("g.win.close()")
        pg.wait_for_function("original.ownerDocument === document && original.isConnected",timeout=3000)
        pg.evaluate("__panel.applyDockData(saved)")
        self.assertEqual(pg.evaluate("__panel.windowLayout()[0].ids"), ["history","params"])
        pg.evaluate("__panel.movePanel('history',null)")
        self.assertTrue(pg.evaluate("original === __panel.historyPanel && original.ownerDocument === document"))
        pg.evaluate("__panel.movePanel('params',null)")
        self.assertEqual(self.errors, [])

    def test_desktop_viewer_graph_defaults(self):
        pg = self.page(True)
        self.assertIn("comfyGraph", self.shownRails(pg)["bottom"])
        pg.evaluate("""() => {
            const p = __panel
            p.setPanelDocked("comfyGraph",false)
            const saved = p.serializeDock()
            p.dockSpaceReset()
            if (!p.isPanelFront("comfyGraph")) throw Error("Reset did not restore Graph")
            p.applyDockData(saved)
            if (p.isPanelDocked("comfyGraph")) throw Error("Saved visibility overwritten")
            p.dockViewerPreset()
        }""")
        self.assertTrue(pg.evaluate("__panel.isPanelFront('comfyGraph')"))
        pg.evaluate("async () => { await __panel.spaceOpen('3d'); }")
        self.assertFalse(pg.evaluate("__panel.isPanelFront('comfyGraph')"))
        pg.evaluate("async () => { await __panel.spaceOpen('viewer'); }")
        self.assertTrue(pg.evaluate("__panel.isPanelFront('comfyGraph')"))

    def test_graph_window(self):
        pg = self.page(True)
        pg.wait_for_function("__panel._viewerStateRestored")
        pg.evaluate("""() => {
            const style = document.createElement('style')
            style.textContent = '#vue-app {position:fixed; z-index:20; background:rgb(10, 20, 30)}'
            document.head.append(style)
            window.vue = document.createElement('div')
            vue.id = 'vue-app'
            vue.__vue_app__ = {unsaved:true}
            window.canvas = document.createElement('canvas')
            canvas.onclick = () => canvas.dataset.clicked = 'yes'
            document.addEventListener('litegraph:canvas', e => window.edits.push(e.detail.subType))
            window.edits = []
            vue.append(canvas)
            document.body.prepend(vue)
            __panel.setPanelDocked('comfyGraph',true)
        }""")
        with pg.context.expect_page() as popup:
            pg.evaluate("__panel.comfyGraphPanel.querySelector('.ws-more').click()")
            pg.get_by_text('Move to new window',exact=True).click(timeout=4000)
        win = popup.value
        win.set_default_timeout(4000)
        win.locator('#vue-app canvas').click()
        self.assertTrue(pg.evaluate("""() => {
            const g = __panel.panelWindows.get('comfyGraph')
            const r = vue.getBoundingClientRect()
            return vue.ownerDocument === g.win.document && canvas.dataset.clicked === 'yes'
                && g.win.getComputedStyle(vue).backgroundColor === 'rgb(10, 20, 30)'
                && document.getElementById('vue-app').__vue_app__ === vue.__vue_app__
                && r.width>300 && r.height>150
        }"""))
        win.locator('#vue-app canvas').evaluate('''canvas => {
            canvas.dispatchEvent(new CustomEvent("litegraph:canvas",{bubbles:true,detail:{subType:"after-change"}}))
        }''')
        self.assertEqual(pg.evaluate("edits"), ["after-change"])
        win.locator('.ws-more').click()
        win.get_by_text('Return to main window',exact=True).click()
        pg.wait_for_function("document.getElementById('vue-app') === vue && vue.contains(canvas)")
        pg.evaluate("""() => {
            const p = __panel
            p.setPanelDocked('history',true)
            const g = p.movePanel('history')
            p.movePanel('comfyGraph',g)
            p.windowDrop(g,'comfyGraph',{kind:'tab',ref:{id:'history'}})
            p.dockTabFront('history')
        }""")
        pg.wait_for_function("vue.style.visibility==='hidden'")
        pg.evaluate("__panel.dockTabFront('comfyGraph')")
        pg.wait_for_function("vue.style.visibility==='visible' && vue.ownerDocument !== document")
        pg.evaluate("() => __panel.applyDockData(__panel.serializeDock())")
        pg.wait_for_function("vue.ownerDocument === __panel.panelWindows.get('comfyGraph').win.document")
        pg.evaluate("__panel.panelWindows.get('comfyGraph').win.close()")
        pg.wait_for_function("vue.ownerDocument===document && vue.isConnected && vue.contains(canvas)")
        self.assertEqual(self.errors, [])

    def test_desktop_window_drag(self):
        for panel in ("params", "comfyGraph"):
            with self.subTest(panel=panel):
                self.check_window_drag(panel)

    def check_window_drag(self, panel):
        pg = self.page(True)
        pg.wait_for_function("__panel._viewerStateRestored")
        pg.evaluate("""panel => {
            window.panelId = panel
            const p = window.__panel
            p.setPanelDocked('history',true)
            p.setPanelDocked(panelId,true)
            window.tear = (id,screenX,screenY) => {
                const h = p._dockPanelEl(id).querySelector(".panel-titlebar")
                const emit = (type,x,y) => h.dispatchEvent(new PointerEvent(type,{
                    pointerId:23,button:0,bubbles:true,clientX:x,clientY:y,screenX,screenY
                }))
                emit("pointerdown",20,10)
                emit("pointermove",-150,-90)
                emit("pointerup",-150,-90)
            }
            tear('history',3500,100)
            window.g = p.panelWindows.get('history')
            tear(panelId,4500,100)
            window.h = p.panelWindows.get(panelId)
        }""",panel)
        self.assertTrue(pg.evaluate("!!g && !!h && g!==h"))
        pg.evaluate("""() => {
            const w=g.win
            tear(panelId,w.screenX+w.outerWidth/2,w.screenY+w.outerHeight/2)
        }""")
        self.assertTrue(pg.evaluate("__panel.panelWindows.get(panelId)===g"))
        self.assertTrue(pg.evaluate("__panel._dockPanelEl(panelId).ownerDocument===g.win.document"))
        pg.evaluate("""() => {
            const r=__panel.dockViewEl.getBoundingClientRect()
            tear(panelId,screenX+r.x+r.width/2,screenY+r.y+r.height/2)
        }""")
        self.assertTrue(pg.evaluate("__panel._dockPanelEl(panelId).ownerDocument===document"))
        self.assertEqual(self.errors, [])

    def test_detached_render_headers(self):
        pg = self.page(True)
        pg.wait_for_function("__panel._viewerStateRestored === true")
        with pg.context.expect_page() as popup:
            pg.evaluate("""() => {
                const p = __panel
                for (const id of ['render3d','renderStack']) p.setPanelDocked(id,true)
                window.g = p.movePanel('render3d')
                p.movePanel('renderStack',g)
            }""")
        win = popup.value
        win.set_default_timeout(3500)
        headers = win.locator(".panel-titlebar:visible")
        self.assertEqual(headers.count(), 2)
        first = headers.filter(has_text="Render").first
        first.locator(".ws-more").click()
        self.assertTrue(win.get_by_text("Return to main window",exact=True).is_visible())
        win.keyboard.press("Escape")
        def drag(fraction):
            src = headers.filter(has_text="AI Render Stack").locator(".pt-name").bounding_box()
            dst = pg.evaluate("() => __panel.render3dPanel.getBoundingClientRect().toJSON()")
            win.mouse.move(src["x"]+20, src["y"]+10)
            win.mouse.down()
            win.mouse.move(dst["x"]+dst["width"]/2, dst["y"]+fraction*dst["height"], steps=8)
            win.mouse.up()
        drag(.88)
        self.assertEqual(pg.evaluate("g.root.children[0].split || g.root.split"),"col")
        drag(.5)
        self.assertEqual(headers.count(),1)
        self.assertEqual(headers.locator(".pt-tab").count(),2)
        headers.locator("button.pt-tab").click()
        self.assertTrue(pg.evaluate("__panel.render3dPanel.clientHeight>0 && __panel.isPanelFront('render3d')"))
        self.assertFalse(pg.evaluate("__panel.isPanelFront('renderStack')"))
        pg.evaluate("() => { __panel.movePanel('params',g); }")
        self.assertEqual(headers.count(), 2)
        headers.filter(has_text="Inspector").locator(".pt-name").dblclick()
        self.assertTrue(pg.evaluate("__panel.isPanelMaximized('params')"))
        headers.filter(has_text="Inspector").locator(".pt-name").dblclick()
        self.assertFalse(pg.evaluate("__panel.isPanelMaximized('params')"))
        pg.evaluate("() => {const saved=__panel.serializeDock(); __panel.applyDockData(saved)}")
        self.assertTrue(pg.evaluate("__panel.render3dPanel.querySelectorAll('.pt-tab').length===2"))
        pg.evaluate("__panel.panelWindows.get('render3d').win.close()")
        pg.wait_for_function("__panel.render3dPanel.ownerDocument === document")
        self.assertEqual(self.errors, [])

    def test_desktop_host_without_query_flags(self):
        pg = self.page(desktop_host=True)
        self.assertTrue(pg.locator("#comfyui-image-viewer-panel .ws-comfyGraph").is_visible())
        self.assertTrue(pg.evaluate("!!__panel.engineBadge && !!__panel.comfyGraphPanel"))
        self.assertEqual(self.errors, [])

    def test_desktop_settings_and_graph_without_native_menu(self):
        pg = self.page(desktop_host=True)
        pg.set_default_timeout(4500)
        pg.evaluate("""() => {
            for (const p of document.querySelectorAll('comfyui-image-viewer-panel')) if (p !== __panel) p.remove();
            window.spacesPreferences = {open: page => { window.settingsPage = page }};
            __send("Desk","Shots");
            __panel.setPanelDocked("comfyGraph",false);
        }""")
        pg.locator(".space-menubar .space-tools:visible").click()
        pg.locator(".previz-menu-item:visible", has_text="Engine settings").click()
        self.assertEqual(pg.evaluate("settingsPage"), "engine")
        pg.keyboard.press("Control+Shift+g")
        self.assertTrue(pg.evaluate("__panel.isPanelFront('comfyGraph')"))
        pg.keyboard.press("Meta+Shift+g")
        self.assertFalse(pg.evaluate("__panel.isPanelDocked('comfyGraph')"))
        self.assertEqual(self.errors, [])

    def test_browser_has_no_desktop_controls(self):
        pg = self.page()
        self.assertEqual(pg.locator(".ws-comfyGraph").count(), 0)
        self.assertFalse(pg.evaluate("!!__panel.engineBadge"))

    def page(self, desktop=False, desktop_host=False):
        pg = self.browser.new_page(viewport={"width": 1500, "height": 950})
        self.addCleanup(pg.close)
        self.errors = []
        # The harness serves no three.js: a 3D tab's viewport cannot load here, which is not what is tested.
        pg.on("pageerror", lambda e: None if "/imageviewer/lib/three/" in str(e) else self.errors.append(str(e)))
        if desktop_host:
            pg.add_init_script("window.spacesDesktopHost = true")
        pg.goto(f"http://127.0.0.1:{self.port}/tabs.html" + ("?image_viewer_only=1&spaces_desktop=1" if desktop else ""))
        pg.wait_for_function("window.__ready===true", timeout=20000)
        pg.evaluate("() => localStorage.clear()")
        pg.evaluate(SETUP)
        return pg

    def shown(self, pg):
        return pg.evaluate("() => window.__shown()")

    def shownRails(self, pg):
        """The panels that are up, by the side of the picture they are on, in order."""
        return pg.evaluate("""() => { const r = window.__panel.dockRailsView(), o = {};
            for (const s of ['left', 'right', 'bottom', 'top']) o[s] = r[s].panels.filter((p) => !p.hidden).map((p) => p.id);
            return o; }""")

    def test_sends_are_groups_of_the_viewer_tab_and_the_newest_is_followed(self):
        pg = self.page()
        pg.evaluate("() => { __send('a', 'agentY', { group: 'Characters' }); __send('b', 'side by side'); }")
        st = self.shown(pg)
        self.assertEqual(st["tabs"], ["folder_history"], "no tab per send")
        self.assertEqual((st["tab"], st["item"], st["group"]), ("folder_history", "D:/out/b.png", "side by side"))
        groups = pg.evaluate("() => window.__panel.history.all.map((s) => s[0].group)")
        self.assertEqual(groups, ["side by side", "Characters"], "a group the frames carry is kept")
        # The newest snapshot picked in the strip still counts as the newest: the next render follows.
        pg.evaluate("() => window.__panel.openHistorySnapshot('all', 0)")
        pg.evaluate("() => __send('c', 'agentY')")
        self.assertEqual(self.shown(pg)["item"], "D:/out/c.png")
        self.assertEqual(self.errors, [])

    def test_an_older_snapshot_or_another_tab_stays_on_screen(self):
        pg = self.page()
        pg.evaluate("() => { __send('a', 'agentY'); __send('b', 'agentY'); }")
        pg.evaluate("() => window.__panel.openHistorySnapshot('all', 1)")
        self.assertEqual(self.shown(pg)["item"], "D:/out/a.png")
        pg.evaluate("() => __send('c', 'agentY')")
        st = self.shown(pg)
        self.assertEqual(st["item"], "D:/out/a.png", "looking at an older one: it stays")
        self.assertEqual(st["history"], 3, "the new render is in the History")
        # On another tab (an empty 3D scene), a render does not take the user off it.
        pg.evaluate("() => window.__panel.spaceOpen('3d')")
        pg.evaluate("() => __send('d', 'agentY')")
        st = self.shown(pg)
        self.assertEqual(st["tab"], "previz:new-1")
        self.assertEqual(st["history"], 4)
        self.assertEqual(self.errors, [])

    def test_roto_and_sam3_pictures_are_groups_and_the_tool_shows_its_node(self):
        pg = self.page()
        st = pg.evaluate("""async () => {
          const P = window.__panel;
          const { app } = await import('/scripts/app.js');
          const mk = (id, type, title) => ({ id, type, title, widgets: [{ name: 'tab_name', value: '' }], inputs: [], outputs: [] });
          const roto = mk(30, 'ImageViewerRoto', 'Roto'), send = mk(40, 'ImageViewerSend', 'Send');
          const sam = mk(50, 'ImageViewerSAM3Collector', 'SAM3');
          app.graph.nodes = [roto, send, sam];
          app.graph.getNodeById = (id) => app.graph.nodes.find((n) => String(n.id) === String(id)) || null;
          const pic = (n) => [{ path: `D:/tmp/${n}.png`, filename: `${n}.png`, type: 'temp' }];
          P.updateData({ unique_id: '30', tabs: { tab: pic('roto_in') } }, roto);
          P.updateData({ unique_id: '50', tabs: { tab: pic('sam_in') } }, sam);
          P.updateData({ unique_id: '40', tabs: { tab: pic('render') } }, send);
          const before = { tab: P.activeTab, shown: P.allTabs[P.activeTab][0].filename, node: P.tabSourceNodeIds.folder_history };
          P._toolShowNodePicture(roto);
          return { tabs: Object.keys(P.allTabs), before,
                   groups: P.history.all.map((s) => s[0].group), nodes: P.history.all.map((s) => s[0].fromNode),
                   shown: P.allTabs.folder_history[0].filename, node: String(P.tabSourceNodeIds.folder_history) };
        }""")
        self.assertEqual(st["tabs"], ["folder_history"], "no Roto / SAM3 tab")
        self.assertEqual(st["before"]["shown"], "render.png")
        self.assertEqual(st["groups"], ["Send 40", "SAM3: Send 50", "Roto: Send 30"])
        self.assertEqual(st["nodes"], ["40", "50", "30"])
        self.assertEqual((st["shown"], st["node"]), ("roto_in.png", "30"), "the tool's node's picture comes up")
        self.assertEqual(self.errors, [])

    def test_an_old_tab_name_moves_into_group_and_is_hidden(self):
        pg = self.page()
        st = pg.evaluate("""async () => {
          const { adoptOldTabName } = await import('/extensions/viewer/imageViewer_nodeTools.js');
          const w = (name, value) => ({ name, value, computeSize: () => [100, 20], options: {} });
          const a = { widgets: [w('tab_name', 'shots'), w('group', '')] };
          const b = { widgets: [w('tab_name', 'old'), w('group', 'Characters')] };
          adoptOldTabName(a); adoptOldTabName(b);
          return { a: a.widgets.map((x) => x.value), b: b.widgets.map((x) => x.value),
                   hidden: [a.widgets[0].hidden, a.widgets[1].hidden || false] };
        }""")
        self.assertEqual(st["a"], ["", "shots"])
        self.assertEqual(st["b"], ["", "Characters"], "a group set already wins")
        self.assertEqual(st["hidden"], [True, False])

    def test_open_3d_and_open_edit_reuse_the_open_tab_else_make_one(self):
        pg = self.page()
        pg.evaluate("() => window.__panel.spaceOpen('3d')")
        pg.evaluate("() => window.__panel.spaceOpen('3d')")
        tabs = pg.evaluate("() => window.__panel.tabOrder")
        self.assertEqual([t for t in tabs if t.startswith("previz:")], ["previz:new-1"], "the open 3D tab is reused")
        self.assertTrue(pg.evaluate("() => window.__panel.isPrevizTab('previz:new-1')"), "an empty scene")
        pg.evaluate("() => window.__panel.spaceOpen('edit')")
        pg.wait_for_timeout(200)
        st = pg.evaluate("() => ({ active: window.__panel.activeTab, cuts: window.__panel.tabOrder.filter((k) => k.startsWith('edit:')) })")
        self.assertEqual(len(st["cuts"]), 1)
        self.assertEqual(st["active"], st["cuts"][0])
        pg.evaluate("() => window.__panel.switchTab('previz:new-1')")
        pg.evaluate("() => window.__panel.spaceOpen('edit')")
        pg.wait_for_timeout(200)
        st2 = pg.evaluate("() => ({ active: window.__panel.activeTab, cuts: window.__panel.tabOrder.filter((k) => k.startsWith('edit:')) })")
        self.assertEqual(st2, st, "the open cut comes back, no second one")
        self.assertEqual(self.errors, [])

    def test_open_viewer_puts_its_panels_back_where_its_preset_has_them(self):
        pg = self.page()
        pg.evaluate("() => __send('a', 'agentY')")
        # The Viewer space's panels put away and moved somewhere else by hand.
        pg.evaluate("""async () => { const P = window.__panel;
            await P.spaceOpen('3d'); P.switchTab('folder_history');
            P.dockPanelTo('history', 'bottom'); P.setPanelDocked('browser', false); P.setPanelDocked('params', false); }""")
        self.assertEqual(self.shownRails(pg)["left"], [], "the precondition: nothing on the left")
        pg.evaluate("async () => { await window.__panel.spaceOpen('viewer'); }")
        self.assertEqual(pg.evaluate("() => window.__panel.activeTab"), "folder_history")
        rails = self.shownRails(pg)
        self.assertEqual(sorted(rails["left"]), ["browser", "history"])
        self.assertEqual(rails["right"], ["params"])
        self.assertEqual(rails["bottom"], [], "the picture keeps the middle to itself")
        self.assertEqual(self.errors, [])

    def test_open_viewer_makes_an_empty_viewer_tab_when_there_is_none(self):
        pg = self.page()
        pg.evaluate("async () => { await window.__panel.spaceOpen('3d'); }")
        self.assertNotIn("folder_history", pg.evaluate("() => window.__panel.tabOrder"), "the precondition")
        pg.evaluate("async () => { await window.__panel.spaceOpen('viewer'); }")
        st = pg.evaluate("""() => { const P = window.__panel;
            return { tab: P.activeTab, frames: P.allTabs.folder_history, label: P.tabLabels.folder_history,
                     bar: [...P.container.querySelectorAll('.tab')].map((t) => t.dataset.tab) }; }""")
        self.assertEqual(st["tab"], "folder_history")
        self.assertEqual(st["frames"], [], "an empty tab, as 'Open 3D…' makes an empty scene")
        self.assertEqual(st["label"], "\U0001F5BC Viewer")
        self.assertIn("folder_history", st["bar"])
        self.assertEqual(sorted(self.shownRails(pg)["left"]), ["browser", "history"])
        self.assertEqual(self.errors, [])

    def test_unified_navigation_and_server_status(self):
        pg = self.page(True)
        pg.set_default_timeout(5000)
        # tabs.html mounts a fixture and runs extension setup. Desktop mode
        # makes both full screen, so keep only the fixture under test.
        pg.evaluate("""() => {
            for (const p of document.querySelectorAll('comfyui-image-viewer-panel')) {
                if (p !== __panel) p.remove();
            }
            __send('a','Shots');
        }""")
        rail = pg.locator(".ws-rail")
        self.assertEqual(rail.count(), 1)
        self.assertTrue(rail.evaluate("r=>r.classList.contains('ws-left')"))
        self.assertEqual(pg.locator(".ws-agentChat").count(), 1)
        self.assertEqual(rail.locator(".ws-agentChat").count(), 1)
        self.assertEqual(pg.locator(".ws-count").count(), 0)
        # Matching strokes at the rendered size, including the status indicator
        # and the range control whose old padding squeezed its SVG.
        for selector in (".ws-agentChat", ".ws-comfyGraph", ".ws-engine", "#layout-btn",
                         ".ws-params", "#context-pin", ".ws-search", "#fit-btn", "#range-btn"):
            icon = pg.locator(selector + " > svg")
            self.assertEqual(icon.evaluate("""svg => [
                svg.getAttribute("viewBox"), svg.getAttribute("stroke"), svg.getAttribute("fill"),
                svg.getAttribute("stroke-width"), svg.getAttribute("stroke-linecap"),
                svg.getAttribute("stroke-linejoin"), svg.clientWidth, svg.clientHeight
            ]"""), ["0 0 24 24", "currentColor", "none", "2", "round", "round", 18, 18], selector)
        pin = pg.locator("#context-pin")
        self.assertEqual(pin.inner_text(), "")
        self.assertEqual(pin.locator("path").get_attribute("d"),
                         rail.locator(".ws-pin path").first.get_attribute("d"))
        for panel in ["agentChat", "params"]:
            rail.locator(".ws-" + panel).click()
            self.assertTrue(pg.evaluate("""id => __panel.isPanelFront(id) &&
                __panel.railEl.right.contains(__panel._dockPanelEl(id))""", panel))
        pg.set_viewport_size({"width":720,"height":680})
        pg.wait_for_selector(".compact-workspace:visible")
        for panel in ["agentChat", "params"]:
            rail.locator(".ws-" + panel).click()
            self.assertTrue(pg.evaluate("""id => __panel._dockPanelEl(id)
                .closest('.ws-drawer')?.dataset.wsSide === 'right'""", panel))
        badge = pg.locator(".ws-engine")
        self.assertEqual(badge.inner_text(), "")
        self.assertTrue(badge.locator("svg").is_visible())
        self.assertEqual(rail.locator(".ws-comfyGraph svg rect").count(), 3)
        linked = badge.locator("svg path").get_attribute("d")
        for event, online in [("reconnecting", False), ("reconnected", True),
                              ("status", False), ("status", True)]:
            pg.evaluate("([name,up])=>__api.dispatch(name,up ? {} : null)", [event,online])
            self.assertEqual(badge.locator("svg path").get_attribute("d") == linked, online)
            self.assertEqual(badge.get_attribute("aria-label"),
                             "ComfyUI connected" if online else "ComfyUI unavailable")
            self.assertEqual(badge.locator("svg").evaluate("e => getComputedStyle(e).stroke"),
                             "rgb(82, 190, 130)" if online else "rgb(232, 91, 97)")
        self.assertEqual(self.errors, [])

    def test_sidebar_pins_follow_space_changes(self):
        pg = self.page()
        pg.evaluate("""async () => {
            const p = __panel;
            p.style.width = '1440px';
            __send('a', 'Shots');
            await p.spaceOpen('3d');
            p.dockSetRailSize('left', 246);
            p.dockSetRailSize('right', 305);
            p.setPanelDocked('history', true);
            p.setPanelDocked('params', true);
            await p.spaceOpen('viewer');
            p.dockSetRailSize('left', 317);
            p.dockSetRailSize('right', 365);
            p.workspaceOpenPanel('browser');
            p.workspaceOpenPanel('params');
        }""")
        pin = pg.locator(".ws-left .ws-pin:visible")
        self.assertEqual(pin.count(), 1)
        self.assertEqual(pin.get_attribute("aria-pressed"), "false")
        pin.click()
        self.assertEqual(pin.get_attribute("aria-pressed"), "true")
        def state():
            return pg.evaluate("""() => {
                const p = __panel;
                const sizes = side => parseInt(p.railEl[side].style.width || p.railEl[side].style.flexBasis);
                return [p.isPanelFront('browser'), p.isPanelFront('params'), sizes('left'), sizes('right')];
            }""")
        for space in ['edit', 'comp', '3d']:
            pg.evaluate("kind => __panel.spaceOpen(kind)", space)
            pg.wait_for_timeout(200)
            self.assertEqual(state(), [True, False, 317, 365], space)
        pg.evaluate("""() => {
            __panel.dockSetRailSize('left', 338);
            __panel.workspaceOpenPanel('browser');
            __panel.workspaceOpenPanel('params');
        }""")
        pg.evaluate("() => __panel.spaceOpen('viewer')")
        self.assertFalse(pg.evaluate("() => __panel.isPanelFront('history') || __panel.isPanelFront('browser')"))
        self.assertTrue(pg.evaluate("() => __panel.isPanelFront('params')"))
        pg.evaluate("() => __panel.workspaceOpenPanel('browser')")
        self.assertEqual(state(), [True, True, 338, 365])
        pg.locator(".ws-sliders:visible").click()
        pg.locator(".ws-popup button", has_text="Pin left panels across Spaces").click()
        self.assertEqual(pin.get_attribute("aria-pressed"), "mixed")
        pg.evaluate("() => { __panel.dockSetRailSize('left', 280); __panel.dockSetRailSize('right', 350); }")
        pg.evaluate("() => __panel.spaceOpen('3d')")
        self.assertFalse(pg.evaluate("() => __panel.isPanelFront('browser')"))
        pg.evaluate("() => __panel.workspaceOpenPanel('browser')")
        self.assertEqual(state(), [True, True, 338, 350])
        pin.click()
        self.assertEqual(pin.get_attribute("aria-pressed"), "true")
        pin.click()
        self.assertEqual(pin.get_attribute("aria-pressed"), "false")
        self.assertTrue(pg.evaluate("""() => {
            const p = JSON.parse(localStorage.getItem('Spaces.workspace.controls'));
            return p.left === false && p.right === false;
        }"""))
        self.assertEqual(self.errors, [])

    def test_tools_share_the_navigation_rail(self):
        pg = self.page()
        pg.set_default_timeout(5000)
        pg.evaluate("() => { __send('a','Shots'); __panel.setPanelDocked('history', true); }")
        rail = pg.locator(".ws-left:visible")
        rail.locator(".ws-history").click()
        self.assertEqual(rail.locator(".imageviewer-toolbar button:visible").count(), 4)
        self.assertFalse(pg.evaluate("() => __panel.isPanelFront('history')"))
        pg.evaluate("() => __panel.spaceOpen('edit')")
        rail.locator(".edit-blade-btn:visible").click()
        self.assertTrue(pg.evaluate("() => __panel._editTlUi.blade.classList.contains('on')"))
        self.assertEqual(rail.locator(".edit-tool:visible").count(), 4)
        self.assertEqual(rail.locator(".imageviewer-toolbar:visible").count(), 0)
        pg.evaluate("() => __panel.style.height='300px'")
        self.assertTrue(rail.evaluate("""r => {
            const box = s => r.querySelector(s).getBoundingClientRect();
            return box('.ws-browser').bottom <= box('.ws-tools').top &&
                   box('.ws-rail-body').bottom <= box('.ws-pin').top &&
                   box('.ws-pin').bottom <= r.getBoundingClientRect().bottom &&
                   box('.ws-tools').height > 0;
        }"""))
        rail.locator(".edit-blade-btn:visible").click()
        self.assertFalse(pg.evaluate("__panel._editTlUi.blade.classList.contains('on')"))
        pg.evaluate("() => __panel.switchTab('folder_history')")
        self.assertEqual(rail.locator(".edit-tool:visible").count(), 0)
        self.assertEqual(rail.locator(".imageviewer-toolbar button:visible").count(), 4)
        self.assertEqual(self.errors, [])

    def test_motion_rail_adds_layers_to_the_active_scene(self):
        pg = self.page()
        pg.set_default_timeout(5000)
        pg.evaluate("""() => {
            const p = __panel, key = 'motion:titles.mgscene.json';
            __send('a','Shots');
            p._mgState().tabs[key] = { path: 'titles.mgscene.json',
                pending: { mgscene: 1, comp: { width: 1280, height: 720, fps: 30, duration: 60 }, layers: [] } };
            p._mgMakeTab(key, 'Titles');
            p.switchTab(key);
        }""")
        for label in ["Text", "Rectangle", "Ellipse"]:
            pg.locator(f'.ws-left button[title="Add {label} layer"]').click()
        self.assertEqual(pg.evaluate("() => __panel._mgActive().editor.state.scene.layers.length"), 3)
        self.assertEqual(self.errors, [])

    def test_sidebar_switch_and_close(self):
        pg = self.page()
        pg.set_default_timeout(5000)
        pg.evaluate("() => { __panel.style.width='1400px'; __panel.setPanelDocked('history', true); }")
        for first, second in [('history', 'browser'), ('params', 'agentChat')]:
            for panel in [second, first, first]:
                pg.locator(f".ws-rail .ws-{panel}:visible").click()
            self.assertFalse(pg.evaluate("ids => ids.some(id => __panel.isPanelFront(id))", [first, second]))
            pg.locator(f".ws-rail .ws-{second}:visible").click()
            self.assertTrue(pg.evaluate("id => __panel.isPanelFront(id)", second))
            pg.locator(f".ws-rail .ws-{first}:visible").click()
            pg.evaluate("id => __panel._dockPanelEl(id).querySelector('.panel-titlebar .ws-more').click()", first)
            pg.locator(".ws-popup button", has_text="Close panel").click()
            self.assertFalse(pg.evaluate("ids => ids.some(id => __panel.isPanelFront(id))", [first, second]))
        self.assertEqual(self.errors, [])

    def test_workspace_actions_and_responsive_drawers(self):
        pg = self.page()
        pg.set_default_timeout(4500)
        pg.evaluate("() => {__send('a','Shots');__send('b','Shots')}")
        pg.mouse.move(640, 450)
        pg.keyboard.press("Control+k")
        search = pg.locator(".ws-commands:visible input")
        search.fill("window history")
        pg.keyboard.press("Enter")
        self.assertTrue(pg.evaluate("() => __panel.isPanelFront('history')"))
        pg.locator(".ws-history input:visible").fill("a.png")
        self.assertEqual(pg.locator("#history-strip .history-thumb:visible").count(), 1)
        pg.locator(".ws-history input:visible").fill("")
        pg.locator(".ws-history .ws-list:visible").click()
        self.assertTrue(pg.locator("#history-strip.ws-list:visible").count())
        pg.locator(".ws-sliders:visible").click()
        pg.locator(".ws-popup button", has_text="Comfortable").click()
        self.assertEqual(pg.evaluate("() => __panel.container.dataset.density"), "comfortable")
        layout = pg.evaluate("() => __panel.serializeDock()")
        pg.evaluate("() => __panel.style.width='520px'")
        pg.wait_for_selector(".compact-workspace:visible")
        self.assertLess(pg.locator(".transport:visible").bounding_box()["height"], 42)
        pg.locator(".transport-tools:visible").click()
        pg.locator(".transport-menu button", has_text="Playback speed").click()
        pg.wait_for_selector(".iv-select-menu")
        pg.keyboard.press("Escape")
        self.assertFalse(pg.locator("#history-strip:visible").count())
        pg.locator(".ws-left .ws-history:visible").click()
        pg.wait_for_selector(".ws-drawer #history-strip:visible")
        pg.locator(".ws-left .ws-history:visible").click()
        self.assertFalse(pg.locator("#history-strip:visible").count())
        pg.locator(".space-menubar .ws-menu:visible").click()
        pg.locator(".ws-popup button", has_text="Help").click()
        pg.wait_for_selector(".previz-menu-item:text('Keyboard shortcuts')")
        pg.keyboard.press("Escape")
        pg.evaluate("() => __panel.style.width='1400px'")
        pg.wait_for_selector("#history-strip:visible")
        self.assertEqual(layout, pg.evaluate("() => __panel.serializeDock()"))
        self.assertEqual(self.errors, [])

    def test_spaces_picker_fits_laptop_and_supports_keyboard(self):
        pg = self.page()
        pg.evaluate("""() => {
            Object.assign(__panel.style, {left:'0', top:'0', width:'100vw', height:'100vh'});
            __panel._keyBarContext = () => 'previz';
            __panel.keyBarSync();
        }""")
        for width in (2048, 1440, 1366, 1280):
            pg.set_viewport_size({"width": width, "height": 800})
            self.assertLess(pg.locator(".transport:visible").bounding_box()["height"], 40, width)
        trigger = pg.locator("#tab-bar > .space-trigger:first-child:visible")
        self.assertLess(trigger.bounding_box()["x"], 40)
        self.assertLess(trigger.bounding_box()["y"], 40)
        trigger.press("ArrowDown")
        picker = pg.locator(".space-picker:visible")
        self.assertEqual(picker.locator("button").all_text_contents(),
                         ["Viewer", "3D", "Matchmove", "Comp", "Paint", "Edit", "Automation", "Farm"])
        colors = picker.locator(".bar-group svg").evaluate_all("""icons =>
            icons.map(svg => svg.querySelector('path').getAttribute('fill'))""")
        self.assertEqual(len(set(colors)), 8)
        self.assertEqual(["currentColor"] * 4, trigger.locator("svg path").evaluate_all("ps => ps.map(p => p.getAttribute('fill'))"))
        self.assertTrue(pg.evaluate("""() => {
            const icon = document.createElement('i');
            icon.className = __ext.actionBarButtons[0].icon;
            document.body.append(icon);
            const rendered = getComputedStyle(icon).maskImage.includes('data:image/svg+xml');
            icon.remove();
            return rendered;
        }"""))
        self.assertGreaterEqual(picker.bounding_box()["y"], trigger.bounding_box()["y"] + trigger.bounding_box()["height"])
        pg.keyboard.press("End")
        self.assertTrue(picker.locator("#bar-group-farm").evaluate("b => b.matches(':focus')"))
        pg.keyboard.press("Escape")
        self.assertFalse(picker.is_visible())
        trigger.click()
        pg.mouse.click(15, 500)
        self.assertFalse(picker.is_visible())
        self.assertEqual(self.errors, [])

    def test_sidebar_hover_and_space_menu_actions(self):
        pg = self.page()
        pg.set_default_timeout(4500)
        pg.evaluate("""() => {
            for (const p of document.querySelectorAll('comfyui-image-viewer-panel')) if (p !== __panel) p.remove();
            __send('a','Shots');
        }""")
        self.assertEqual(pg.locator(".tab-bar .ws-plus").count(), 0)
        self.assertTrue(pg.locator(".view-titlebar #fullscreen-btn").is_visible())
        icon = pg.locator(".ws-rail .ws-params:visible")
        icon.hover()
        pg.wait_for_timeout(240)
        self.assertEqual(pg.locator(".ws-rail-tip.show").inner_text(), "Inspector")
        self.assertGreater(float(icon.locator("svg").evaluate("el => getComputedStyle(el).scale")), 1)
        pg.mouse.move(350, 240)
        self.assertEqual(pg.locator(".ws-rail-tip.show").count(), 0)

        def command(menu, label):
            pg.locator(".space-menubar:visible .space-" + menu).click()
            pg.locator(".previz-menu-item:visible", has_text=label).first.click()

        command("tools", "Panel layout")
        pg.wait_for_selector(".iv-select-menu")
        pg.keyboard.press("Escape")
        command("edit", "Annotate")
        self.assertEqual(pg.evaluate("__panel._toolState.active"), "annotate")
        command("edit", "Annotate")
        pg.evaluate("() => __panel.newSpaceTab('automation')")
        pg.wait_for_selector(".au-lib")
        self.assertFalse(pg.locator("#fullscreen-btn").is_visible())
        pg.evaluate("() => __panel.toggleFullscreen(true)")
        self.assertFalse(pg.evaluate("__panel.isFullscreen()"))
        command("view", "Hide node library")
        self.assertFalse(pg.locator(".au-lib").is_visible())
        command("view", "Show node library")
        self.assertTrue(pg.locator(".au-lib").is_visible())
        command("view", "Run history")
        command("edit", "Switch to graph editing")
        pg.wait_for_selector(".au-lib")
        command("file", "Open automation")
        pg.wait_for_selector("dialog.au-open")
        pg.keyboard.press("Escape")
        self.assertEqual(self.errors, [])

    def test_scoped_layouts_and_detached_window_restore(self):
        pg = self.page(True)
        pg.set_default_timeout(5000)
        pg.evaluate("""() => {
            for (const p of document.querySelectorAll('comfyui-image-viewer-panel')) if (p !== __panel) p.remove();
            __send('a','Shots');
            __api.storeUserData = async (name,data) => {
                if (name === 'imageViewer_layouts.json') window.saved = structuredClone(data);
                return {ok:true};
            };
            const p=__panel;
            p._dockSpaceMap().edit = p.serializeDock().root;
            p.setPanelDocked('history',true);
            p.setPanelDocked('params',true);
        }""")
        dialog = pg.locator(".layout-editor[open]")

        def menu(value):
            pg.evaluate("""value => {
                const select = __panel.layoutSel;
                select.value = value;
                select.dispatchEvent(new Event('change'));
            }""", value)

        def save(value, name):
            menu(value)
            dialog.locator("input").fill(name)
            dialog.get_by_role("button", name="Save", exact=True).click()
            dialog.wait_for(state="hidden")

        save("__store_space__", "Shot")
        self.assertTrue(pg.evaluate("!saved.Shot.dock.windows && !saved.Shot.dock.spaces"))
        pg.evaluate("""() => {
            const p=__panel;
            const group=p.movePanel('history',undefined,{x:40,y:70,width:600,height:500});
            p.movePanel('params',group);
            window.originalWindow = group.win;
        }""")
        save("__store__", "All")
        self.assertEqual(pg.evaluate("saved.All.dock.windows[0].ids"), ["history","params"])
        self.assertTrue(pg.evaluate("!!saved.All.dock.spaces.edit"))
        pg.evaluate("() => {delete __panel._dockSpaceMap().edit; __panel.setPanelDocked('browser',true)}")
        menu("__manage__")
        dialog.locator(".layout-row", has_text="Shot").get_by_text("Apply").click()
        self.assertTrue(pg.evaluate("""!__panel.isPanelDocked('browser') && !__panel._dockSpaceMap().edit &&
            __panel.panelWindows.get('history').win === originalWindow"""))
        pg.evaluate("() => {for(const id of ['history','params']) __panel.movePanel(id,null)}")
        self.assertEqual(pg.evaluate("__panel.windowLayout()"), [])
        menu("__manage__")
        dialog.locator("input").fill("All")
        dialog.get_by_text("Apply", exact=True).click()
        self.assertTrue(pg.evaluate("!!__panel._dockSpaceMap().edit"))
        self.assertEqual(pg.evaluate("__panel.windowLayout()[0].ids"), ["history","params"])
        self.assertTrue(pg.evaluate("""['x','y','width','height'].every(k =>
            saved.All.dock.windows[0][k] === __panel.windowLayout()[0][k])"""))
        menu("__manage__")
        dialog.locator(".layout-row", has_text="Shot").get_by_text("Rename").click()
        dialog.locator("input").fill("All")
        dialog.locator("button.primary").click()
        self.assertIn("taken",dialog.locator("[role=alert]").inner_text())
        dialog.locator("input").fill("Viewer A")
        dialog.locator("button.primary").click()
        dialog.locator(".layout-row", has_text="Viewer A").get_by_text("Delete").click()
        dialog.locator("button.danger").click()
        self.assertEqual(pg.evaluate("Object.keys(saved)"), ["All"])
        self.assertEqual(self.errors, [])

    def test_space_launchers_and_menus(self):
        pg = self.page()
        pg.evaluate("() => __send('a', 'agentY')")
        for button, kind in (("comfy", "viewer"), ("timeline", "edit"), ("farm", "farm")):
            for _ in range(2):
                count = pg.evaluate("() => __panel.tabOrder.length")
                pg.locator(".space-trigger:visible").click()
                pg.locator("#bar-group-" + button + ":visible").click()
                self.assertEqual(pg.evaluate("() => __panel.tabOrder.length"), count + 1)
                self.assertEqual(pg.evaluate("() => __panel._tabSpaceKind(__panel.activeTab)"), kind)
            expected = ["File", "Edit", "View", "Window", "Tools", "Help"]
            if kind == "farm":
                expected.remove("Edit")
            self.assertEqual(pg.locator(".space-menubar:visible [data-menu]").all_text_contents(), expected)
            for menu, label in (("file", "Open recent"), ("window", "History")):
                pg.locator(".space-" + menu + ":visible").click()
                item = pg.locator(".previz-menu-item:visible", has_text=label)
                self.assertTrue(item.count(), kind)
                if menu == "file":
                    self.assertTrue(pg.locator(".previz-menu-item:visible").first.inner_text().startswith("Open"), kind)
                if kind == "viewer" and menu == "file":
                    item.first.click()
                    pg.locator(".previz-submenu .previz-menu-item:visible").first.click(timeout=3000)
                    self.assertEqual(self.shown(pg)["item"], "D:/out/a.png")
                else:
                    pg.keyboard.press("Escape")
        self.assertEqual(self.errors, [])

    def test_each_space_tab_shows_its_icon_and_the_bar_the_same(self):
        pg = self.page()
        pg.evaluate("() => __send('a', 'agentY')")
        for kind in ("edit", "motion", "3d"):
            pg.evaluate(f"async () => {{ await window.__panel.spaceOpen('{kind}'); }}")
        # A Paint document needs the server's Paint routes, which the harness does not have: its tab is laid in by hand.
        pg.evaluate("""() => { const P = window.__panel; P.allTabs['paint:D:/out/pic.ora'] = [];
            P.tabLabels['paint:D:/out/pic.ora'] = '\\u{1F58C} pic.ora'; P.tabOrder.push('paint:D:/out/pic.ora'); P._rebuildTabBar(); }""")
        tabs = pg.evaluate("""() => [...window.__panel.container.querySelectorAll('.tab')].map((t) => ({
            space: t.dataset.space || '', icon: !!t.querySelector('.tab-icon svg'),
            label: t.querySelector('.tab-label').textContent }))""")
        spaces = {t["space"]: t for t in tabs if t["space"]}
        self.assertEqual(set(spaces), {"viewer", "edit", "paint", "motion", "3d"}, tabs)
        for t in spaces.values():
            self.assertTrue(t["icon"], t)
            self.assertFalse(t["label"][:1] in "\U0001F5BC\u2702\U0001F58C\U0001F3AC\U0001F9CA", t)
        self.assertEqual(spaces["viewer"]["label"], "Viewer")
        # The bar's group of a space wears the same picture as the space's tabs.
        same = pg.evaluate("""() => { const C = window.__panel.container;
            const tab = (k) => C.querySelector(`.tab[data-space="${k}"] .tab-icon svg`).innerHTML;
            const bar = (id) => C.querySelector('#bar-group-' + id + ' svg').innerHTML;
            return [tab('3d') === bar('3d'), !C.querySelector('#bar-group-motion'), tab('paint') === bar('paint'), tab('edit') === bar('timeline')]; }""")
        self.assertEqual(same, [True, True, True, True])
        self.assertEqual(self.errors, [])

    def test_a_space_button_is_underlined_only_while_a_tab_of_it_is_open(self):
        pg = self.page()
        marks = """() => { const C = window.__panel.container; const o = {};
            for (const id of ['3d', 'comp', 'paint', 'timeline']) {
                const b = C.querySelector('#bar-group-' + id);
                o[id] = b.classList.contains('has-tab') && getComputedStyle(b).boxShadow !== 'none'; }
            return o; }"""
        # Panels of every space up, but no tab of any space: no underline.
        pg.evaluate("() => { const P = window.__panel; P.isPanelDocked = () => true; P.barGroupsSync(); }")
        self.assertEqual(pg.evaluate(marks), {"3d": False, "comp": False, "paint": False, "timeline": False})
        pg.evaluate("async () => { await window.__panel.spaceOpen('3d'); }")
        pg.evaluate("async () => { await window.__panel.spaceOpen('edit'); }")
        pg.wait_for_timeout(200)
        self.assertEqual(pg.evaluate(marks), {"3d": True, "comp": False, "paint": False, "timeline": True})
        # Closing the 3D tab (not the one up) takes its underline away.
        pg.evaluate("() => window.__panel.closeTab('previz:new-1')")
        self.assertEqual(pg.evaluate(marks)["3d"], False)
        self.assertEqual(pg.evaluate(marks)["timeline"], True)
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
