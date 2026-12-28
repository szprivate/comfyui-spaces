# ComfyUI Spaces v1.0.0

First unified distribution of the Viewer, Agent, connector, core, MCP and SZToolset. Includes the unified settings page, shared colours, workspace and canvas tools, installer and 92 OCIO tables. The base install and ComfyUI loader passed on Linux. Full GPU inference and Windows and macOS installations remain unverified.

## Install the release ZIP

1. Stop ComfyUI. Back up profiles and move standalone ImageViewer, SZToolset, agentY-comfyuiConnect and bEpicWorlds outside custom node search paths. See [migration](docs/migration.md).
2. Extract **comfyui-spaces-1.0.0.zip** into ComfyUI's `custom_nodes`. Verify that `custom_nodes/comfyui-spaces/__init__.py` exists.
3. From the extracted folder use ComfyUI's Python to run `python install.py install`, or `python install.py install --agent` for a local Agent. On Windows portable substitute `..\..\..\python_embeded\python.exe` for `python`.
4. Restart ComfyUI and reload the browser. Open **Settings → Spaces** and try the [two-image comparison](docs/first-run.md). No model download is needed for that exercise.

Use the named release ZIP for full LFS assets. Automatic source archives may contain only pointers. Git updates require a configured upstream. For ZIP upgrades back up local data and extract into a fresh folder. The installer does not migrate previous profiles. See [component licensing](README.md#licensing).
