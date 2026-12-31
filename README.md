<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logos/spaces-white.svg">
  <img src="docs/logos/spaces.svg" width="92" alt="Spaces">
</picture>

# Spaces

Spaces is an AI production studio for ComfyUI. It combines a 3D application, a camera tracker, a non-linear video editor, a 2D retouching tool and a node-based compositor. The built-in ComfyUI Agent can use any OpenAI-compatible LLM endpoint.

[Install](docs/install.md) · [First workflow](docs/first-run.md) · [Tour the spaces](docs/spaces/index.md) · [Documentation](docs/index.md)

![Viewer with grouped render history and the file browser](docs/spaces/images/viewer.jpg)

## Install

For **Spaces Desktop**, install Git with Git LFS. Clone Spaces into its own folder outside ComfyUI.

```sh
git clone --branch standalone https://github.com/szprivate/comfyui-spaces.git
cd comfyui-spaces
```

Open **install.bat** on Windows, **install.command** on macOS, or run `./install.sh` on Linux. Setup installs a private Node.js runtime if needed. Choose **Install build** for the latest stable ComfyUI with Manager, or **Use existing build**. No virtual environment activation is needed. Launch again with `start_spaces.bat` or `./start_spaces.sh`.

Open **ComfyUI Graph** on the left rail. Drag any panel header onto another screen or choose **••• → Move to new window**. See [desktop setup](docs/install.md#spaces-desktop) to add a build, configure the Agent or share folders.

For **browser mode**, [install the extension](docs/install.md#browser-extension) in `ComfyUI/custom_nodes`, restart ComfyUI and click **Spaces**. Start by [comparing two images](docs/first-run.md).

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

Spaces is an independent project. ComfyUI is a trademark of Comfy Org. Comfy Org does not sponsor or endorse Spaces.

Copyright (c) 2026 SebastianZilius

Spaces and its first-party components use the [GNU General Public License version 3 only](LICENSE) (`GPL-3.0-only`),
including the [Viewer](ComfyUI-ImageViewer/LICENSE), [SZToolset](ComfyUI-SZToolset/LICENSE),
[Agent](agentY/LICENSE), [core](agentY-core/LICENSE), [connector](agentY-comfyuiConnect/LICENSE)
and [MCP](agentY-mcp/LICENSE). The [desktop launcher](desktop) and motion graphics renderer use the same licence.

Third-party code and assets retain their own terms. The [ComfyUI backend](https://github.com/Comfy-Org/ComfyUI/blob/master/LICENSE) and [frontend](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/LICENSE) are separate dependencies. The bundled [official workflows and blueprints](https://github.com/Comfy-Org/workflow_templates) and their upstream content in customised workflows retain [Comfy Org’s MIT licence](agentY-core/comfyui_workflow_templates_official/LICENSE).
