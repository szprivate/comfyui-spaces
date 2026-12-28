# ComfyUI Spaces v1.0.1

Windows setup now installs the complete suite from a Git clone, including an isolated local Agent. Git for Windows with Git LFS is required. No manual ZIP download is needed.

Stop ComfyUI, back up your profiles and move standalone ImageViewer, SZToolset, agentY-comfyuiConnect and bEpicWorlds outside custom node search paths. From `ComfyUI/custom_nodes` run

```powershell
git clone https://github.com/szprivate/comfyui-spaces.git
.\comfyui-spaces\install.bat
```

You can also double-click **install.bat** in the cloned folder. Restart ComfyUI and reload the browser. Open **Settings → Spaces**.

For an existing Git clone, stop ComfyUI and the Agent, run `git pull --ff-only` inside the clone and run `.\install.bat`. For a previous ZIP installation, move the old folder outside `custom_nodes` first and keep it for your settings. Automatic profile migration is not included.

[Installation guide](https://github.com/szprivate/comfyui-spaces/blob/main/docs/install.md) · [Migration](https://github.com/szprivate/comfyui-spaces/blob/main/docs/migration.md)
