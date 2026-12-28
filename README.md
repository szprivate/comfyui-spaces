# ComfyUI Spaces

Compare renders, paint over a frame, cut a sequence or build a 3D scene inside ComfyUI. Spaces combines the creative workspace, SZ canvas tools and an optional Agent in one custom node package.

[Documentation](docs/index.md) · [Install](docs/install.md) · [Migrate](docs/migration.md) · [Settings](docs/settings.md) · [Troubleshooting](docs/troubleshooting.md)

![Viewer with grouped render history and the file browser](docs/spaces/images/viewer.jpg)

## Start here

[**Download v1.0.0 with colour tables**](https://media.githubusercontent.com/media/szprivate/comfyui-spaces/release-assets/comfyui-spaces-1.0.0.zip) · [Release notes](RELEASE.md). If you already use Image Viewer, Worlds, SZToolset or agentY Connect, [back up your data and check for duplicate installations](docs/migration.md) first.

Place the whole checkout in `ComfyUI/custom_nodes/comfyui-spaces`. From the Spaces root, use ComfyUI’s Python to run one of these commands.

| Goal | Command |
| --- | --- |
| Install the workspace, nodes, canvas tools and sidebar | `python install.py install` |
| Include the Agent host in a separate environment | `python install.py install --agent` |
| Verify the base installation | `python install.py check` |
| Verify the Agent too | `python install.py check --agent` |
| Update from a configured Git upstream | `python install.py update` |

Restart ComfyUI, reload the browser and open **Toggle ComfyUI Spaces**. Try [comparing two images](docs/first-run.md) without a model or API key. Open **Settings → Spaces** to change defaults.

## Explore

- **[Creative spaces](docs/spaces/index.md)** covers Viewer, Edit, Paint, Comp, 3D, Worlds and Motion.
- **[Canvas tools](docs/tools.md)** covers gestures, the Groups panel and 26 SZ nodes. [Example workflows](ComfyUI-SZToolset/example_workflows) are included.
- **[Agent](docs/agent/using-agentY.md)** covers chat, canvas hooks and reviews. Start the optional host with `bash agentY/run_agent.sh` or `.\agentY\run_agent.ps1`. Provider charges depend on your chosen backend.
- **[Integrations](docs/integrations.md)** covers MCP, Slack, render farms and external services.

For the searchable documentation site and test commands, see [Developer checks](docs/integration.md).

## Licensing

ComfyUI Spaces and all first-party components use the [MIT License](LICENSE),
including the [Viewer](ComfyUI-ImageViewer/LICENSE), [SZToolset](ComfyUI-SZToolset/LICENSE),
[Agent](agentY/LICENSE), [core](agentY-core/LICENSE), [connector](agentY-comfyuiConnect/LICENSE)
and [MCP](agentY-mcp/LICENSE). Third-party libraries and assets retain their own licences.
