"""Spaces Save saving into the shot an AYON / agentY context node names (src/save_context.py).

The paths must be the studio's Get Path (AYON) node's, letter for letter. The pure part needs nothing;
the node test needs torch, numpy and Pillow (ComfyUI's interpreter)."""
import importlib
import json
import os
import sys
import types
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _load():
    name = "imageviewer_save_context_under_test"
    pkg = types.ModuleType(name)
    pkg.__path__ = [os.path.join(ROOT, "src")]
    sys.modules[name] = pkg
    return importlib.import_module(name + ".save_context")


SC = _load()

AYON_INFO = json.dumps({
    "context": {"publish_attributes": {}},
    "instances": [{"productType": "image", "folderPath": "/03_sequences/other/other_0010", "active": False},
                  {"productType": "image", "folderPath": "/03_sequences/spec/spec_0210", "task": "comp",
                   "active": True}],
    "containers": [],
})
PROMPT_AYON = {"1": {"class_type": "AYON Context", "inputs": {"ayon_context_info": AYON_INFO}},
               "2": {"class_type": "AgentYContext", "inputs": {"sequence": "SEQ", "shot": "SH010"}},
               "3": {"class_type": "ImageViewerSend", "inputs": {"filename_prefix": "ImageViewer"}}}
PROMPT_AGENTY = {"2": PROMPT_AYON["2"], "3": PROMPT_AYON["3"]}


class FindsTheShot(unittest.TestCase):
    def test_the_ayon_context_wins_and_its_active_instance_names_the_shot(self):
        ctx = SC.find(PROMPT_AYON)
        self.assertEqual((ctx["source"], ctx["sequence"], ctx["shot"]), ("ayon", "spec", "spec_0210"))

    def test_the_ayon_context_nodes_own_shape(self):
        info = json.dumps({"context": {"folder_path": "/seq/abc/abc_0100"}, "instances": []})
        ctx = SC.find({"1": {"class_type": "AYON Context", "inputs": {"ayon_context_info": info}}})
        self.assertEqual((ctx["sequence"], ctx["shot"]), ("abc", "abc_0100"))

    def test_the_agenty_context_without_ayon(self):
        ctx = SC.find(PROMPT_AGENTY)
        self.assertEqual((ctx["source"], ctx["sequence"], ctx["shot"]), ("agenty", "SEQ", "SH010"))

    def test_no_context_no_shot(self):
        self.assertIsNone(SC.find({"3": PROMPT_AYON["3"]}))
        self.assertIsNone(SC.find({"2": {"class_type": "AgentYContext", "inputs": {"sequence": "S", "shot": " "}}}))
        self.assertIsNone(SC.find(None))
        self.assertIsNone(SC.prefix_for(None))


class BuildsThePath(unittest.TestCase):
    def test_the_paths_are_the_get_path_nodes(self):
        self.assertEqual(SC.build_paths("spec", "spec_0210", 3), {
            "pathRoot": "./spec/spec_0210/",
            "pathImages": "./spec/spec_0210/images/v003/spec_0210_v003_",
            "pathVideo": "./spec/spec_0210/videos/v003/spec_0210_v003_",
            "pathMatte": "./spec/spec_0210/mattes/v003/spec_0210_v003_",
        })

    def test_the_prefix_follows_key_version_suffix_and_kind(self):
        ctx = SC.find(PROMPT_AYON)
        self.assertEqual(SC.prefix_for(ctx), "spec/spec_0210/images/v001/spec_0210_v001_")
        self.assertEqual(SC.prefix_for(ctx, film=True), "spec/spec_0210/videos/v001/spec_0210_v001_")
        self.assertEqual(SC.prefix_for(ctx, "pathMatte", 7, "hero"), "spec/spec_0210/mattes/v007/spec_0210_v007_hero")
        self.assertEqual(SC.prefix_for(ctx, "pathImages", 1, "", sequence=True),
                         "spec/spec_0210/images/v001/spec_0210_v001")
        self.assertEqual(SC.prefix_for(ctx, "pathRoot"), "spec/spec_0210/spec_0210_v001")
        self.assertEqual(SC.prefix_for(ctx, "pathImages", "x"), "spec/spec_0210/images/v001/spec_0210_v001_")


