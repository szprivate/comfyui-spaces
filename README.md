<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logos/spaces-white.svg">
  <img src="docs/logos/spaces.svg" width="92" alt="ComfyUI Spaces">
</picture>

# ComfyUI Spaces

ComfyUI Spaces is an AI production studio inside ComfyUI. It combines a 3D application, a camera tracker, a non-linear video editor, a 2D retouching tool and a node-based compositor. The built-in ComfyUI Agent can use any OpenAI-compatible LLM endpoint.

[Install](docs/install.md) · [First workflow](docs/first-run.md) · [Tour the spaces](docs/spaces/index.md) · [Documentation](docs/index.md)

![Viewer with grouped render history and the file browser](docs/spaces/images/viewer.jpg)

## Install

Stop ComfyUI. With Git and Git LFS installed, open a terminal in `ComfyUI/custom_nodes`.

```sh
git clone --branch standalone https://github.com/szprivate/comfyui-spaces.git
cd comfyui-spaces
```

Run `.\install.bat` on Windows or `./install.sh` on Linux and macOS. Press Enter to skip either the API key or MCP tools menu. See [installation options](docs/install.md) for a custom Python environment or an install without the local Agent.

**Spaces Desktop preview** requires Node.js 22.12 or newer and npm. Run `start_spaces.bat` on Windows or `./start_spaces.sh` on Linux and macOS. Spaces starts ComfyUI or connects to an existing server. Open **ComfyUI Graph** on the left rail. Drag any panel header onto another screen or choose **••• → Move to new window**. See [desktop setup](docs/install.md#spaces-desktop).

**Browser mode** remains available. Restart ComfyUI, reload the browser and click **Spaces**. Start by [comparing two images](docs/first-run.md). You won’t need a model or API key.

## Choose a task

| Goal | Guide |
| --- | --- |
| Review renders and mark up a frame | [Viewer](docs/spaces/pages/viewer.md) |
| Retouch a still or generate a fill | [Paint](docs/spaces/pages/paint.md) |
| Cut footage and mix sound | [Edit](docs/spaces/pages/edit.md) |
| Animate titles and graphics | [Motion](docs/spaces/pages/motion.md) |
| Build, light and render a scene | [3D](docs/spaces/pages/3d.md) |
| Reconstruct a camera move from footage | [Matchmove](docs/spaces/pages/matchmove.md) |
| Combine footage, masks and effects | [Comp](docs/spaces/pages/comp.md) |
| Explore a scene and pin feedback | [Worlds](docs/spaces/pages/worlds/USAGE.md) |
| Check GPU costs and render remotely | [Farm](docs/agent/setup/farm.md) |
| Configure a model and work with the canvas | [Agent](docs/agent/using-agentY.md) |

## Licensing

Copyright (c) 2026 SebastianZilius

ComfyUI Spaces and its first-party components use the [GNU General Public License version 3 only](LICENSE) (`GPL-3.0-only`),
including the [Viewer](ComfyUI-ImageViewer/LICENSE), [SZToolset](ComfyUI-SZToolset/LICENSE),
[Agent](agentY/LICENSE), [core](agentY-core/LICENSE), [connector](agentY-comfyuiConnect/LICENSE)
and [MCP](agentY-mcp/LICENSE). The [desktop launcher](desktop) and motion graphics renderer use the same licence.

Third-party code and assets retain their own terms. The [ComfyUI backend](https://github.com/Comfy-Org/ComfyUI/blob/master/LICENSE) and [frontend](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/LICENSE) are separate dependencies. The bundled [official workflows and blueprints](https://github.com/Comfy-Org/workflow_templates) and their upstream content in customised workflows retain [Comfy Org’s MIT licence](agentY-core/comfyui_workflow_templates_official/LICENSE).
