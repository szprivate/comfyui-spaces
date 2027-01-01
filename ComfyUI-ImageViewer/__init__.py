# Old "BEPIC_*" environment variables count as their IMAGE_VIEWER_* names; first,
# since the modules below read them as they load.
from .src.legacy_names import adopt_old_env
adopt_old_env()

# ComfyUI's page fetches every .js file here at startup; a low open-file limit (macOS: 256) made some fail.
from .src.open_files import apply as _raise_open_files
_raise_open_files()

from .src.nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS
from .src.automation_inputs import INPUT_NODES
from .src import viewer_api  # register /imageviewer/* HTTP routes

from .src.worlds import nodes as world_nodes, server_routes as world_routes

NODE_CLASS_MAPPINGS.update(INPUT_NODES)
NODE_DISPLAY_NAME_MAPPINGS.update({key: f"Automation {cls.LABEL} Input" for key, cls in INPUT_NODES.items()})
NODE_CLASS_MAPPINGS.update(world_nodes.NODE_CLASS_MAPPINGS)
NODE_DISPLAY_NAME_MAPPINGS.update(world_nodes.NODE_DISPLAY_NAME_MAPPINGS)
world_routes.register()

WEB_DIRECTORY = "js"

__all__ = ['NODE_CLASS_MAPPINGS', 'NODE_DISPLAY_NAME_MAPPINGS', 'WEB_DIRECTORY']
