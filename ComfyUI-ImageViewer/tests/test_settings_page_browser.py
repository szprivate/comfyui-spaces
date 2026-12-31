"""Engine settings with live Workspace and Agent pages (js/imageViewer_settingsPage.js).

Run: python -m unittest tests.test_settings_page_browser   (Playwright with Edge or Chrome and node; skipped without)
"""
import os
from pathlib import Path
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_edit_timeline_browser as base  # noqa: E402

# ComfyUI's settings store, stubbed; the page drawn into the document as the dialog would.
OPEN = """async (adv) => {
    const { app } = await import('/scripts/app.js');
    const vals = {};
    window.__vals = vals;
    app.extensionManager.setting = { get: (id) => vals[id], set: async (id, v) => { vals[id] = v; } };
    localStorage.setItem('imageviewer.settings.advanced', JSON.stringify(!!adv));
    localStorage.removeItem('imageviewer.settings.open');
    const S = await import('/extensions/viewer/imageViewer_settings.js');
    const list = S.viewerSettings();
    const {mountPreferences} = await import('/extensions/viewer/spacesSettings.js');
    const show = mountPreferences(document, true);
    show('workspace');
    document.querySelector('main').className = '__ivs';
    window.__openAgent = () => show('agent');
    window.__show = show;
    return { shown: list.filter((d) => d.type !== 'hidden').map((d) => d.id),
             hidden: list.filter((d) => d.type === 'hidden').map((d) => d.id) };
}"""
ROWS = "() => [...document.querySelectorAll('.__ivs .ivs-field')].filter((e) => e.offsetParent).map((e) => e.dataset.id)"


class _Base(base.EditTimelineBrowserTests):
    pass


for _name in [n for n in dir(base.EditTimelineBrowserTests) if n.startswith("test")]:
    setattr(_Base, _name, None)


