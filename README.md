<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logos/spaces-white.svg">
  <img src="docs/logos/spaces.svg" width="92" alt="Spaces">
</picture>

# Spaces

Spaces is an AI production studio for ComfyUI. It combines a 3D application, a camera tracker, a non-linear video editor, a 2D retouching tool and a node-based compositor. The built-in ComfyUI Agent can use any OpenAI-compatible LLM endpoint.

[Install](docs/install.md) · [AYON Launcher](docs/ayon.md) · [First workflow](docs/first-run.md) · [Tour the spaces](docs/spaces/index.md) · [Documentation](docs/index.md)

![Viewer with grouped render history and the file browser](docs/spaces/images/viewer.jpg)

## Install

**Spaces Desktop** can install ComfyUI for you or use a build you already have. For [browser mode](docs/install.md#browser-extension), follow the extension instructions instead.

### 1. Get Spaces

Install [Git](https://git-scm.com/downloads) and [Git LFS](https://git-lfs.com/). Open Terminal or PowerShell in a writable folder **outside ComfyUI** and run

```sh
git lfs install
git clone --branch standalone https://github.com/szprivate/comfyui-spaces.git
cd comfyui-spaces
```

### 2. Open the installer

| Platform | First run | Launch later |
| --- | --- | --- |
| macOS | Double-click **install.command** or run `./install.command` | **Spaces** in Applications |
| Windows | Double-click **install.bat** or run `.\install.bat` | **Spaces** in the Start menu |
| Linux | `./install.sh` | **Spaces** in the applications menu |

Keep the terminal open while setup downloads Electron and, if needed, a private copy of Node.js. Setup automatically selects detected [Codex, Claude Code and Claude Desktop clients](docs/install.md#connect-mcp-clients) for Spaces MCP. Review the selection and click **Install Spaces**, then **Continue in Spaces**. The app installs for your account and opens the build chooser. Keep the checkout for updates.

### 3. Choose a ComfyUI build

- **New installation** — Choose a folder and [processing hardware](docs/install.md#install-a-new-build). Click **Install build**. Setup installs the latest stable ComfyUI with Manager enabled. Models are separate.
- **Existing installation** — Click **Use existing build** and select its card. If it’s missing, choose **Scan folder…** and select the folder containing `main.py`.

### 4. Set up the Agent

The optional setup page offers **API keys**, **MCP servers** and **Options** for execution, memory and extra tools. Choose **Install Agent** and follow the progress bar, or **Skip and launch**. Reopen setup from **Spaces → Engine settings → Builds & engine → Build settings → Set up Agent…**.

Once a build is running, open [Engine settings](docs/settings.md) with **Cmd+,** or **Ctrl+,** to adjust your workspace, configure the Agent or [edit keyboard shortcuts](docs/spaces/pages/hotkeys.md#rebinding) for Spaces and ComfyUI.

[Ask the Agent about Spaces](docs/agent/using-agentY.md#ask-about-spaces) in plain language, or type `/docs camera tracking` to search the installed manual without a model call. The [field guide](docs/field-guide.md) walks through common tasks across spaces.

Use **ComfyUI Graph** below the Viewer to [compare two images](docs/first-run.md). You can do this without a model or API key.

[Installer screenshots and troubleshooting](docs/install.md#spaces-desktop) · [Set up the Agent](docs/install.md#desktop-agent) · [Update Spaces](docs/install.md#update-spaces-desktop)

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
including the [Viewer](ComfyUI-ImageViewer/LICENSE), [Spaces Tools](ComfyUI-SZToolset/LICENSE),
[Agent](agentY/LICENSE), [core](agentY-core/LICENSE), [connector](agentY-comfyuiConnect/LICENSE)
and [MCP](agentY-mcp/LICENSE). The [desktop launcher](desktop) and motion graphics renderer use the same licence.

Third-party code and assets retain their own terms. The [ComfyUI backend](https://github.com/Comfy-Org/ComfyUI/blob/master/LICENSE) and [frontend](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/LICENSE) are separate dependencies. The bundled [official workflows and blueprints](https://github.com/Comfy-Org/workflow_templates) and their upstream content in customised workflows retain [Comfy Org’s MIT licence](agentY-core/comfyui_workflow_templates_official/LICENSE).

### Clean-room implementations

Every Space is a clean-room implementation. We developed the tools independently from observable behaviour, published research and public specifications. This statement covers our own code. Third-party libraries, workflows and assets retain their own licences and credits.

The [3D Space](docs/spaces/pages/3d.md) uses [Three.js](https://threejs.org/) for its scene and interactive viewport. Its optional **Path traced** mode uses Garrett Johnson’s [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) with [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) for viewport previews and final renders.

All three libraries use the MIT licence. See the bundled notices for [Three.js](ComfyUI-ImageViewer/vendor/three/LICENSE), [three-gpu-pathtracer](ComfyUI-ImageViewer/vendor/three/LICENSE.pathtracer) and [three-mesh-bvh](ComfyUI-ImageViewer/vendor/three/LICENSE.bvh).

#### Paint clean-room implementation

Paint is a clean-room implementation. It contains no source code, binaries, brushes, presets, icons or other assets from Adobe products, and no code taken from other image editors. Its tools are written from how they behave and from publicly available sources, such as published research papers (for example "Poisson Image Editing", Pérez et al., 2003) and Adobe's publicly published Photoshop file-format specification for reading and writing `.psd` files. Reading `.abr` brush files only reads the brush shapes stored in files you provide yourself. No Adobe brushes ship with this project.

[Trademarks, independence and workflow credits](ComfyUI-ImageViewer/README.md#trademarks-and-independence)
