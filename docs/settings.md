# Settings reference

In any Space, choose **Tools → Engine settings**. On Windows and Linux, press **Ctrl+,**. On macOS, press **Cmd+,** or use **Spaces → Engine settings** in the Mac menu bar. The browser extension opens its preferences in a separate window.

| Page | What you can change |
| --- | --- |
| Builds & engine | Choose or remove an installation, configure startup and folders, install the Agent and connect MCP clients. [Desktop setup](install.md#spaces-desktop) |
| Workspace | Adjust playback, files, appearance, canvas tools and individual spaces. |
| Agent | Manage models, API keys, MCP servers, memory and safety settings. |
| [Hotkeys](spaces/pages/hotkeys.md#rebinding) | Inspect and edit shortcuts for Spaces and ComfyUI on a visual keyboard. |

**Builds & engine** is available before launch in the desktop app. The other pages use the running workspace and its active ComfyUI profile. Launch a build first.

Select a category to see just its controls, or **All settings** to browse the page. **Find settings** searches across categories. Turn on **Show advanced settings** to include the less common controls.

![Workspace settings with Canvas tools selected](spaces/images/engine-workspace.png)

## Spaces Workspace

Changes apply immediately. **Show advanced settings** reveals less common options. A dot marks a changed preference. Use the reset arrow beside it to restore that preference’s default.

| Group | What to change |
| --- | --- |
| Folders the viewer may open | Allow a project directory in addition to ComfyUI input, output and temp. Add only the directory you need. [Access rules](spaces/pages/reference.md#folders) |
| Viewing and playback | Sequence frame rate defaults to 25 fps, loop mode to loop, comparison to vertical and History to 100 snapshots. Changing playback fps does not set the Spaces Save node’s export fps. |
| Canvas tools | Choose the [image and video drop nodes](tools.md#load-an-image-or-video). Both default to Spaces Image Load (OIIO). Toggle alignment, cutting links and multi-connect. Alignment defaults to 180 ms. Set it to 0 for instant placement. Bind gesture keys under **Engine settings → Hotkeys**. [Gesture guide](tools.md) |
| Where the viewer sits | Choose placement and how the viewer detaches. Advanced controls set dock dimensions. [Docking](spaces/pages/workspace.md) |
| File browser | Choose media types, sequence folding and start folder. A start folder must already be allowed. |
| Colours | Choose **Workspace skin → Slate** (default) or **Daylight** for light panels. Both keep the picture surround dark and use ComfyUI’s accent when available. Choose **Follow ComfyUI** to match its entire palette. **Everywhere** includes the Agent, menus and Groups panel. **On the Edit page** limits the palette to Edit. Expand **Each colour** for individual overrides. |
| Annotate | Set the drawing colour, stroke size and text size. |
| 3D space and previz | Set grid, material, background, frame rate, scene length and camera resolution. Render defaults apply to shots without saved choices. |
| Paint Generate workflows | Manage the workflow files offered for generation in [Paint](spaces/pages/paint.md). |
| Comp | Select an OCIO configuration and adjust the memory cache. This is separate from the individual [Spaces Color Transform](tools.md) node. |
| Experimental | Review the cost warning before enabling experimental Atlas camera movement. |

## Spaces Agent

Select **Save Agent settings** before closing Engine settings. Check the displayed host and path before editing. The application search uses group titles and labels. Enable advanced settings to include memory, files and logs.

| Task | Where to look |
| --- | --- |
| Check a previous conversation, project memory or spend | **Viewers**. Save pending changes before opening a separate viewer. |
| Add a provider | **Authentication**. Existing credentials appear masked. Keep keys out of workflow files and Git. |
| Choose a model by role | **Models**. Check image support before sending a picture. [Model selection](agent/workflows.md#choosing-models) |
| Keep work local or use cloud execution | [Execution modes](agent/execution_modes.md). Partner API nodes still contact providers in local mode. |
| Review generated outputs | [Quality checks](agent/workflows.md#checking-outputs-qa) |
| Set model prices or connect external tools | **Model pricing** and **MCP servers**. [MCP directions](mcp.md) |
| Update the bundled host | Use the [Spaces updater](install.md#update-or-recover). Standalone startup settings do not update this checkout. |

Save Agent settings and restart the host for model or MCP changes. If the host is offline, the connector can use the registered checkout’s environment to read and save its files. If loading fails, start the host and select **Retry**. Workspace preferences remain available.

## Where the values live

| Data | Location |
| --- | --- |
| Viewer preferences | ComfyUI settings mirrored to `~/.comfyui_image_viewer/settings.json` or `IMAGE_VIEWER_SETTINGS` |
| Folder permissions | `~/.comfyui_image_viewer/roots.txt`, `IMAGE_VIEWER_ROOTS_FILE` or `IMAGE_VIEWER_ROOTS` |
| Canvas gestures | ComfyUI user settings under `sztoolset.CanvasTools.*` |
| Agent defaults and overrides | `agentY/config/settings.default.toml` and `agentY/config/settings.local.json` |
| Credentials, pricing and MCP | `agentY/.env`, `agentY/config/pricing.json` and `agentY/config/mcp.local.json` (defaults in `mcp.json`) |
