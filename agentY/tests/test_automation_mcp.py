"""Exercise Spaces' actual authenticated host and MCP stdio server without an LLM."""
import asyncio
import base64
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
MCP = ROOT/"agentY-mcp"


@unittest.skipUnless((MCP/"src/mcp_server.py").is_file(), "needs the sibling MCP server")
class AutomationHandoff(unittest.TestCase):
    def test_round_trip(self):
        from src.utils import api_guard, agentY_server as srv, automation_tasks as queue
        from werkzeug.serving import make_server
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.enterContext(patch.object(queue,"DB",root/"test.sqlite3"))
        token = "local-automation-test-only"
        self.enterContext(patch.object(api_guard,"_token",token))
        app = srv._build_app()
        server = make_server("127.0.0.1",0,app)
        self.addCleanup(server.server_close)
        self.enterContext(patch.object(srv,"_bound_port",server.server_port))
        thread = threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        self.addCleanup(thread.join,5)
        self.addCleanup(server.shutdown)
        url = f"http://127.0.0.1:{server.server_port}"
        headers = {"Host":f"127.0.0.1:{server.server_port}",api_guard.TOKEN_HEADER:token}
        paths = []
        for i in range(2):
            path = root/f"shot{i}.png"
            Image.new("RGB",(64,32),(155,160,20*i)).save(path)
            paths.append(str(path))
        task = {"action":"enqueue","id":"attempt-round-trip","name":"Demo","stage":"Review",
                "run":"test-run","shot":1,"kind":"sequence","role":"Continuity Supervisor",
                "provider":"codex","brief":"Check lighting","files":paths}
        endpoint = "/agentY/automation/tasks"
        with app.test_client() as client:
            self.assertEqual(client.post(endpoint,json=task).status_code,403)
            self.assertEqual(client.post(endpoint,json=task,headers=headers,
                             environ_overrides={"REMOTE_ADDR":"192.0.2.1"}).status_code,403)
            resp = client.post(endpoint,json=task,headers=headers)
            self.assertEqual(resp.status_code,200,resp.data)
            layout = task | {"kind":"buildScene","run":"environment","role":"3D artist",
                             "stage":"Build 3D scene","id":"attempt-scene","files":paths[:1]}
            self.assertEqual(client.post(endpoint,json=layout,headers=headers).status_code,200)
            buf = io.BytesIO()
            Image.new("RGB",(64,32)).save(buf,"JPEG")
            jpeg = base64.b64encode(buf.getvalue()).decode()
            move = task | {"kind":"matchmove", "id":"attempt-matchmove", "run":"plates", "files":[],
                           "plates":[{"name":"a.mov","mode":"free","frames":48,"fov":38,"images":[jpeg,jpeg]},
                                     {"name":"b.png","mode":"static","frames":1,"fov":None,"images":[jpeg]}]}
            self.assertEqual(client.post(endpoint,json=move,headers=headers).status_code,200)
            asyncio.run(self.client_review(url,token))
            result = client.post(endpoint,headers=headers,json={"action":"status","id":move["id"]}).get_json()
            first, second = result["result"]["scene"]["placements"]
            self.assertNotIn("fov",first)
            self.assertEqual(second["fov"],45)
            scene = client.post(endpoint,headers=headers,json={"action":"status","id":layout["id"]}).get_json()
            self.assertEqual(scene["result"]["scene"]["camera"]["resolution"],[64,32])
            self.assertEqual(scene["result"]["scene"]["objects"][0]["name"],"Station")
            report = client.post(endpoint,headers=headers,json={"action":"status","id":task["id"]}).get_json()
            self.assertEqual(report["result"]["state"],"failed")
            self.assertEqual(report["result"]["windows"][0]["checks"][0]["shot"],2)

    async def client_review(self,url,token):
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client
        params = StdioServerParameters(command=sys.executable,cwd=str(MCP),
            args=["-c","from src.mcp_server import main; main()"],
            env={"AGENTY_HOST_URL":url,"AGENTY_SESSION_TOKEN":token,
                 "PYTHONPATH":os.pathsep.join([str(MCP),str(ROOT/"agentY-core")])})
        async with stdio_client(params) as streams, ClientSession(*streams) as client:
            await client.initialize()
            catalogue = await client.call_tool("automation_capabilities",{"query":"solveCamera","detail":True})
            solve, = json.loads(catalogue.content[0].text)["nodes"]
            self.assertEqual(solve["inputs"][0]["type"],"tracks")
            self.assertEqual(solve["outputs"][0]["type"],"camera")
            response = await client.call_tool("automation_pending_tasks",{"run":"test-run","provider":"codex"})
            task, = json.loads(response.content[0].text)["tasks"]
            read = await client.call_tool("automation_get_task",{"task_id":task["task_id"]})
            self.assertFalse(read.isError,str(read.content)[:200])
            self.assertEqual([x.type for x in read.content],["text","text","image","text","image"])
            packet = json.loads(read.content[0].text)
            self.assertEqual(packet["brief"],"Check lighting")
            verdict = {"state":"failed","summary":"Jump","checks":[
                {"criterion":"light","shot":2,"note":"shadow changed","result":"fail"}]}
            reply = await client.call_tool("automation_submit_result",{"task_id":task["task_id"],
                                           "receipt":packet["receipt"],"result":verdict})
            self.assertTrue(json.loads(reply.content[0].text)["submitted"])

            tasks = await client.call_tool("automation_pending_tasks",{"run":"environment","provider":"codex"})
            task, = json.loads(tasks.content[0].text)["tasks"]
            read = await client.call_tool("automation_get_task",{"task_id":task["task_id"]})
            self.assertEqual([x.type for x in read.content],["text","text","image"])
            packet = json.loads(read.content[0].text)
            self.assertEqual(packet["kind"],"buildScene")
            result = packet["result_example"]
            result["scene"]["objects"][0]["name"] = "Station"
            reply = await client.call_tool("automation_submit_result",{"task_id":task["task_id"],
                                           "receipt":packet["receipt"],"result":result})
            self.assertTrue(json.loads(reply.content[0].text)["submitted"])

            tasks = await client.call_tool("automation_pending_tasks",{"run":"plates","provider":"codex"})
            task, = json.loads(tasks.content[0].text)["tasks"]
            read = await client.call_tool("automation_get_task",{"task_id":task["task_id"]})
            self.assertEqual([x.type for x in read.content],["text","text","image","text","image","text","image"])
            self.assertIn("frame 47",read.content[3].text)
            packet = json.loads(read.content[0].text)
            self.assertEqual([p["mode"] for p in packet["plates"]],["free","static"])
            result = packet["result_example"]
            reply = await client.call_tool("automation_submit_result",{"task_id":task["task_id"],
                                           "receipt":packet["receipt"],"result":result})
            self.assertTrue(json.loads(reply.content[0].text)["submitted"])
