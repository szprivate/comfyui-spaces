"""Exercise the actual packaged client against a small AYON API test double."""
from importlib import import_module
from io import BytesIO
import json
from pathlib import Path
import sys
import tempfile
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]


def stub(name, **values):
    module = ModuleType(name)
    vars(module).update(values)
    sys.modules[name] = module
    parent, _, child = name.rpartition(".")
    if parent:
        setattr(sys.modules[parent], child, module)
    return module


class PackagedHost(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        modules = patch.dict(sys.modules)
        modules.start()
        self.addCleanup(modules.stop)
        paths = patch.object(sys, "path", [str(ROOT), str(self.root), *sys.path])
        paths.start()
        self.addCleanup(paths.stop)
        with ZipFile(import_module("create_package").build(self.root)) as outer:
            self.assertTrue({"package.py", "server/__init__.py"} <= set(outer.namelist()))
            with ZipFile(BytesIO(outer.read("private/client.zip"))) as client:
                client.extractall(self.root)
        stub("ayon_core")
        stub("ayon_core.addon", AYONAddon=type("Addon", (), {}), IHostAddon=type("Host", (), {}))
        self.addon = import_module("ayon_spaces")
        self.session = import_module("ayon_spaces.session")
        stub("ayon_core.host", **{k: type(k, (), {}) for k in
                                 ("HostBase", "ILoadHost", "IPublishHost", "IWorkfileHost")})
        stub("ayon_core.pipeline", register_creator_plugin_path=Mock(), register_loader_plugin_path=Mock(),
             LoaderPlugin=list, registered_host=lambda: self.host)
        stub("ayon_core.pipeline.workfile", save_next_version=Mock())
        stub("ayon_core.pipeline.create", AutoCreator=object)
        stub("ayon_core.pipeline.publish", Extractor=object)
        stub("pyblish")
        stub("pyblish.api", ExtractorOrder=2)
        self.api = stub("ayon_api", get_folder_by_path=Mock(return_value={"id": "shot-id"}),
                        get_task_by_name=Mock(return_value={"name": "ai"}))
        self.env = dict(AYON_PROJECT_NAME="Reel", AYON_FOLDER_PATH="/shots/sh010/",
                        AYON_TASK_NAME="ai", AYON_API_KEY="secret", SPACES_ROOT=str(self.root))
        context = self.session.launch_context(self.env)
        self.host = import_module("ayon_spaces.host").SpacesHost(Mock(), context)

    def test_launch(self):
        addon = self.addon.SpacesAddon()
        self.assertEqual(addon.version, import_module("package").version)
        self.assertFalse(addon.get_launch_hook_paths(SimpleNamespace(host_name="blender")))
        self.assertTrue(addon.get_launch_hook_paths(SimpleNamespace(host_name="spaces")))
        stub("ayon_applications", LaunchTypes=SimpleNamespace(local=1), PreLaunchHook=object)
        stub("ayon_core.lib", get_ayon_launcher_args=lambda *args: ["ayon", *args],
             is_dev_mode_enabled=lambda: False, is_staging_enabled=lambda: True)
        hook = import_module("ayon_spaces.hooks.launch_spaces").LaunchSpaces()
        hook.launch_context = SimpleNamespace()
        hook.execute()
        args = hook.launch_context.launch_args
        self.assertEqual(args[:3], ["ayon", "--use-staging", "run"])
        self.assertTrue(Path(args[-1]).is_file())
        runtime = self.root / "desktop/node_modules/electron"
        (runtime / "dist").mkdir(parents=True)
        (runtime / "dist/electron").touch()
        (runtime / "path.txt").write_text("electron")
        (self.root / "desktop/ayon.cjs").touch()
        cmd, env = self.session.desktop(self.env, self.root)
        self.assertEqual(Path(cmd[0]), runtime / "dist/electron")
        self.assertNotIn("AYON_API_KEY", env)
        self.assertEqual(env["SPACES_AYON_SESSION"], str(self.root))
        with self.assertRaises(ValueError):
            self.session.launch_context(dict(self.env, AYON_TASK_NAME=""))

    def test_task_workfile_roundtrip(self):
        graph = {"nodes": [], "extra": {"spacesPublish": {"test": 17}}}
        workfiles = []
        for v in (2, 12, 14, None):
            path = self.root / f"workflow_v{v}.json"
            workfiles.append(SimpleNamespace(filepath=str(path), version=v))
            if v != 14:
                path.write_text(json.dumps(graph))
        self.host.list_workfiles = Mock(return_value=workfiles)
        self.host.open_latest()
        self.api.get_task_by_name.assert_called_once_with("Reel", "shot-id", "ai")
        self.host.session.call.assert_called_once_with("open", {"name": "workflow_v12", "graph": graph})
        self.host.session.call.return_value = {"nodes": []}
        new = self.root / "workflow_v15.json"
        self.host.save_workfile(str(new))
        self.assertEqual(self.session.read_graph(new), graph)
        with self.assertRaises(FileExistsError):
            self.host.save_workfile(str(new))
        with self.assertRaises(ValueError):
            self.host.set_current_context({"path": "/shots/sh020"}, {"name": "ai"})
        self.host.list_workfiles.return_value = []
        self.host.open_latest()
        self.host.session.call.assert_called_with("new")
        self.assertIsNone(self.host.current)

    def test_loader(self):
        ctx = {"representation": {"id": "r1", "files": [{"name": "p.1002.exr"}, {"name": "p.1001.exr"}]},
               "product": {"name": "plate"}}
        loader = import_module("ayon_spaces.plugins.load.load_media").LoadSpacesMedia()
        loader.filepath_from_context = lambda _: str(self.root / "p.####.exr")
        with self.assertRaises(FileNotFoundError):
            loader.load(ctx)
        for file in ctx["representation"]["files"]:
            (self.root / file["name"]).touch()
        loader.load(ctx)
        self.host.session.call.assert_called_once_with("load", {
            "path": str(self.root / "p.1001.exr"), "sequence": True, "name": "plate", "representation": "r1"})

    def test_publish_requires_review(self):
        stub("ayon_core.tools")
        stub("ayon_core.tools.publisher")
        publisher = Mock()
        stub("ayon_core.tools.publisher.window", PublisherWindow=publisher)
        confirm = Mock(Ok=1, Cancel=2)
        stub("qtpy", QtWidgets=SimpleNamespace(QMessageBox=confirm))
        image = self.root / "saved.png"
        image.touch()
        self.host.session.call.return_value = [str(image)]
        confirm.return_value.exec_.return_value = confirm.Cancel
        self.host.show_publish(False)
        publisher.assert_not_called()
        self.assertIsNone(self.host.publish_item)
        confirm.return_value.exec_.return_value = confirm.Ok
        self.host.show_publish(False)
        publisher.return_value.show.assert_called_once()
        self.assertEqual(self.host.publish_item, {"kind": "render", "files": [str(image)]})

    def test_publish_staging(self):
        creators = import_module("ayon_spaces.plugins.create.create_output")
        extractor = import_module("ayon_spaces.plugins.publish.extract_output").ExtractSpacesOutput()
        stage = self.root / "stage"
        stage.mkdir()
        extractor.staging_dir = lambda _: str(stage)
        for creator, filenames in [(creators.SpacesRender(), ["a.1001.png", "a.1002.png"]),
                                   (creators.SpacesWorkfile(), ["a.json"])]:
            files = [str(self.root / f) for f in filenames]
            for file in files:
                Path(file).write_bytes(b"test")
            self.host.publish_item = {"kind": creator.product_base_type, "files": files}
            creator.create_context = Mock()
            creator.create_context.get_current_folder_entity.return_value = {"path": "/shots/sh010"}
            creator.create_context.get_current_task_entity.return_value = {"name": "ai"}
            creator.get_product_name = Mock(return_value="outputMain")
            creator._create_instance = Mock()
            creator.create()
            data = creator._create_instance.call_args.args[1]
            self.assertEqual(data["task"], "ai")
            extractor.process(SimpleNamespace(data=data))
            self.assertEqual(data["representations"][0]["files"], filenames if len(files) > 1 else filenames[0])
            for name in filenames:
                self.assertEqual((stage / name).read_bytes(), b"test")