class OtherOutputNodes(unittest.TestCase):
    def queue(self, prompt, context=None, nodes=None):
        workflow = {"nodes": nodes or [], "extra": {}}
        if context is not None:
            workflow["extra"]["imageViewerContext"] = context
        original = json.dumps(workflow)
        data = {"prompt": prompt, "extra_data": {"extra_pnginfo": {"workflow": workflow}}}
        self.assertIs(SC.prepare_save_nodes(data), data)
        self.assertEqual(json.dumps(workflow), original)
        return {key: n["inputs"].get("filename_prefix") for key, n in prompt.items()}

    @staticmethod
    def saver(kind, **inputs):
        return {"class_type": kind, "inputs": {"filename_prefix": "original/prefix", **inputs}}

    def test_manual_shot_routes_media_without_editing_workflow(self):
        cases = [
            ("SaveImage", {}, "images"), ("SaveVideo", {}, "videos"),
            ("VHS_VideoCombine", {"format": "video/h264-mp4", "save_output": True}, "videos"),
            ("SaveAnimatedWEBP", {}, "videos"), ("SaveWEBM", {}, "videos"),
            ("SZImageSave", {"file_format": "mp4"}, "videos"),
            ("SaveMask", {"file_format": "png"}, "mattes"), ("SaveAudioMP3", {}, "audio"),
            ("SaveLatent", {}, "latents"), ("SaveText", {}, "text"),
            ("SaveGLB", {}, "3d"), ("CheckpointSave", {}, "models"),
        ]
        prompt = {k: self.saver(k, **options) for k, options, _ in cases}
        settings = {"base": "show\\render", "sequence": "SQ", "shot": "SH010", "task": "ai"}
        result = self.queue(prompt, settings, [{"type": "SaveImage", "widgets_values": ["original/prefix"]}])
        for kind, _, folder in cases:
            self.assertEqual(result[kind], f"show/render/SQ/SH010/{folder}/v001/sh010_v001")

    def test_routing_skips_wires_preview_and_unrelated_widgets_and_keeps_spaces_save_controls(self):
        prompt = {
            "1": self.saver("SaveImage", filename_prefix=["5", 0]),
            "2": self.saver("PreviewImage"),
            "3": self.saver("VHS_VideoCombine", save_output=False),
            "4": self.saver("LoadImages"),
            "5": self.saver("ImageViewerSend", save_in_context=False, save_to_output=False),
            "6": self.saver("bEpicSendToViewer", version=7, suffix="hero"),
        }
        paths = self.queue(prompt, {"shot": "sh010"})
        self.assertEqual(paths.pop("1"), ["5", 0])
        self.assertEqual(set(paths.values()), {"original/prefix"})
        self.assertTrue(prompt["5"]["inputs"]["save_to_output"])
        self.assertEqual(prompt["6"]["inputs"]["version"], 7)

    def test_registered_custom_output_with_no_save_in_name(self):
        from unittest.mock import patch
        registry = {"PublishFrames": types.SimpleNamespace(OUTPUT_NODE=True)}
        with patch.dict(sys.modules, nodes=types.SimpleNamespace(NODE_CLASS_MAPPINGS=registry)):
            paths = self.queue({"1": self.saver("PublishFrames")}, {"shot": "shot"})
        self.assertEqual(paths["1"], "shot/images/v001/shot_v001")

    def test_ayon_precedence_and_workflow_only_ayon(self):
        manual = {"shot": "manual", "base": "out"}
        node = {"type": "AYON Context", "widgets_values": [AYON_INFO]}
        expected = "out/spec/spec_0210/images/v001/spec_0210_v001"
        saver = self.saver("SaveImage")
        self.assertEqual(self.queue({"1": PROMPT_AYON["1"], "2": saver}, manual)["2"], expected)
        self.assertEqual(self.queue({"2": saver}, manual, [node])["2"], expected)
        for mode in (2, 4):
            self.assertEqual(self.queue({"2": saver}, manual, [dict(node, mode=mode)])["2"],
                             "out/manual/images/v001/manual_v001")

    def test_launcher_task_routes_a_workflow_from_another_shot(self):
        settings = {"launcher": True, "ayonKey": "ayon:Reel|/shots/rel/rel_0050|ai"}
        prompt = {"1": PROMPT_AYON["1"], "2": self.saver("SaveImage")}
        path = self.queue(prompt, settings)["2"]
        self.assertEqual(path, "rel/rel_0050/images/v001/rel_0050_v001")
        with self.assertRaises(ValueError):
            self.queue(prompt, dict(settings, ayonKey="ayon:Reel|/shots/../bad|ai"))

    def test_no_context_or_opt_out_keeps_the_prefix(self):
        for context in (None, {}, {"base": "show"}, {"shot": "sh010", "routeOutputs": False}):
            self.assertEqual(self.queue({"1": self.saver("SaveImage")}, context)["1"], "original/prefix")
        result = self.queue({"1": PROMPT_AYON["1"], "2": self.saver("SaveVideo")}, {"routeOutputs": False})
        self.assertEqual(result["2"], "original/prefix")

    def test_invalid_folders_never_become_prefixes(self):
        saver = self.saver("SaveImage")
        with self.assertRaises(ValueError):
            self.queue({"1": saver}, {"shot": "sh010", "base": "../other"})
        self.assertEqual(saver["inputs"]["filename_prefix"], "original/prefix")


