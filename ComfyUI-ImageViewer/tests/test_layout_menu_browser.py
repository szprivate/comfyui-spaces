"""The Panel Layout menu (js/imageViewer_mixinLayout.js): filled whether or not a layouts file is saved.

Run: python -m unittest tests.test_layout_menu_browser   (Playwright with Edge or Chrome and node; skipped without)
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_edit_timeline_browser as base  # noqa: E402

OPTIONS = "() => [...__panel.shadowRoot.getElementById('layout-sel').options].map((o) => o.value)"


class _Base(base.EditTimelineBrowserTests):
    pass


for _name in [n for n in dir(base.EditTimelineBrowserTests) if n.startswith("test")]:
    setattr(_Base, _name, None)


class LayoutMenuBrowserTests(_Base):
    def page_with(self, files):
        pg = self.browser.new_page(viewport={"width": 1600, "height": 950})
        self.addCleanup(pg.close)
        self.errors = []
        pg.on("pageerror", lambda e: self.errors.append(str(e)))
        pg.add_init_script("window.__userData = %s;" % __import__("json").dumps(files))
        pg.goto(f"http://127.0.0.1:{self.port}/edit.html")
        pg.wait_for_function("window.__ready===true", timeout=20000)
        return pg

    def test_the_menu_has_its_items_with_no_layouts_file(self):
        pg = self.page_with({})
        vals = pg.evaluate(OPTIONS)
        self.assertEqual(vals, ["", "__store__", "__store_space__", "__manage__"])
        self.assertEqual(self.errors, [])

    def test_dock_tools_collapse_and_restore(self):
        pg = self.page_with({})
        pg.set_default_timeout(4000)
        pg.evaluate("""() => {
            for (const side of ["right", "left", "bottom"]) {
                const cell = document.createElement("div");
                cell.id = "comfyui-body-" + side;
                cell.style.cssText = "position:fixed;right:0;bottom:0;width:1500px;height:900px";
                document.body.append(cell);
            }
            __panel.setPageDock("");
            __panel.setViewerToggleState(true);
        }""")
        self.assertEqual(pg.evaluate("__panel.pageDockSide()"), "right")
        for label, selector in [("Overlay options", "#overlays-menu"),
                                ("Framing mask options", "#frame-mask-menu"),
                                ("Sound options", ".previz-menu-item:text('Audio scrubbing')"),
                                ("Panel layout", ".iv-select-menu")]:
            pg.locator(".transport-tools:visible").click()
            pg.locator(".transport-menu button", has_text=label).click()
            pg.wait_for_selector(selector)
            pg.keyboard.press("Escape")
        pg.evaluate("() => { __panel.applyLayout('__factory__'); }")
        icons = set()
        for side in ["right", "left", "bottom"]:
            self.assertEqual(pg.evaluate("__panel.pageDockSide()"), side)
            icons.add(pg.locator("#pagedock-btn:visible svg path").get_attribute("d"))
            if side != "bottom":
                pg.locator("#pagedock-btn:visible").click()
        self.assertEqual(len(icons), 3, "The dock icon shows the next position")
        pg.locator("#overlays-more-btn:visible").click()
        pg.wait_for_selector("#overlays-menu")
        self.assertFalse(pg.locator(".transport-tools").first.is_visible())
        self.assertEqual(self.errors, [])

    def test_layouts_saved_under_the_old_name_are_listed(self):
        pg = self.page_with({"bEpicViewer_layouts.json": {"Review": {"width": "800px"}}})
        pg.evaluate("() => __panel.openManagePanel()")
        self.assertEqual(pg.locator(".layout-row strong").all_text_contents(), ["Review"])

    def test_the_new_name_wins_over_the_old(self):
        pg = self.page_with({"imageViewer_layouts.json": {"New": {}}, "bEpicViewer_layouts.json": {"Old": {}}})
        self.assertEqual(pg.evaluate("Object.keys(__panel.customLayouts)"), ["New"])


if __name__ == "__main__":
    unittest.main()
