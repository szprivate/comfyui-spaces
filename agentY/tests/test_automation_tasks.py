"""The local review queue and the isolated Codex adapter. No model calls."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import subprocess

from PIL import Image
from src.utils import automation_tasks as q
from src.utils import automation_codex as cli


class QueueTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.enterContext(patch.object(q, "DB", root/"tasks.sqlite3"))
        self.enterContext(patch.object(q.qa, "qa_settings", return_value={
            "max_references": 2, "enabled": True, "max_outputs": 3, "video_frames": 3}))
        paths = []
        for i in range(5):
            p = root/f"shot{i}.png"
            Image.new("RGB",(30,24),(i*25,200,30)).save(p)
            paths.append(str(p))
        self.job = {"id":"attempt-12345", "action":"enqueue", "provider":"codex","run":"sq-101",
                    "stage":"Review","role":"Continuity Supervisor","kind":"sequence","name":"Dailies",
                    "shot":1,"brief":"Look for changes across cuts","reference":paths[0],"files":paths}
        self.passed = {"state":"passed","summary":"OK","checks":[
            {"shot":0,"criterion":"Light","result":"pass","note":"Sun to left"}]}

    def test_scene_requires_a_receipt_and_typed_layout(self):
        job = self.job | {"kind":"buildScene", "files":self.job["files"][:1], "reference":""}
        for invalid in [job | {"files":[]}, job | {"files":self.job["files"]}, job | {"provider":"codex-cli"}]:
            with self.assertRaises(ValueError):
                q.enqueue("me",invalid)
        q.enqueue("me",job)
        ident = q.pending("me")["tasks"][0]["task_id"]
        packet = q.get_task("me",ident)
        self.assertEqual(len(packet["images"]),1)
        self.assertNotIn(job["files"][0],json.dumps(packet))
        scene = packet["result_example"]["scene"]
        box = scene["objects"][0]
        for changes in ({"shape":"model"},{"scale":[1,0,2]}, {"position":[0,float("nan"),1]},
                        {"path":"/tmp/asset.glb"},{"rotation":"90"}):
            with self.assertRaises(ValueError):
                q.submit("me",ident,packet["receipt"],{"scene":scene | {"objects":[box | changes]}})
        q.submit("me",ident,packet["receipt"],{"scene":scene})
        self.assertEqual(q.status("me",job["id"])["result"]["scene"]["objects"],[box])
        with self.assertRaises(ValueError):
            q.submit("me",ident,packet["receipt"],{"scene":scene})

    def test_matchmove_placements_cannot_rewrite_tracks_or_skip_plates(self):
        task = {"kind":"matchmove","plates":[{"fov":42},{"fov":None}]}
        first = {"plate":1,"scale":2,"position":[1,2,3],"target":[0,1,0]}
        second = first | {"plate":2, "fov":30}
        def validate(rows):
            scene = {**q._SCENE_EXAMPLE["scene"],"placements":rows}
            del scene["camera"]
            return q._validate(task,{"scene":scene})["scene"]
        for invalid in ([first],[first,first],[first,second | {"scale":0}],[first,second | {"fov":None}],
                        [first | {"keys":[]},second],[first | {"target":[1,2,3]},second]):
            with self.assertRaises(ValueError):
                validate(invalid)
        self.assertEqual(validate([second,first])["placements"][0]["plate"],2)
        with self.assertRaises(ValueError):
            q.enqueue("me",self.job | {"kind":"matchmove","plates":[
                {"mode":"free","frames":3,"name":"a.mov","images":["invalid","data"]}]})

    def test_typed_permissions_schema_and_evidence(self):
        contract = dict(role="Director",batch=False,permissions=["inspect"],
                        ports=[dict(id="source",name="Image",type="media")],
                        inputs={"source":{"image":1}},
                        outputs=[dict(id="result",name="Shot plan",type="list:text")])
        j = self.job | {"kind":"structured","contract":contract,"files":self.job["files"][:1]}
        for bad in ({"permissions":[]},{"permissions":["shell"]},{"outputs":[dict(id="out",type="layout")]},
                    {"outputs":[dict(id="out",type="media")]}):
            with self.assertRaises(ValueError):
                q.enqueue("me",j | {"contract":contract | bad})
        q.enqueue("me",j)
        ident = q.pending("me")["tasks"][0]["task_id"]
        packet = q.get_task("me",ident)
        self.assertEqual(len(packet["images"]),1)
        self.assertEqual(packet["contract"],contract)
        self.assertNotIn(j["files"][0],json.dumps(packet))
        for bad in ({"result":"hello"},{"other":["x"]},{"result":[5]},{"result":["ok"],"script":"change"}):
            with self.assertRaises(ValueError):
                q.submit("me",ident,packet["receipt"],{"values":bad})
        ok = {"values":{"result":["wide","reverse"]}}
        q.submit("me",ident,packet["receipt"],ok)
        self.assertEqual(q.status("me",j["id"])["result"],ok)

    def test_internal_typed_agent_runs_once_and_has_no_mcp_receipt(self):
        import types
        contract = dict(role="Assistant",batch=False,permissions=[],ports=[],inputs={},
                        outputs=[dict(id="result",name="Frames",type="int")])
        j = self.job | {"kind":"structured","provider":"spaces","contract":contract,"files":[]}
        with patch.object(q._LOCAL_TASKS,"submit") as submit:
            q.enqueue("me",j)
            q.enqueue("me",j)
            submit.assert_called_once_with(q._local_task,"me",j["id"]+".1")
            self.assertFalse(q.pending("me")["tasks"])
            ident = j["id"]+".1"
            with self.assertRaises(ValueError):
                q.get_task("me",ident)
            agent = types.SimpleNamespace(create_qa_agent=lambda task_prompt: lambda blocks: '{"values":{"result":24}}')
            with patch.dict("sys.modules", {"src.agent":agent}):
                q._local_task("me",ident)
        self.assertEqual(q.status("me",j["id"])["result"],{"values":{"result":24}})

    def test_external_windows_and_scope(self):
        j = self.job
        for _ in range(2):
            self.assertEqual(q.dispatch("me",j)["id"],j["id"])
        self.assertFalse(q.pending("other")["tasks"])
        self.assertFalse(q.pending("me",provider="claude")["tasks"])
        self.assertFalse(q.pending("me",run="other")["tasks"])
        tasks = q.pending("me",run=j["run"],provider="codex")["tasks"]
        self.assertEqual([(t["first"],t["last"]) for t in tasks],[(1,3),(3,5)])
        self.assertNotIn("brief",tasks[0])
        a,b = [t["task_id"] for t in tasks]
        with self.assertRaises(ValueError):
            q.get_task("other",a)
        with self.assertRaises(ValueError):
            q.submit("me",a,"",self.passed)
        packet = q.get_task("me",a)
        self.assertEqual(len(packet["images"]),4)
        self.assertIn("Reference",packet["images"][0]["label"])
        self.assertIn("Shot 3",packet["images"][-1]["label"])
        self.assertNotIn(j["files"][0],json.dumps(packet))
        self.assertTrue(packet["images"][0]["jpeg"].startswith("/9j/"))
        q.submit("me",a,packet["receipt"],self.passed)
        with self.assertRaises(ValueError):
            q.submit("me",a,packet["receipt"],self.passed)
        self.assertEqual(q.status("me",j["id"])["pending"],1)
        rec = q.get_task("me",b)["receipt"]
        for invalid in [self.passed | {"state":"failed"},self.passed | {"checks":[]},
                        self.passed | {"checks":[self.passed["checks"][0] | {"shot":2}]},
                        self.passed | {"checks":[self.passed["checks"][0] | {"result":"fail"}]}]:
            with self.assertRaises(ValueError):
                q.submit("me",b,rec,invalid)
        q.submit("me",b,rec,{"state":"failed","summary":"Cut jumps",
            "checks":[dict(shot=4,criterion="sky",result="fail",note="overcast")]})
        result = q.status("me",j["id"])["result"]
        self.assertEqual(result["state"],"failed")
        self.assertEqual(result["windows"][1]["checks"][0]["shot"],4)
        self.assertFalse(q.pending("me")["tasks"])

    def test_cancel_changed_inputs_and_stale_results(self):
        j = self.job
        q.enqueue("me",j)
        with self.assertRaises(ValueError):
            q.enqueue("me",j | {"brief":"changed"})
        a = q.pending("me")["tasks"][0]["task_id"]
        rec = q.get_task("me",a)["receipt"]
        Path(j["files"][0]).write_bytes(b"replaced")
        with self.assertRaises(ValueError):
            q.submit("me",a,rec,self.passed)
        q.dispatch("me",{"action":"cancel","ids":[j["id"]]})
        self.assertFalse(q.pending("me")["tasks"])
        with self.assertRaises(ValueError):
            q.submit("me",a,rec,self.passed)
        with self.assertRaises(ValueError):
            q.enqueue("me",j)

    def test_technical_defect_survives_visual_pass(self):
        j = self.job | {"kind":"qa", "files":self.job["files"][:1], "brief":"Must be 16:9"}
        q.enqueue("me",j)
        t = q.get_task("me",q.pending("me")["tasks"][0]["task_id"])
        self.assertEqual(t["measured"][0]["result"],"fail")
        q.submit("me",t["task_id"],t["receipt"],self.passed)
        self.assertEqual(q.status("me",j["id"])["result"]["state"],"failed")

    def test_agent_text_and_unknown_kinds(self):
        j = self.job | {"kind":"agent","reference":"","files":[]}
        for change in ({"provider":"unknown"},{"kind":"approval"}):
            with self.assertRaises(ValueError):
                q.enqueue("me",j | change)
        q.enqueue("me",j)
        t = q.get_task("me",q.pending("me")["tasks"][0]["task_id"])
        self.assertFalse(t["images"])
        with self.assertRaises(ValueError):
            q.submit("me",t["task_id"],t["receipt"],self.passed)
        q.submit("me",t["task_id"],t["receipt"],{"reply":"Two boards"})
        self.assertEqual(q.status("me",j["id"])["result"],{"reply":"Two boards"})

    def test_cli_must_be_enabled_and_isolated(self):
        j = self.job | {"kind":"qa","provider":"codex-cli","files":self.job["files"][:1]}
        with self.assertRaises(ValueError):
            q.enqueue("me",j)
        def run(cmd, **kwargs):
            self.assertNotIn("OPENAI_API_KEY",kwargs["env"])
            if cmd[1]=="login":
                return subprocess.CompletedProcess(cmd,0,"","Logged in using ChatGPT")
            self.assertEqual(cmd.count("--image"),2)
            self.assertIn("--ignore-user-config",cmd)
            self.assertIn("read-only",cmd)
            self.assertNotIn(j["brief"],cmd)
            self.assertIn(j["brief"],kwargs["input"])
            (Path(kwargs["cwd"])/"answer.json").write_text(json.dumps(self.passed))
            return subprocess.CompletedProcess(cmd,0,"","")
        with patch.dict(os.environ,{"AGENTY_AUTOMATION_CODEX":"1","OPENAI_API_KEY":"unused"}), \
                patch.object(cli, "launch") as launch, patch.object(cli.shutil,"which",return_value="codex"), \
                patch.object(cli.subprocess,"run",side_effect=run):
            q.enqueue("me",j,True)
            q.enqueue("me",j,True)
            launch.assert_called_once()
            self.assertFalse(q.pending("me")["tasks"])
            task = launch.call_args.args[1][0]
            with self.assertRaises(ValueError):
                q.get_task("me",task)
            cli._work("me",task)
            self.assertEqual(q.status("me",j["id"])["result"]["state"],"passed")

    def test_cli_api_key_session_refused(self):
        with patch.object(cli.shutil,"which",return_value="codex"), patch.object(cli.subprocess,"run",
                return_value=subprocess.CompletedProcess([],0,"Logged in using an API key","")) as run:
            with self.assertRaisesRegex(ValueError,"ChatGPT"):
                cli._execute({})
            run.assert_called_once()
