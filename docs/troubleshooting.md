# Troubleshooting

Run checks from the Spaces root with ComfyUI’s Python. Start with `python install.py check`. Add `--agent` only if you installed the local host.

| Symptom | First check |
| --- | --- |
| Missing node or sidebar | Check the first import error in the ComfyUI console. Confirm that the root `__init__.py` is directly inside `custom_nodes/comfyui-spaces`. Restart ComfyUI, then reload the browser. |
| Duplicate routes or node IDs | Check all custom node search paths for old or renamed packs. Follow [Load one copy](migration.md#2-load-one-copy). |
| Colour table unavailable | From the root of a trusted clone with Git LFS installed, rerun `python install.py install`. A pointer-only archive needs a complete checkout. Inspect modified tables before restoring them. |
| No remote tracking branch | For a ZIP installation, use a fresh release archive. Do not point the updater at an individual component repository. |
| Update stopped on local changes | Review `git status` and preserve local configuration privately. Resolve changes before retrying. [Recovery](install.md#update-or-recover) |
| Agent offline | Start the host from the Spaces root. Check its reported URL and port against the one in Agent settings. Typical ports are 5000 and 5001 on macOS. Select **Retry**. |
| Wrong Agent data | Check `AGENTY_ROOT`, the recorded host path and any browser backend override. Stop other hosts before editing settings. |
| A folder is inaccessible | Check **Folders the viewer may open**. A start folder grants no access. Studio restrictions can prevent editing. [Folder rules](spaces/pages/reference.md#folders) |
| Queue succeeds but no picture appears | Confirm the Send node received an image and inspect its History group. Try the [two-image check](first-run.md). |
| An export fails | Check the output path and available space. Video encoding may require `imageio-ffmpeg`. [Viewer reference](spaces/pages/reference.md#python-packages) |

For a support report, include the Spaces revision from `git rev-parse --short HEAD`, OS, ComfyUI version, failed step and first relevant error. Remove credentials, tokens, private paths and conversation contents.
