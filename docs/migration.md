# Move from standalone extensions

Spaces keeps existing node IDs and preference keys. Installation does **not** copy profiles, uninstall extensions or transfer Agent history. Test the switch with copies before changing your working installation.

## 1. Back up the current setup

Stop ComfyUI, the Agent and any MCP processes writing to the same files. Record the old revisions, paths and Python environments. Store private backups outside Git and outside the scanned custom node folders.

| Source | Preserve |
| --- | --- |
| ComfyUI | User directory, saved workflows, project files and any custom input and output paths. Include the browser profile for browser-local layout state. |
| Image Viewer | The whole `~/.comfyui_image_viewer/` directory, including roots and Paint workflows. If environment variables redirect settings or roots, back up those targets as well. |
| Worlds | Saved worlds under the configured output directory, usually `output/worlds/`. |
| SZToolset | Workflow templates, custom OCIO files and ComfyUI user settings. |
| Agent | Private copy of the old host directory including hidden files, `config/`, `memory/`, local skills and output. Back up external project memory and configured data stores separately. Treat backups as sensitive. |

A test checkout under the same OS user can share Viewer preferences with the original. For a fully isolated trial use a separate OS profile and copied project data.

## 2. Load one copy

1. Use a separate ComfyUI instance or move **ComfyUI-ImageViewer**, **ComfyUI-SZToolset**, **agentY-comfyuiConnect** and **ComfyUI-bEpicWorlds** outside every active custom node search path. Keep the original folders for rollback. Renaming a folder inside a search path can still leave it loadable.
2. Place the single Spaces checkout under `custom_nodes/comfyui-spaces`. Leave all six component folders inside it.
3. Follow [installation](install.md) and run `python install.py check`. Start ComfyUI and reload the browser.

## 3. Choose the Agent host

**Reuse the old host** if you want to test the workspace without moving Agent data. Run only the existing host, verify the host and port under **Settings → Spaces → Agent**, and avoid saving changes during the trial.

**Move to the bundled host** by running `python install.py install --agent` with ComfyUI’s Python. With both hosts stopped, copy your private `.env` and `config/settings.local.json` to their corresponding locations under `agentY/`. Review absolute paths, provider endpoints and project directories. Merge local MCP and pricing changes with the new files. Keep the new defaults, environment and source code.

For a matching Agent version, test a **copy** of the whole stopped host’s `memory/` directory, including SQLite sidecar files. For different versions, keep the old host available until compatibility is verified. Do not copy the old virtual environment, host registration or session token. Check `AGENTY_ROOT` and the connector’s recorded host if the sidebar still selects the old checkout.

## 4. Verify before switching over

- Open a copy of a known workflow. Check that Viewer, SZ and Agent nodes resolve and connections are intact.
- Run the [two-image comparison](first-run.md). Confirm allowed folders, colours, a canvas gesture and an OCIO transform.
- If using the Agent, run `python install.py check --agent`. Verify the displayed host, a previous conversation and project memory. Avoid running two hosts against one database.
- Restart once and confirm that preferences and saved projects reopen.

## Roll back

Stop the new services. Move Spaces outside the search path and restore the old folders and launcher configuration. Restore backed-up profiles if they changed. If dependencies changed, use your original Python environment or restore it from its backup. Start only the previous services and reopen a saved workflow copy. Keep new outputs separate until you have reconciled them.