class NodeDefinition(unittest.TestCase):
    """The node's inputs and the prefix it saves under, with torch stood in where it is missing."""

    @classmethod
    def setUpClass(cls):
        import tempfile
        stub = None
        if "torch" not in sys.modules:
            try:
                import torch as _t  # noqa: F401
            except ImportError:
                stub = types.ModuleType("torch")
                stub.Tensor = type("Tensor", (), {})
                sys.modules["torch"] = stub
        cls.stub = stub
        sys.path.insert(0, os.path.join(ROOT, "tests"))
        from test_provenance_write import _node_module
        cls.N = _node_module(tempfile.mkdtemp())[0]

    @classmethod
    def tearDownClass(cls):
        if cls.stub is not None and sys.modules.get("torch") is cls.stub:
            sys.modules.pop("torch", None)

    def test_the_shot_choices_come_last_and_the_page_knows_the_order(self):
        spec = self.N.ImageViewerSend.INPUT_TYPES()
        widgets = [k for k, v in list(spec["required"].items()) + list(spec["optional"].items())
                   if k not in ("input", "mask")]
        self.assertEqual(widgets[-4:], ["save_in_context", "path_key", "version", "suffix"])
        with open(os.path.join(ROOT, "tests", "test_send_groups.mjs"), encoding="utf-8") as f:
            text = f.read()
        listed = json.loads("[" + text.split("const DEF = [", 1)[1].split("];", 1)[0] + "]")
        self.assertEqual(widgets, listed, "tests/test_send_groups.mjs DEF must follow INPUT_TYPES")

    def test_the_prefix_is_the_shots_while_on(self):
        cp = self.N._context_prefix
        self.assertEqual(cp("mine", PROMPT_AYON, True, "auto", 2, "", "png", False),
                         "spec/spec_0210/images/v002/spec_0210_v002_")
        self.assertEqual(cp("mine", PROMPT_AYON, True, "auto", 2, "", "mp4", True),
                         "spec/spec_0210/videos/v002/spec_0210_v002_")
        self.assertEqual(cp("mine", PROMPT_AYON, True, "auto", 2, "", "exr", True),
                         "spec/spec_0210/images/v002/spec_0210_v002")
        self.assertEqual(cp("mine", PROMPT_AYON, False, "auto", 2, "", "png", False), "mine")
        self.assertEqual(cp("mine", {}, True, "auto", 2, "", "png", False), "mine")


