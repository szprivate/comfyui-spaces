# ComfyUI Spaces v1.0.2

Linux and macOS now have an executable `install.sh`. It detects ComfyUI’s Python environment and installs the Viewer, SZToolset, sidebar and local Agent. The Agent uses a separate environment.

Stop ComfyUI and the Agent. For an existing Git checkout, run `git pull --ff-only` in the Spaces folder and then `./install.sh` on Linux or macOS, or `.\install.bat` on Windows.

For a new install, back up your profiles and move standalone extensions outside custom node search paths. With Git and Git LFS installed, run these commands from `ComfyUI/custom_nodes`.

### Linux and macOS

```sh
git clone https://github.com/szprivate/comfyui-spaces.git
./comfyui-spaces/install.sh
```

### Windows

```powershell
git clone https://github.com/szprivate/comfyui-spaces.git
.\comfyui-spaces\install.bat
```

Restart ComfyUI, reload the browser and open **Settings → Spaces**.

The shell installer was tested on Linux with an existing Agent environment. Native macOS testing is pending.

[Installation guide](https://github.com/szprivate/comfyui-spaces/blob/main/docs/install.md) · [Migration](https://github.com/szprivate/comfyui-spaces/blob/main/docs/migration.md)