class SettingsPageBrowserTests(_Base):
    def test_spaces_agent_offline_retry_and_canvas(self):
        pg = self.page()
        pg.set_default_timeout(6000)
        web = Path(__file__).resolve().parents[2] / "agentY-comfyuiConnect" / "web"
        def scripts(route):
            name = route.request.url.split("/")[-1]
            route.fulfill(path=web / name)
        pg.route("**/extensions/agentY-comfyuiConnect/*", scripts)
        pg.route("**/agentY/settings", lambda route: route.abort())
        reads = []
        writes = []
        def offline(route):
            reads.append(route.request.method)
            if route.request.method == "POST":
                writes.append(route.request.post_data_json)
            if len(reads) == 1:
                return route.fulfill(json={"ok": False, "error": "No host"})
            route.fulfill(json={"ok": True, "root": "/test", "settings": {
                "settings": {"auto_update": True}}})
        pg.route("**/agent/offline_settings", offline)
        pg.evaluate(OPEN, False)
        self.assertEqual(reads, [])
        pg.fill(".__ivs .ivs-find", "cut-links")
        pg.click("[data-id='sztoolset.CanvasTools.cut'] input")
        self.assertIs(pg.evaluate("() => __vals['sztoolset.CanvasTools.cut']"), False)
        pg.evaluate("window.__openAgent()")
        pg.get_by_role("button", name="Retry", exact=True).click()
        pg.wait_for_selector(".ays-offline")
        self.assertTrue(pg.locator(".ays-card > .sp-search:first-child").is_visible())
        self.assertEqual(pg.locator('.ays-grouphead[aria-expanded=true]').count(), 0)
        pg.fill(".sp-search", "Updates")
        pg.locator(".ays-group").filter(has_text="auto_update").last.locator("input[type=checkbox]").first.uncheck()
        pg.fill(".sp-search", "absentkeyword")
        pg.get_by_text("No matching settings.", exact=True).wait_for()
        pg.fill(".sp-search", "API keys")
        pg.get_by_text("Authentication (.env)", exact=False).first.wait_for()
        pg.fill(".sp-search", "")
        self.assertEqual(pg.locator('.ays-grouphead[aria-expanded=true]').count(), 0)
        self.assertEqual(reads, ["GET", "GET"])
        pg.click(".ays-foot button.primary")
        pg.wait_for_function("() => !document.querySelector('.ays-foot button.primary').disabled")
        self.assertEqual(reads[-1], "POST")
        self.assertIs(writes[-1]["settings"]["auto_update"], False)
        self.assertEqual(self.errors, [])

    def test_one_page_holds_every_setting_and_writes_the_store(self):
        pg = self.page()
        self.assertEqual(pg.evaluate("window.__ext.actionBarButtons[0].label"), "Spaces")
        reg = pg.evaluate(OPEN, True)
        self.assertEqual(pg.locator(".host-label").count(), 0)
        self.assertTrue(pg.locator(".__ivs .spaces-settings").evaluate("el => el.scrollWidth <= el.clientWidth"))
        pg.get_by_role("button", name="Canvas tools", exact=True).first.click()
        self.assertTrue(pg.locator("[data-id='sztoolset.CanvasTools.cut']").is_visible())
        self.assertFalse(pg.locator("[data-section=view]").is_visible())
        pg.get_by_role("button", name="All settings").click()
        pg.locator("[data-section=gestures] .ivs-head").click()
        self.assertEqual(pg.evaluate(ROWS), [])
        self.assertEqual(reg["shown"], [])
        self.assertIn("ImageViewer.Playback.FPS", reg["hidden"])
        # With advanced on and every section open, every setting that was shown before is on the page.
        pg.evaluate("() => document.querySelectorAll('.__ivs .ivs-group.ivs-closed > .ivs-head').forEach((h) => h.click())")
        rows = pg.evaluate(ROWS)
        state = {"ImageViewer.View.HiddenOverlays", "ImageViewer.Dock.LastSide", "ImageViewer.Colours.FollowSet"}
        missing = [i for i in reg["hidden"] if i not in rows and i not in state]
        self.assertEqual(missing, [])
        # A change is written through ComfyUI's store, and its reset puts the default back.
        pg.fill(".__ivs [data-id='ImageViewer.Playback.FPS'] input", "30")
        pg.dispatch_event(".__ivs [data-id='ImageViewer.Playback.FPS'] input", "change")
        self.assertEqual(pg.evaluate("() => __vals['ImageViewer.Playback.FPS']"), 30)
        pg.click(".__ivs [data-id='ImageViewer.Playback.FPS'] .ivs-reset")
        self.assertEqual(pg.evaluate("() => __vals['ImageViewer.Playback.FPS']"), 25)
        pg.select_option(".__ivs [data-id='ImageViewer.Playback.Loop'] select", "once")
        self.assertEqual(pg.evaluate("() => __vals['ImageViewer.Playback.Loop']"), "once")
        pg.click(".__ivs [data-id='ImageViewer.Browser.FoldSequences'] input")
        self.assertIs(pg.evaluate("() => __vals['ImageViewer.Browser.FoldSequences']"), True)
        self.assertEqual(self.errors, [])

    def test_advanced_rows_hide_and_the_find_field_narrows_the_page(self):
        pg = self.page()
        pg.evaluate(OPEN, False)
        pg.get_by_role("button", name="All settings").click()
        pg.evaluate("() => document.querySelectorAll('.__ivs .ivs-group.ivs-closed > .ivs-head').forEach((h) => h.click())")
        rows = pg.evaluate(ROWS)
        self.assertNotIn("ImageViewer.Dock.Width", rows)
        self.assertNotIn("ImageViewer.Experimental.AtlasCameraMove", rows)
        self.assertFalse([r for r in rows if r.startswith("ImageViewer.Colours.") and r not in (
            "ImageViewer.Colours.Preset", "ImageViewer.Colours.Scope", "ImageViewer.Colours.Reset")])
        self.assertIn("ImageViewer.Dock.Side", rows)
        pg.click(".__ivs .ivs-top input[type=checkbox]")
        self.assertIn("ImageViewer.Dock.Width", pg.evaluate(ROWS))
        # Finding: only what matches, its sections opened.
        pg.fill(".__ivs .ivs-find", "frame rate")
        found = pg.evaluate(ROWS)
        self.assertIn("ImageViewer.Playback.FPS", found)
        self.assertIn("ImageViewer.Previz.FPS", found)
        self.assertNotIn("ImageViewer.Playback.Loop", found)
        pg.fill(".__ivs .ivs-find", "nothing like this at all")
        self.assertEqual(pg.evaluate(ROWS), [])
        self.assertTrue(pg.is_visible(".__ivs .ivs-empty"))
        self.assertEqual(self.errors, [])


    def test_hotkeys_shared_defaults_record_conflict_reset_and_rollback(self):
        pg = self.page()
        pg.set_default_timeout(5000)
        pg.evaluate(OPEN, False)
        pg.evaluate("""async () => {
            const {app} = await import('/scripts/app.js');
            const keys = await import('/extensions/viewer/imageViewer_keymap.js');
            window.resolve = key => keys.resolveViewerAction({key}, {})?.id;
            class Binding {
                constructor(data) {Object.assign(this, data)}
                equals(b) {return this.commandId === b.commandId && keys.comboKey(this.combo) === keys.comboKey(b.combo)}
            }
            const defaults = [
                new Binding({commandId:'Comfy.QueuePrompt',combo:{key:'Enter',ctrl:true}}),
                new Binding({commandId:'ImageViewer.FitView',combo:{key:'f'},targetElementId:keys.VIEWER_TARGET_ID})
            ];
            app.extensionManager.command = {commands:[{id:'Comfy.QueuePrompt',label:'Queue prompt'}]};
            app.extensionManager.keybinding = window.bindings = {
                getKeybinding(){},keybindings:defaults,
                applySavedChoices({newBindings,unsetBindings}) {
                    this.keybindings = defaults.filter(b=>!unsetBindings.some(u=>u.equals(b))).concat(newBindings);
                    return {ok:true};
                }
            };
            app.extensionManager.setting.setMany = async x => {
                if (window.fail) throw Error('Settings server offline');
                Object.assign(__vals, x);
            };
            window.__show('hotkeys');
        }""")
        pg.click('[data-code="KeyR"]')
        self.assertGreaterEqual(pg.locator(".hk-actions button").count(), 2)
        pg.get_by_role("button", name="Clear filter").click()
        pg.fill(".hk input", "fit image")
        pg.click('[data-id="ImageViewer.FitView"]')
        pg.click('[data-code="ctrl"]')
        pg.click('[data-code="Enter"]')
        self.assertTrue(pg.is_disabled(".hk-save"))
        self.assertIn("Queue prompt", pg.inner_text(".hk-notice"))
        pg.get_by_role("button", name="Record", exact=True).click()
        pg.keyboard.press("F8")
        pg.click(".hk-save")
        pg.wait_for_selector(".hk-notice:text('Saved')")
        self.assertEqual(pg.evaluate("resolve('F8')"), "ImageViewer.FitView")
        self.assertIsNone(pg.evaluate("resolve('f')"))
        pg.fill(".hk input", "queue prompt")
        pg.click('[data-id="Comfy.QueuePrompt"]')
        pg.click('[data-code="F9"]')
        pg.click(".hk-save")
        self.assertTrue(pg.evaluate("bindings.keybindings.some(b=>b.combo.key==='F9' && b.combo.ctrl)"))
        pg.click('[data-id="Comfy.QueuePrompt"]')
        pg.get_by_role("button", name="Unbind", exact=True).click()
        self.assertFalse(pg.evaluate("bindings.keybindings.some(b=>b.commandId==='Comfy.QueuePrompt')"))
        pg.click('[data-id="Comfy.QueuePrompt"]')
        pg.get_by_role("button", name="Reset", exact=True).click()
        self.assertTrue(pg.evaluate("bindings.keybindings.some(b=>b.combo.key==='Enter')"))
        pg.fill(".hk input", "fit image")
        pg.click('[data-id="ImageViewer.FitView"]')
        pg.evaluate("window.fail=true")
        pg.get_by_role("button", name="Reset", exact=True).click()
        pg.wait_for_selector(".hk-error")
        self.assertEqual(pg.evaluate("resolve('F8')"), "ImageViewer.FitView")
        self.assertTrue(pg.evaluate("bindings.keybindings.some(b=>b.combo.key==='F8')"))
        pg.evaluate("window.fail=false")
        pg.get_by_role("button", name="Reset", exact=True).click()
        self.assertEqual(pg.evaluate("resolve('f')"), "ImageViewer.FitView")
        self.assertIsNone(pg.evaluate("resolve('F8')"))
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
