"""The viewer's history and what the agent showed survive a reload and a ComfyUI restart, in a real browser.

An agent tab of before (named:agentY) comes back as groups of the one Viewer tab: its snapshots keep
their own group, and one that had none goes into a group named as the tab was.

The REAL viewer js against stubbed ComfyUI scripts (tests/harness/restore.html). The page starts the
way ComfyUI does: agentY's bridge is already there, so the viewer's agentY tag watch runs the moment
the panel is attached, while the viewer's own start still waits for its userdata reads.

Needs Playwright with an installed Edge or Chrome and node; skipped without them.
Run: python -m unittest tests.test_viewer_restore_browser
"""
import json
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
KEY = "imageViewer:state:v1:/restore.html"   # the state is kept per page path

AGENT = "named:agentY"
FRAMES = [{"filename": "shot_a.png", "subfolder": "", "type": "output", "path": "D:/out/agent/shot_a.png",
           "group": "Look dev", "label": "hero"}]
OLDER = [{"filename": "shot_0.png", "subfolder": "", "type": "output", "path": "D:/out/agent/shot_0.png",
          "label": "first"}]
VIEWER = "folder_history"
SAVED = {
    "version": 1,
    "allTabs": {AGENT: FRAMES},
    "history": {AGENT: [FRAMES, OLDER]},
    "tabViewState": {}, "tabLabels": {AGENT: "agentY"}, "tabColors": {},
    "historyTags": {}, "historyTagFilter": "",
    "tabOrder": [AGENT], "activeTab": AGENT,
    "savedAt": 1,
}

