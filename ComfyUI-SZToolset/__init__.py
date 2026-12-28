from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS

# Registers the /sztoolset/system routes behind the canvas-menu actions. Imported
# for the side effect only -- it defines no nodes. It also has to run early, so
# it can copy the launcher's model-path configs before they are cleaned up.
from . import sz_system  # noqa: F401

WEB_DIRECTORY = "js"

__all__ = ['NODE_CLASS_MAPPINGS', 'NODE_DISPLAY_NAME_MAPPINGS', 'WEB_DIRECTORY']