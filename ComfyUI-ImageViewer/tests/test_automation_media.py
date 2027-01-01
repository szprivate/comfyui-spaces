"""Automation media operations and team snapshots with the viewer's real routes."""
import asyncio
import importlib.util
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

from PIL import Image
from test_edit_takes import _load, web
if web:
    from aiohttp.test_utils import TestClient, TestServer


@unittest.skipUnless(web, "needs aiohttp")
class AutomationMedia(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.app, cls.dirs, cls.pkg = _load(cls.tmp, [])
        cls.a = str(Path(cls.dirs["output"]) / "plate.png")
        cls.b = str(Path(cls.dirs["output"]) / "fg.png")
        Image.new("RGB",(32,24),(255,255,255)).save(cls.a)
        Image.new("RGB",(32,24),(255,0,0)).save(cls.b)

    @classmethod
    def tearDownClass(cls):
        for k in list(sys.modules):
            if k == cls.pkg or k.startswith(cls.pkg + "."):
                sys.modules.pop(k,None)
        shutil.rmtree(cls.tmp,ignore_errors=True)

    def test_pictures_and_library(self):
        async def go():
            app=web.Application()
            for route in self.app.router.routes():
                app.router.add_route(route.method,route.resource.canonical,route.handler)
            async with TestClient(TestServer(app)) as c:
                async def post(action,status=200,**body):
                    r = await c.post("/imageviewer/automation",json=dict(action=action,**body))
                    self.assertEqual(r.status,status,await r.text())
                    return await r.json()

                async def pixels(op,**v):
                    return await post("pixels",op=op,values={"file":self.a,**v},files=[self.a,self.b])

                def size(path):
                    with Image.open(path) as im:
                        return im.size

                frame = await pixels("extract",frame=0)
                self.assertEqual(size(frame["result"]),(32,24))
                self.assertEqual(len((await pixels("sample",count=4))["result"]),1)
                self.assertEqual(size((await pixels("proxy",size=32))["result"]),(32,24))
                sheet = await pixels("sheet",size=64,columns=2)
                self.assertEqual(size(sheet["result"]),(128,64))
                delta = await pixels("difference",reference=self.b)
                self.assertAlmostEqual(delta["result"],2/3,places=2)
                m = await pixels("mask",channel="luma",threshold=.5,invert=False)
                overlay = await pixels("applyLayer",foreground=self.b,mask=m["result"],opacity=1)
                with Image.open(overlay["result"]) as fg:
                    self.assertEqual(fg.convert("RGB").getpixel((0,0)),(255,0,0))
                pad = await pixels("outpaint",padding=8)
                self.assertEqual(size(pad["mask"]),(48,40))
                healed = await pixels("inpaint",file=pad["result"],mask=pad["mask"],iterations=2)
                self.assertEqual(size(healed["result"]),(48,40))
                copied = await post("copy",source=self.a)
                self.assertNotEqual(copied["result"],self.a)
                self.assertEqual(Path(copied["result"]).read_bytes(),Path(self.a).read_bytes())
                await post("pixels",422,op="extract",values={"file":"/etc/hostname","frame":0})
                await post("copy",422,source="/etc/passwd")
                await post("publish",422,data={"node":{"kind":"agent"}})
                await post("fetch",422,data="../tmp")
                node = {"kind":"group","data":{"nodes":[]}}
                item = await post("publish",data={"name":"Test","version":1,"node":node})
                await post("publish",422,data={"name":"Test","version":1,"node":node})
                listed = await post("team")
                self.assertEqual(listed["items"],[{"name":"Test","id":item["id"],"version":1}])
                self.assertEqual((await post("fetch",data=item["id"]))["node"],node)
                # Copying the cut must retain OTIO references and leave the
                # source order untouched.
                clips = [{"file":f, "in":0, "length":1} for f in (self.a,self.b)]
                response = await c.post("/imageviewer/timeline",json={"new":True, "name":"boards",
                                        "edit":{"clips":clips,"settings":{"fps":24}}})
                self.assertEqual(response.status,200,await response.text())
                original = (await response.json())["otio"]

                async def load(path):
                    r = await c.get("/imageviewer/timeline",params={"path":path,"external":"1"})
                    self.assertEqual(r.status,200,await r.text())
                    return (await r.json())["edit"]

                edit = await load(original)
                edit["clips"].reverse()
                reordered = await post("editCopy",source=original,edit=edit)
                for path, order in ((original,[self.a,self.b]), (reordered["otio"],[self.b,self.a])):
                    self.assertEqual([x["file"] for x in (await load(path))["clips"]],order)
        asyncio.run(go())

@unittest.skipUnless(web and shutil.which("node") and importlib.util.find_spec("av"),
                     "needs aiohttp, Node and PyAV")
class AutomationNative(unittest.TestCase):
    def test_graph_runs_against_editor_routes(self):
        from test_matchmove import Routes

        async def run(client):
            url = str(client.make_url("/")).rstrip("/")
            plates = [Routes.seq.replace("####", str(f)) for f in range(1001, 1007)]
            script = Path(__file__).with_name("automation_native.mjs")
            proc = await asyncio.create_subprocess_exec("node", str(script), url, *plates,
                                                        stdout=asyncio.subprocess.PIPE,
                                                        stderr=asyncio.subprocess.STDOUT)
            try:
                output, _ = await asyncio.wait_for(proc.communicate(), timeout=120)
            finally:
                if proc.returncode is None:
                    proc.kill()
                    await proc.wait()
            self.assertEqual(proc.returncode, 0, output.decode(errors="replace"))

        Routes.setUpClass()
        try:
            Routes().run_c(run)
        finally:
            Routes.tearDownClass()
