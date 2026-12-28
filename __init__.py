"""ComfyUI Spaces entry point. Keep the original module names and workflow IDs."""
from importlib import import_module
from pathlib import Path

from nodes import EXTENSION_WEB_DIRS

_ROOT = Path(__file__).resolve().parent
_viewer = import_module(".ComfyUI-ImageViewer", __name__)
_tools = import_module(".ComfyUI-SZToolset", __name__)
_agent = import_module(".agentY-comfyuiConnect", __name__)

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}


def _register(key, cls, label):
    if key in NODE_CLASS_MAPPINGS:
        raise ValueError(f"Duplicate Spaces node ID: {key}")
    NODE_CLASS_MAPPINGS[key] = cls
    if label is not None:
        NODE_DISPLAY_NAME_MAPPINGS[key] = label


for _module in (_viewer, _tools):
    for _key, _cls in _module.NODE_CLASS_MAPPINGS.items():
        _register(_key, _cls, _module.NODE_DISPLAY_NAME_MAPPINGS.get(_key))

# ComfyUI skips comfy_entrypoint when the package exports legacy mappings.
# Match the V3 loader's schema initialization here for the connector nodes.
for _cls in _agent.agent_nodes():
    _schema = _cls.GET_SCHEMA()
    _register(_schema.node_id, _cls, _schema.display_name)

# Preserve the original URL depth for relative imports of ../../scripts/app.js.
WEB_DIRECTORY = "ComfyUI-ImageViewer/js"
for _name, _module in (("agentY-comfyuiConnect", _agent), ("ComfyUI-SZToolset", _tools)):
    EXTENSION_WEB_DIRS[_name] = str(_ROOT / _name / _module.WEB_DIRECTORY)

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
