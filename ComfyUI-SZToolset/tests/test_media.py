"""Run with ComfyUI on PYTHONPATH and ffmpeg on PATH."""
import importlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace, ModuleType
import unittest

from aiohttp import web
from PIL import Image, PngImagePlugin


class MediaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.root = Path(tmp.name)
        cls.clip = cls.root / "example.mov"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                        "testsrc2=size=64x32:rate=12:duration=1", "-f", "lavfi", "-i",
                        "sine=frequency=440:sample_rate=48000:duration=1",
                        "-c:v", "mpeg4", "-c:a", "pcm_s16le", "-metadata", "title=Camera A", str(cls.clip)], check=True)
        for i in range(3):
            Image.new("RGBA", (16, 8), (i * 80, 20, 0, 128)).save(cls.root / f"a.{i:04}.png")
        package = ModuleType("sz_test")
        package.__path__ = [str(Path(__file__).resolve().parents[1])]
        server = SimpleNamespace(PromptServer=SimpleNamespace(instance=SimpleNamespace(routes=web.RouteTableDef())))
        stubs = {"sz_test": package, "server": server,
                 "folder_paths": SimpleNamespace(get_input_directory=lambda: str(cls.root))}
        previous = {key: sys.modules.get(key) for key in stubs}
        try:
            sys.modules.update(stubs)
            cls.mod = importlib.import_module("sz_test.nodes")
        finally:
            for key, module in previous.items():
                if module is None:
                    sys.modules.pop(key, None)
                else:
                    sys.modules[key] = module
        cls.node = cls.mod.SZImageLoad()

    def test_retired_writer_still_saves_and_returns_a_path(self):
        writer = self.mod.NODE_CLASS_MAPPINGS["SZImageSave"]
        self.assertTrue(writer.DEPRECATED)
        prefix = self.root / "legacy"
        path, = writer().save(self.mod.torch.zeros((1, 8, 16, 3)), str(prefix),
                              "png", "uint8", 1001, 4, False, auto_version=False)
        self.assertEqual(Path(path), prefix.with_suffix(".png"))
        with Image.open(path) as result:
            self.assertEqual(result.size, (16, 8))

    def test_video_audio_and_info(self):
        video, mask, n, fps, audio, info, latent, text, image = self.node.load(
            "example.mov", False, custom_width=32, skip_first_frames=2,
            select_every_nth=2, frame_load_cap=3, force_rate=10)
        components = video.get_components()
        self.assertIs(components.images, image)
        self.assertIs(components.audio, audio)
        self.assertEqual(components.frame_rate, fps)
        self.assertEqual((n, fps, tuple(image.shape), tuple(mask.shape)), (3, 5, (3,16,32,3), (3,16,32)))
        self.assertEqual(info["source_frame_count"], 12)
        self.assertEqual(info["source_width"], 64)
        self.assertEqual(info["loaded_duration"], 0.6)
        self.assertEqual(audio["waveform"].shape, (1,1,28800))
        self.assertIsNone(latent)
        meta = json.loads(text)
        self.assertEqual(meta["tags"]["title"], "Camera A")
        self.assertEqual(meta["codec"], "mpeg4")
        self.assertEqual(meta["loaded"]["frame_count"], 3)
        self.assertEqual(meta["audio"]["sample_rate"], 48000)

    def test_metadata_string_preserves_png_text_and_socket_order(self):
        tags = PngImagePlugin.PngInfo()
        tags.add_text("prompt", '{"seed": 123}')
        tags.add_itxt("title", "Café 🌸")
        Image.new("RGB", (20, 10)).save(self.root / "art.png", pnginfo=tags)
        result = self.node.load("art.png", custom_width=10)
        self.assertEqual(self.node.RETURN_NAMES[5:], ("video_info", "latent", "metadata", "frames"))
        self.assertEqual(self.node.RETURN_TYPES[7], "STRING")
        meta = json.loads(result[7])
        self.assertEqual(meta["source"], {"width": 20, "height": 10})
        self.assertEqual(meta["loaded"], {"width": 10, "height": 5})
        self.assertEqual(meta["tags"]["prompt"], '{"seed": 123}')
        self.assertIn("Café 🌸", meta["tags"].values())  # OIIO maps title to DocumentName.
        self.assertEqual(meta["format"], "png")

    def test_sequence_and_still(self):
        result = self.node.load("a.0000.png", True, 1, 2, 25.0)
        self.assertIs(result[0], result[8])
        self.assertEqual(result[2:4], (2, 25.0))
        self.assertEqual(json.loads(result[7])["first_frame"], "a.0001.png")
        single = self.node.load("a.0000.png", False, custom_height=4,
                                mask_mode="Inverted alpha (VHS)", vae=SimpleNamespace(encode=lambda x: x))
        self.assertIs(single[0], single[8])
        self.assertEqual(tuple(single[6]["samples"].shape), (1,4,8,3))
        self.assertAlmostEqual(single[1].mean().item(), 127/255, places=5)

    def test_preview_in_browser_image_format(self):
        for name, seq, expected in [("example.mov", False, 4), ("a.0000.png", True, 3), ("a.0000.png", False, 1)]:
            mime, data = self.mod._sz_render_preview_bytes(name, seq, 24, -1, -1, {"frame_load_cap": 4})
            self.assertEqual(mime, "image/png")
            with Image.open(io.BytesIO(data)) as decoded:
                self.assertEqual(decoded.n_frames, expected)
                decoded.seek(expected - 1)
                decoded.load()


if __name__ == "__main__":
    unittest.main()
