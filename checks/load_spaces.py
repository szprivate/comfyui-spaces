"""Run from a ComfyUI checkout with its Python environment and PYTHONPATH=."""
import asyncio
from pathlib import Path
import sys
from types import SimpleNamespace

import comfy.options
comfy.options.enable_args_parsing()
sys.argv[1:] = ["--cpu"]
import nodes
import server
from aiohttp import web

ROOT = Path(__file__).resolve().parents[1]


async def check():
    server.PromptServer.instance = SimpleNamespace(app=web.Application(), routes=web.RouteTableDef())
    before = set(nodes.NODE_CLASS_MAPPINGS)
    assert await nodes.load_custom_node(str(ROOT))
    added = set(nodes.NODE_CLASS_MAPPINGS) - before
    assert len(added) == 67, sorted(added)
    for label in ("Image", "Video", "Audio", "Mask"):
        cls = nodes.NODE_CLASS_MAPPINGS["SpacesAutomation" + label]
        assert cls.RETURN_TYPES[0] == label.upper()
        assert cls.INPUT_TYPES()["required"]["name"][1]["default"] == label
    assert {"SZColorTransform", "ImageViewerSend", "AgentYHook", "AgentYCondition", "AgentYEdit"} <= added
    assert nodes.NODE_DISPLAY_NAME_MAPPINGS["ImageViewerSend"] == "Spaces Save"
    assert not getattr(nodes.NODE_CLASS_MAPPINGS["ImageViewerSend"], "DEPRECATED", False)
    assert nodes.NODE_CLASS_MAPPINGS["SZImageSave"].DEPRECATED
    assert nodes.NODE_CLASS_MAPPINGS["SZImageSave"].RETURN_NAMES == ("path",)
    for directory, name in (("ComfyUI-ImageViewer", "imageViewer.js"),
                            ("agentY-comfyuiConnect", "agent_chat.js"),
                            ("ComfyUI-SZToolset", "szAnim.js")):
        assert any((Path(path) / name).is_file() and directory in Path(path).parts
                   for path in nodes.EXTENSION_WEB_DIRS.values()), name
    ps = server.PromptServer.instance
    ps.app.add_routes(ps.routes)
    paths = {route.resource.canonical for route in ps.app.router.routes()}
    for prefix in ("/agent/", "/imageviewer/", "/sztoolset/"):
        assert any(path.startswith(prefix) for path in paths), prefix
    tools = sys.modules[nodes.NODE_CLASS_MAPPINGS["SZColorTransform"].__module__]
    for key in tools.NODE_CLASS_MAPPINGS:
        assert nodes.NODE_DISPLAY_NAME_MAPPINGS[key].startswith("Spaces "), key
    assert nodes.NODE_DISPLAY_NAME_MAPPINGS["SZImageLoad"] == "Spaces Image Load (OIIO)"
    assert nodes.NODE_DISPLAY_NAME_MAPPINGS["get_path_ayon"] == "Spaces Get Path (AYON)"
    tools._sz_get_processor(tools._SZ_DEFAULT_CONFIG, tools._SZ_DEFAULT_INPUT,
                            tools._SZ_DEFAULT_OUTPUT, tools._SZ_DEFAULT_VIEW)
    print(len(added), "nodes loaded, three web roots and route groups, OCIO OK")


asyncio.run(check())