try:
    import torch  # noqa: F401
    import numpy  # noqa: F401
    from PIL import Image  # noqa: F401
except ImportError:  # pragma: no cover
    torch = None


@unittest.skipIf(torch is None, "needs torch, numpy and Pillow")
class NodeSavesIntoTheShot(unittest.TestCase):
    def setUp(self):
        import shutil
        import tempfile
        sys.path.insert(0, os.path.join(ROOT, "tests"))
        from test_provenance_write import _node_module
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.nodes, self.dirs, self.pkg, self.sent = _node_module(self.tmp)

    def saved(self, **kw):
        out = self.nodes.ImageViewerSend().send(torch.rand(1, 8, 8, 3), save_to_output=False,
                                                 file_format="png", unique_id="3", **kw)
        return [os.path.join(i.get("subfolder", ""), i["filename"]) for i in out["ui"]["images"]]

    def test_requeued_and_legacy_prompts_always_save(self):
        for kind in ("ImageViewerSend", "bEpicSendToViewer"):
            for inputs in ({}, {"save_to_output": False}):
                node = {"class_type": kind, "inputs": inputs, "is_changed": ["old"]}
                SC.prepare_save_nodes({"prompt": {"3": node}})
                self.assertIs(node["inputs"]["save_to_output"], True)
                self.assertNotIn("is_changed", node)
        cls = self.nodes.ImageViewerSend
        self.assertNotEqual(cls.IS_CHANGED(), cls.IS_CHANGED())
        self.assertIs(cls.INPUT_TYPES()["required"]["save_to_output"][1]["default"], True)

    def test_manual_shot_with_legacy_false(self):
        settings = dict(base="show", sequence="sq", shot="next")
        info = {"workflow": {"extra": {"imageViewerContext": settings}}}
        files = self.saved(prompt={}, extra_pnginfo=info)
        self.assertTrue(files[0].replace(chr(92), "/").startswith("show/sq/next/images/v001/next_v001_"))
        files = self.saved(prompt={}, extra_pnginfo=info, save_in_context=False, filename_prefix="mine/pic")
        self.assertTrue(files[0].replace(chr(92), "/").startswith("mine/pic"))

    def test_a_context_puts_the_files_into_the_shot(self):
        files = self.saved(prompt=PROMPT_AYON, suffix="beauty")
        self.assertTrue(files and files[0].replace("\\", "/").startswith(
            "spec/spec_0210/images/v001/spec_0210_v001_beauty"), files)

    def test_switched_off_or_without_a_context_the_prefix_is_used(self):
        files = self.saved(prompt=PROMPT_AYON, save_in_context=False, filename_prefix="mine/pic")
        self.assertTrue(files[0].replace("\\", "/").startswith("mine/pic"), files)
        files = self.saved(prompt={}, filename_prefix="mine/pic")
        self.assertTrue(files[0].replace("\\", "/").startswith("mine/pic"), files)



class ViewerSettings(unittest.TestCase):
    def test_queued_context(self):
        settings = dict(base="show/render", sequence="sq", shot="SH10")
        info = {"workflow": {"extra": {"imageViewerContext": settings}}}
        self.assertEqual(SC.prefix_for(SC.find({}, info)), "show/render/sq/SH10/images/v001/sh10_v001_")
        self.assertEqual(SC.prefix_for(SC.find(PROMPT_AYON, info)), "show/render/spec/spec_0210/images/v001/spec_0210_v001_")
        for settings["base"] in ("../escape", "/absolute", "C:/bad", "foo/.."):
            with self.assertRaises(ValueError):
                SC.find({}, info)


if __name__ == "__main__":
    unittest.main()