STATE = """() => {
  const P = window.__panel;
  let kept = null;
  try { kept = JSON.parse(localStorage.getItem('%s') || 'null'); } catch (_) {}
  return { tabs: Object.keys(P.allTabs), history: Object.fromEntries(Object.entries(P.history).map(([k, v]) => [k, v.length])),
           from: [...new Set((P.history.all || []).map((s) => s[0].fromTab))],
           groups: (P.history.all || []).map((s) => s[0].group || ''),
           label: P.tabLabels['%s'] || '', active: P.activeTab,
           tabButtons: P.shadowRoot.querySelectorAll('.tab').length,
           keptTabs: kept ? Object.keys(kept.allTabs || {}) : null,
           keptHistory: kept ? Object.values(kept.history || {}).reduce((n, v) => n + v.length, 0) : null };
}""" % (KEY, "folder_history")


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@unittest.skipIf(sync_playwright is None or shutil.which("node") is None, "needs playwright and node")
class ViewerRestoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = _free_port()
        env = dict(os.environ, PORT=str(cls.port))
        cls.server = subprocess.Popen(["node", os.path.join(ROOT, "tests", "harness", "server.mjs"), ROOT], env=env,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{cls.port}/restore.html", timeout=1).read()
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

    def open_viewer(self, pg, delay=600):
        pg.goto(f"http://127.0.0.1:{self.port}/restore.html?delay={delay}")
        pg.wait_for_function("window.__ready===true", timeout=20000)
        pg.wait_for_timeout(400)   # past the 150 ms of a queued save
        return pg.evaluate(STATE)

    def new_page(self):
        pg = self.browser.new_page(viewport={"width": 1400, "height": 900})   # a context of its own
        self.addCleanup(pg.close)
        self.errors = []
        pg.on("pageerror", lambda e: self.errors.append(str(e)))
        # The saved state, as the session before the restart left it (same origin, another page).
        pg.goto(f"http://127.0.0.1:{self.port}/seed")   # nothing there: a 404 page of the same origin
        pg.evaluate("([k, v]) => localStorage.setItem(k, v)", [KEY, json.dumps(SAVED)])
        return pg

    def assert_restored(self, st):
        self.assertEqual(st["tabs"], [VIEWER])
        # The per-tab history of before is the one history now, the agent's tab a group of the Viewer tab.
        self.assertEqual(st["history"], {"all": 2})
        self.assertEqual(st["from"], [VIEWER])
        self.assertEqual(st["groups"], ["Look dev", "agentY"])
        self.assertEqual(st["label"], "🖼 Viewer")
        self.assertEqual(st["active"], VIEWER)
        # Saved as it was (folded again on the next start) or already folded - never emptied.
        self.assertIn(st["keptTabs"], ([AGENT], [VIEWER]), "the saved state was overwritten")
        self.assertEqual(st["keptHistory"], 2)

    def test_a_sequence_is_saved_small_and_comes_back_whole(self):
        pg = self.new_page()
        self.open_viewer(pg)
        seq = [{"filename": f"frame_{1001 + f}.png", "subfolder": "agent/run_7", "type": "output",
                "path": f"D:/out/agent/run_7/frame_{1001 + f}.png", "group": "Look dev", "label": "turntable"}
               for f in range(81)]
        before = pg.evaluate("""(seq) => { const P = window.__panel;
          P.takeRenderInViewer(seq, { group: 'Look dev' });
          P.persistViewerState();
          const kept = JSON.parse(localStorage.getItem(P._getViewerStateStorageKey()));
          return { live: JSON.stringify(P.history.all[0]), keptFrames: kept.history.all[0].length,
                   keptFirst: kept.history.all[0][0].path, keptChars: JSON.stringify(kept.history.all[0]).length }; }""", seq)
        # Saved as one frame (the first, so an older viewer still shows something) and the differences.
        self.assertEqual(before["keptFrames"], 1)
        self.assertEqual(before["keptFirst"], seq[0]["path"])
        self.assertLess(before["keptChars"], len(before["live"]) / 3)
        pg.reload()
        pg.wait_for_function("window.__ready===true", timeout=20000)
        pg.wait_for_timeout(400)
        after = pg.evaluate("() => JSON.stringify(window.__panel.history.all[0])")
        self.assertEqual(json.loads(after), json.loads(before["live"]))
        self.assertEqual(len(json.loads(after)), 81)
        self.assertEqual(self.errors, [])

    def test_agent_tab_and_history_come_back_after_a_slow_start(self):
        pg = self.new_page()
        self.assert_restored(self.open_viewer(pg))
        self.assertEqual(self.errors, [])

    def test_a_restart_after_new_work_keeps_both(self):
        pg = self.new_page()
        self.assert_restored(self.open_viewer(pg))
        # new work from the agent lands in the Viewer tab, then ComfyUI restarts (the page loads again)
        pg.evaluate("""async () => { const P = window.__panel;
            const { app } = await import('/scripts/app.js');   // the stand-in's graph is empty
            app.graph.nodes = app.graph.nodes || []; app.graph.links = app.graph.links || {};
            const f = [{ filename: 'shot_b.png', subfolder: '', type: 'output', path: 'D:/out/agent/shot_b.png' }];
            P.updateData({ unique_id: '90', tab_name: 'agentY', tabs: { tab: f } }, null); P.persistViewerState(); }""")
        st = self.open_viewer(pg, delay=900)
        self.assertEqual(st["tabs"], [VIEWER])
        self.assertEqual(st["groups"][0], "agentY")
        self.assertEqual(st["history"], {"all": 3})
        self.assertEqual(st["keptHistory"], 3)

    def test_a_fast_start_restores_too(self):
        pg = self.new_page()
        self.assert_restored(self.open_viewer(pg, delay=0))


    def test_media_tabs_of_before_become_the_one_viewer_tab(self):
        pg = self.browser.new_page(viewport={"width": 1400, "height": 900})
        self.addCleanup(pg.close)
        self.errors = []
        pg.on("pageerror", lambda e: self.errors.append(str(e)))
        pic = lambda n: [{"filename": f"{n}.png", "subfolder": "", "type": "input", "path": f"D:/in/{n}.png"}]
        saved = {
            "version": 1,
            "allTabs": {"loader_7": pic("l2"), AGENT: FRAMES, "folder_1730000000000_1": pic("f1")},
            "history": {"all": [[{**pic("l2")[0], "fromTab": "loader_7"}], [{**FRAMES[0], "fromTab": AGENT}],
                                [{**pic("f1")[0], "fromTab": "folder_1730000000000_1"}], [{**pic("l1")[0], "fromTab": "loader_7"}]]},
            "tabViewState": {}, "tabLabels": {"loader_7": "l2", AGENT: "agentY", "folder_1730000000000_1": "f1"}, "tabColors": {},
            "historyTags": {}, "historyTagFilter": "",
            "tabOrder": ["loader_7", AGENT, "folder_1730000000000_1"], "activeTab": "folder_1730000000000_1", "savedAt": 1,
        }
        pg.goto(f"http://127.0.0.1:{self.port}/seed")
        pg.evaluate("([k, v]) => localStorage.setItem(k, v)", [KEY, json.dumps(saved)])
        self.open_viewer(pg, delay=0)
        st = pg.evaluate("""() => { const P = window.__panel;
          return { order: P.tabOrder, active: P.activeTab, label: P.tabLabels.folder_history,
                   shown: P.allTabs.folder_history[0].filename, from: P.history.all.map((s) => s[0].fromTab) }; }""")
        self.assertEqual(st["order"], ["folder_history"], "one Viewer tab, in the first one's place")
        self.assertEqual((st["active"], st["label"], st["shown"]), ("folder_history", "🖼 Viewer", "f1.png"),
                         "it shows what the tab that was up showed")
        self.assertEqual(st["from"], ["folder_history"] * 4)
        self.assertEqual(self.errors, [])


    # ── The copy in ComfyUI's user folder (GET / POST /imageviewer/viewer_state, imageViewer_stateFile.js) ──

    FILE_API = """window.__fetchApi = (path, opts) => fetch('/__state' + (path.includes('viewer_state') ? '' : '/other'), opts);"""

    def file_page(self, file_state):
        """A page whose ComfyUI answers the state route from `self.file` (None = no file yet, 204)."""
        self.file = None if file_state is None else json.dumps(file_state)
        self.posts = 0
        pg = self.browser.new_page(viewport={"width": 1400, "height": 900})
        self.addCleanup(pg.close)
        self.errors = []
        pg.on("pageerror", lambda e: self.errors.append(str(e)))

        def handle(route):
            req = route.request
            if req.url.endswith("/__state/other"):
                return route.fulfill(status=404, body="{}")
            if req.method == "POST":
                self.file = req.post_data
                self.posts += 1
                return route.fulfill(status=200, content_type="application/json", body='{"ok": true}')
            if self.file is None:
                return route.fulfill(status=204, body="")
            return route.fulfill(status=200, content_type="application/json", body=self.file)
        pg.route("**/__state**", handle)
        pg.add_init_script(self.FILE_API)
        return pg

    def test_a_new_origin_gets_the_history_from_the_user_folder(self):
        # A launcher started ComfyUI on another port: this origin's browser storage is empty.
        pg = self.file_page(SAVED)
        self.assert_restored_from_file(self.open_viewer(pg))
        self.assertEqual(self.errors, [])

    def assert_restored_from_file(self, st):
        self.assertEqual(st["tabs"], [VIEWER])
        self.assertEqual(st["history"], {"all": 2})
        self.assertEqual(st["groups"], ["Look dev", "agentY"])

    def test_the_browser_copy_is_moved_into_the_file_and_kept_up_to_date(self):
        pg = self.file_page(None)
        pg.goto(f"http://127.0.0.1:{self.port}/seed")
        pg.evaluate("([k, v]) => localStorage.setItem(k, v)", [KEY, json.dumps(SAVED)])
        self.assert_restored(self.open_viewer(pg))
        pg.wait_for_timeout(1500)    # the file is written at most once a second
        self.assertIsNotNone(self.file, "the browser's copy was not written into the user folder")
        kept = json.loads(self.file)
        self.assertEqual(len(kept["history"]["all"]), 2)
        # New work reaches the file too, debounced: a burst of saves is one write.
        before = self.posts
        pg.evaluate("""() => { const P = window.__panel; P.historyGroupOrder = ['agentY', 'Look dev'];
                               for (let i = 0; i < 5; i++) P.persistViewerState(); }""")
        pg.wait_for_timeout(1500)
        self.assertEqual(self.posts, before + 1)
        self.assertEqual(json.loads(self.file)["historyGroupOrder"], ["agentY", "Look dev"])
        # ...and a start on yet another origin (storage cleared) brings it back.
        pg.evaluate("() => localStorage.clear()")
        st = self.open_viewer(pg)
        self.assertEqual(st["history"], {"all": 2})
        self.assertEqual(pg.evaluate("() => window.__panel.historyGroupOrder"), ["agentY", "Look dev"])
        self.assertEqual(self.errors, [])

    def test_the_newer_copy_wins(self):
        newer = dict(SAVED, savedAt=10, historyGroupOrder=["agentY", "Look dev"])
        pg = self.file_page(dict(SAVED, savedAt=20, historyGroupOrder=["Look dev", "agentY"]))
        pg.goto(f"http://127.0.0.1:{self.port}/seed")
        pg.evaluate("([k, v]) => localStorage.setItem(k, v)", [KEY, json.dumps(newer)])
        self.open_viewer(pg)
        self.assertEqual(pg.evaluate("() => window.__panel._restoredFrom"), "file")
        self.assertEqual(pg.evaluate("() => window.__panel.historyGroupOrder"), ["Look dev", "agentY"])

    def test_a_file_that_could_not_be_read_is_never_overwritten(self):
        pg = self.file_page(SAVED)
        pg.unroute("**/__state**")
        pg.route("**/__state**", lambda route: route.fulfill(status=500, body="{}")
                 if route.request.method == "GET" else (setattr(self, "posts", self.posts + 1), route.fulfill(status=200, body="{}"))[1])
        self.open_viewer(pg)
        pg.evaluate("() => window.__panel.persistViewerState()")
        pg.wait_for_timeout(1500)
        self.assertEqual(self.posts, 0)

    # ── Per context: an AYON / agentY context node in the workflow (imageViewer_stateContext.js) ──

    CTX_API = """window.__fetchApi = (path, opts) => {
        const q = path.indexOf('?') >= 0 ? path.slice(path.indexOf('?')) : '';
        return fetch(path.includes('viewer_state') ? '/__state' + q : '/__state/other', opts);
    };"""

    def test_desktop_startup_follows_late_workflow_and_user_folder(self):
        pg = self.new_page()
        pg.add_init_script("""window.spacesDesktopHost = true;
            window.__fetchApi = async (path,opts) => {
                if (!path.includes('viewer_state')) return {ok:false,status:404};
                const headers = {'X-Spaces-Profile':'new-user'};
                if (!path.includes('?context=')) return new Response(null,{status:204,headers});
                return new Response(JSON.stringify({context:{key:'agenty:seq|shot'},savedAt:1,
                    history:{all:[]},historyTagFilter:'shot-state'}),{headers});
            };""")
        pg.goto(f"http://127.0.0.1:{self.port}/restore.html?delay=200")
        pg.wait_for_function("!!window.__panel")
        pg.evaluate("""async () => {
            const {app} = await import('/scripts/app.js');
            app.graph.extra = {imageViewerContext:{sequence:'seq',shot:'shot'}};
            window.__ext.afterConfigureGraph();
        }""")
        pg.wait_for_function("__panel._viewerStateRestored === true")
        self.assertEqual(pg.evaluate("__panel._stateContext?.key"),"agenty:seq|shot")
        self.assertEqual(pg.evaluate("__panel._restoredFrom"),"file")
        self.assertIn("new-user", pg.evaluate("__panel._getViewerStateStorageKey()"))
        pg.evaluate("""async () => {
            const {app} = await import('/scripts/app.js');
            app.graph.extra = {};
            await __panel._stateContextSwitch(null);
        }""")
        self.assertIsNone(pg.evaluate("__panel._restoredFrom"))
        self.assertEqual(pg.evaluate("Object.keys(__panel.allTabs)"),[])
        self.assertEqual(self.errors, [])

    def test_desktop_ayon_workflow_round_trip(self):
        pg = self.new_page()
        pg.add_init_script("""window.spacesDesktopHost = true;
            window.reads = [];
            window.__fetchApi = async (path,opts) => {
                if (!path.includes('viewer_state')) return {ok:false,status:404};
                if (opts?.method === 'POST') return new Response('{}');
                const key = new URL(path,location.href).searchParams.get('context');
                reads.push(key);
                const shot = key?.split('|')[1].split('/').pop() || 'shared';
                const headers = {'X-Spaces-Profile':'profile', 'X-Spaces-State-File':shot+'.json'};
                return new Response(JSON.stringify({version:1,context:key ? {key} : null,
                    history:{all:[[{filename:shot+'.png',type:'output'}]]}}),{headers});
            };""")
        pg.goto(f"http://127.0.0.1:{self.port}/restore.html?delay=200")
        pg.wait_for_function("!!window.__panel")
        pg.evaluate("window.__ext.afterConfigureGraph()")
        pg.wait_for_timeout(400)
        for shot in ("rel_0050", "rel_0060", "rel_0050"):
            pg.evaluate("""async shot => {
                const {app} = await import('/scripts/app.js');
                app.graph._nodes = [{type:'AYON Context', widgets_values:[JSON.stringify({
                    instances:[{projectName:'Reel',folderPath:'/03_sequences/rel/'+shot,task:'ai',active:true}]
                })]}];
                window.__ext.afterConfigureGraph();
            }""", shot)
            pg.wait_for_function("""shot => __panel._viewerStateRestored && !__panel._stateCtxBusy &&
                __panel.history.all?.[0]?.[0]?.filename === shot+'.png'""", arg=shot, timeout=6000)
            self.assertIn(shot + ".json", pg.locator("#context-button").get_attribute("title"))
            pg.evaluate("document.body.appendChild(__panel); void 0")
            self.assertTrue(pg.evaluate("!!__panel._stateCtxTimer"))
        pg.evaluate("""async () => {
            const {app} = await import('/scripts/app.js');
            __panel._stateContextDirtyTabs = () => ['Unfinished edit'];
            app.graph._nodes = [];
            await __panel._stateContextSwitch(null);
        }""")
        title = pg.locator("#context-button").get_attribute("title")
        self.assertIn("Save or close unsaved tabs", title)
        self.assertIn("rel_0050.json", title)
        self.assertEqual(pg.evaluate("reads"), ["ayon:Reel|/03_sequences/rel/" + shot + "|ai"
                                               for shot in ("rel_0050", "rel_0060", "rel_0050")])
        self.assertEqual(self.errors, [])

    def test_desktop_resolves_manual_shot_before_read_and_write(self):
        pg = self.new_page()
        pg.add_init_script("""window.spacesDesktopHost = true;
            window.reads = []; window.writes = [];
            window.ayonKey = "ayon:Reel|/rel/rel_0050|ai";
            localStorage.setItem("imageViewer:state:v1:/restore.html:ctx:" + ayonKey,
                JSON.stringify({version:1,context:{key:ayonKey},savedAt:Date.now(),history:{all:[]}}));
            window.__fetchApi = async (path,opts) => {
                if (path.endsWith('/ayon_contexts')) return new Response(JSON.stringify([ayonKey]));
                if (!path.includes('viewer_state')) return {ok:false,status:404};
                const key = new URL(path,location.href).searchParams.get('context');
                if (opts?.method === 'POST') {
                    writes.push([key, JSON.parse(opts.body).context.key]);
                    return new Response('{}');
                }
                reads.push(key);
                const ayon = key === ayonKey;
                const file = ayon ? "viewer_state.ayon_Reel_rel_rel_0050_ai-ea37355322.json"
                                  : "viewer_state.agenty_rel_rel_0050-a5934f0d8b.json";
                return new Response(JSON.stringify({version:1,context:{key},
                    history:{all:[[{filename:ayon?'A.png':'B.png',type:'output'}]]}}),
                    {headers:{"X-Spaces-State-File":file}});
            };""")
        pg.goto(f"http://127.0.0.1:{self.port}/restore.html?delay=200")
        pg.wait_for_function("!!window.__panel")
        pg.evaluate("""async () => {
            const {app} = await import('/scripts/app.js');
            app.graph.extra = {imageViewerContext:{sequence:'rel',shot:'rel_0050'}};
            window.__ext.afterConfigureGraph();
        }""")
        pg.wait_for_function("__panel._viewerStateRestored")
        key = "ayon:Reel|/rel/rel_0050|ai"
        self.assertEqual(pg.evaluate("reads"), [key])
        self.assertEqual(pg.evaluate("__panel.history.all[0][0].filename"), "A.png")
        self.assertTrue(pg.evaluate("__panel._getViewerStateStorageKey().endsWith(ayonKey)"))
        self.assertIn("ea37355322.json", pg.locator("#context-button").get_attribute("title"))
        self.assertEqual(pg.evaluate("__panel._restoredFrom"), "file")
        self.assertEqual(pg.evaluate("JSON.parse(localStorage.getItem(__panel._recoveryKey)).history.all"), [])
        self.assertIn("ComfyUI file", pg.locator("#history-source").text_content())
        pg.locator("#context-button").click()
        with pg.expect_download(timeout=5000) as download:
            pg.locator("#history-recovery").click()
        with open(download.value.path()) as fh:
            self.assertEqual(json.load(fh)["context"]["key"], key)
        pg.locator("#context-button").click()
        pg.evaluate("async () => { __panel.persistViewerState(); await __panel._stateFileDrain() }")
        self.assertEqual(pg.evaluate("writes.at(-1)"), [key,key])
        for option, name in (("manual", "B.png"), ("", "A.png")):
            pg.locator("#context-button").click()
            pg.locator("#context-editor select").select_option(option)
            pg.locator("#context-editor button[type=submit]").click()
            pg.wait_for_function("name => __panel.history.all?.[0]?.[0]?.filename === name", arg=name, timeout=6000)
        self.assertEqual(self.errors, [])

    def test_saved_ayon_task_picker(self):
        pg = self.new_page()
        pg.add_init_script("""window.spacesDesktopHost = true;
            window.__fetchApi = async (path,opts) => {
                const keys = ['ai','comp'].map(task=>'ayon:Reel|/03_sequences/rel/rel_0050|'+task);
                if (path.endsWith('/ayon_contexts')) return new Response(JSON.stringify(keys));
                if (!path.includes('viewer_state')) return {ok:false,status:404};
                if (opts?.method === 'POST') return new Response('{}');
                const key = new URL(path,location.href).searchParams.get('context');
                if (!keys.includes(key)) return new Response(null,{status:204});
                return new Response(JSON.stringify({version:1,context:{key},
                    history:{all:[[{filename:key.split('|').pop()+'.png',type:'output'}]]}}));
            };""")
        pg.goto(f"http://127.0.0.1:{self.port}/restore.html")
        pg.wait_for_function("!!window.__panel && __panel._viewerStateRestored")
        key = "ayon:Reel|/03_sequences/rel/rel_0050|ai"
        button = pg.locator("#context-button")
        form = pg.locator("#context-editor")
        button.click()
        form.locator("select").select_option(key)
        self.assertEqual(form.locator("[name=task]").input_value(), "ai")
        form.locator("button[type=submit]").click()
        pg.wait_for_function("__panel.history.all?.[0]?.[0]?.filename === 'ai.png'", timeout=6000)
        self.assertEqual(pg.evaluate("__panel._stateContext.key"), key)
        pg.evaluate("""async () => {
            const {app} = await import('/scripts/app.js');
            app.graph._nodes = [{type:'AYON Context', widgets_values:[{context:{
                projectName:'Reel', folderPath:'/03_sequences/rel/rel_0050',task:'ai'}}]}];
        }""")
        button.click()
        form.locator("[name=task]").fill("comp")
        form.locator("button[type=submit]").click()
        pg.wait_for_function("__panel.history.all?.[0]?.[0]?.filename === 'comp.png'", timeout=6000)
        button.click()
        form.locator("select").select_option("")
        form.locator("button[type=submit]").click()
        pg.wait_for_function("__panel.history.all?.[0]?.[0]?.filename === 'ai.png'", timeout=6000)
        self.assertEqual(self.errors, [])

    def test_pin_while_next_history_is_loading(self):
        pg = self.new_page()
        self.open_viewer(pg)
        pg.evaluate("""async () => {
            const {app} = await import('/scripts/app.js');
            const p = __panel;
            p._stateContextWatchStop();
            window.oldHistory = p.history;
            p._stateFileRead = () => new Promise(resolve => { window.finishRead = resolve; });
            app.graph.extra = {imageViewerContext:{shot:'other'}};
            p._stateContextTick(true);
        }""")
        pg.wait_for_function("!!window.finishRead")
        pin = pg.locator("#context-pin")
        pin.click()
        pg.evaluate("finishRead({ok:true,state:null})")
        pg.wait_for_function("!__panel._stateCtxBusy")
        self.assertTrue(pg.evaluate("__panel.history===oldHistory && __panel.history.all.length===2"))
        self.assertIsNone(pg.evaluate("__panel._stateContextNow()"))
        pin.click()
        self.assertEqual(pg.evaluate("__panel._stateContextNow().parts.shot"), "other")
        self.assertEqual(self.errors, [])

    def test_context_prefix_preview_and_workflow_opt_out(self):
        pg = self.new_page()
        self.open_viewer(pg)
        button = pg.locator("#context-button")
        button.click()
        form = pg.locator("#context-editor")
        toggle = form.locator("input[name=routeOutputs]")
        self.assertTrue(toggle.is_checked())
        for field, value in [("base", "show"), ("sequence", "sq"), ("shot", "SH010")]:
            form.locator(f"input[name={field}]").fill(value)
        self.assertIn("output/show/sq/SH010/images/v001/sh010_v001",
                      form.locator("#context-destination").inner_text())
        toggle.uncheck()
        form.locator("button[type=submit]").click()
        settings = "async () => (await import('/scripts/app.js')).app.graph.extra.imageViewerContext"
        self.assertIs(pg.evaluate(settings)["routeOutputs"], False)
        button.click()
        self.assertFalse(toggle.is_checked())
        toggle.check()
        form.locator("button[type=submit]").click()
        self.assertNotIn("routeOutputs", pg.evaluate(settings))
        self.assertFalse(self.errors)

    def test_launcher_menu_and_context(self):
        pg = self.new_page()
        pg.add_init_script("""window.spacesDesktopHost = true;
            window.spacesAyon = {context: {project:'Reel', folder:'/shots/rel/rel_0050', task:'ai'},
                menu: () => { window.menuOpened = true; }};""")
        self.open_viewer(pg)
        pg.locator("#ayon-menu").click()
        self.assertTrue(pg.evaluate("window.menuOpened"))
        pg.locator("#context-button").click()
        for field, value in [("sequence", "rel"), ("shot", "rel_0050"), ("task", "ai")]:
            control = pg.locator(f"#context-editor input[name={field}]")
            self.assertEqual(control.input_value(), value)
            self.assertFalse(control.is_editable())
        pg.locator("#context-editor input[name=base]").fill("renders")
        pg.locator("#context-editor button[type=submit]").click()
        self.assertEqual(pg.evaluate("__panel._stateContextNow().key"), "ayon:Reel|/shots/rel/rel_0050|ai")

    def test_ayon_editor_keeps_manual_settings(self):
        pg = self.new_page()
        self.open_viewer(pg)
        pg.evaluate("""async () => {
            const { app } = await import('/scripts/app.js');
            app.graph.extra = {imageViewerContext: {sequence:'manual', shot:'old'}};
            app.graph._nodes = [{type:'AYON Context', widgets:[{name:'ayon_context_info',
                value: JSON.stringify({context:{folder_path:'/show/sq/sh010'}})}]}];
            window.__panel.refreshContext();
        }""")
        pg.locator("#context-button").click()
        self.assertEqual(pg.locator("#context-editor input[name=shot]").input_value(), "sh010")
        self.assertFalse(pg.locator("#context-editor input[name=sequence]").is_editable())
        pg.locator("#context-editor input[name=base]").fill("show/render")
        pg.locator("#context-editor button[type=submit]").click()
        self.assertIn("show/render / sq / sh010", pg.locator("#context-button").inner_text())
        pg.evaluate("""async () => {
            const { app } = await import('/scripts/app.js');
            app.graph._nodes[0].mode = 4;
            window.__panel.refreshContext();
        }""")
        self.assertIn("show/render / manual / old", pg.locator("#context-button").inner_text())

    def test_editor_switches_viewer_history(self):
        from urllib.parse import parse_qs, urlparse
        files = {"": json.dumps(SAVED)}
        pg = self.browser.new_page(viewport={"width": 1400, "height": 900})
        self.addCleanup(pg.close)
        self.errors = []
        pg.on("pageerror", lambda e: self.errors.append(str(e)))

        def handle(route):
            req = route.request
            if req.url.endswith("/__state/other"):
                return route.fulfill(status=404, body="{}")
            key = (parse_qs(urlparse(req.url).query).get("context") or [""])[0]
            if req.method == "POST":
                files[key] = req.post_data
                return route.fulfill(status=200, content_type="application/json", body='{"ok": true}')
            if key not in files:
                return route.fulfill(status=204, body="")
            return route.fulfill(status=200, content_type="application/json", body=files[key])
        pg.route("**/__state**", handle)
        pg.add_init_script(self.CTX_API)
        self.assertEqual(self.open_viewer(pg)["history"], {"all": 2}, "no context node: the shared state")

        count = "() => (window.__panel.history.all || []).length"
        offer = "() => !!window.__panel.shadowRoot.querySelector('.iv-ctx-offer')"
        node = """async (on) => { const { app } = await import('/scripts/app.js');
            app.extensionManager.workflow = {activeWorkflow:{changeTracker:{
                captureCanvasState: () => { window.capturedShot = app.graph.extra.imageViewerContext.shot; }
            }}};
            const root = window.__panel.shadowRoot;
            root.querySelector('#context-button').click();
            const form = root.querySelector('#context-editor');
            form.elements.sequence.value = on ? 'spec' : '';
            form.elements.shot.value = on ? 'spec_0210' : '';
            form.requestSubmit(); }"""
        key = "agenty:spec|spec_0210"
        pg.evaluate(node, True)
        self.assertEqual(pg.evaluate("window.capturedShot"),"spec_0210")
        pg.wait_for_function("() => window.__panel._stateContext && !window.__panel._stateCtxBusy", timeout=8000)
        pg.wait_for_timeout(300)
        self.assertEqual(pg.evaluate(count), 0, "a new context starts empty")
        self.assertTrue(pg.evaluate(offer), "and offers the History of the one before")
        self.assertEqual(len(json.loads(files[""])["history"]["all"]), 2, "the shared state was kept")
        self.assertNotIn(key, files)

        pg.evaluate("() => [...window.__panel.shadowRoot.querySelectorAll('.iv-ctx-offer button')][0].click()")
        pg.wait_for_timeout(1500)
        self.assertEqual(pg.evaluate(count), 2)
        self.assertEqual(len(json.loads(files[key])["history"]["all"]), 2)
        self.assertEqual(json.loads(files[key])["context"]["key"], key)
        pg.evaluate("() => { window.__panel.history.all.shift(); window.__panel.persistViewerState(); }")
        pg.wait_for_timeout(1500)
        self.assertEqual(len(json.loads(files[key])["history"]["all"]), 1)

        # The node gone: back to the shared state, which kept its two; the node back: the context's one.
        pg.evaluate(node, False)
        pg.wait_for_function("() => !window.__panel._stateContext && !window.__panel._stateCtxBusy", timeout=8000)
        self.assertEqual(pg.evaluate(count), 2)
        pg.evaluate(node, True)
        pg.wait_for_function("() => window.__panel._stateContext && !window.__panel._stateCtxBusy", timeout=8000)
        pg.wait_for_timeout(300)
        self.assertEqual(pg.evaluate(count), 1)
        self.assertFalse(pg.evaluate(offer), "a context seen before offers nothing")
        self.assertEqual(self.errors, [])


    def test_export_viewer_state_writes_what_is_on_screen(self):
        posted = []
        pg = self.browser.new_page(viewport={"width": 1400, "height": 900})
        self.addCleanup(pg.close)
        self.errors = []
        pg.on("pageerror", lambda e: self.errors.append(str(e)))

        def handle(route):
            req = route.request
            if req.url.endswith("/__export"):
                posted.append(json.loads(req.post_data))
                return route.fulfill(status=200, content_type="application/json",
                                     body=json.dumps({"ok": True, "path": "/out/imageviewer/viewer_states/s_v001.json",
                                                      "relative": "imageviewer/viewer_states/s_v001.json"}))
            if req.url.endswith("/__state/other"):
                return route.fulfill(status=404, body="{}")
            if req.method == "POST":
                return route.fulfill(status=200, content_type="application/json", body='{"ok": true}')
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(SAVED))
        pg.route("**/__state**", handle)
        pg.route("**/__export", handle)
        pg.add_init_script("""window.__fetchApi = (path, opts) => {
            if (path.includes('viewer_state_export')) return fetch('/__export', opts);
            return fetch(path.includes('viewer_state') ? '/__state' : '/__state/other', opts);
        };""")
        self.open_viewer(pg)
        has = pg.evaluate("() => [...window.__panel.layoutSel.options].some((o) => o.value === '__state_export__')")
        self.assertTrue(has, "the layout menu offers the export")
        pg.evaluate("() => window.__panel.applyLayout('__state_export__')")
        pg.wait_for_function("() => !!window.__panel.shadowRoot.querySelector('.export-dlg .rd-go')", timeout=8000)
        pg.evaluate("() => window.__panel.shadowRoot.querySelector('.export-dlg .rd-go').click()")
        pg.wait_for_function("() => !!window.__panel._stateExported", timeout=8000)
        self.assertEqual(len(posted), 1)
        state = json.loads(posted[0]["state"])
        self.assertEqual(len(state["history"]["all"]), 2)
        self.assertEqual(posted[0]["name"], "viewer_state")
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
