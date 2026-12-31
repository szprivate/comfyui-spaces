# Install Spaces

Choose **Spaces Desktop** for a separate app window or [install the extension](#browser-extension) to launch Spaces from ComfyUI in a browser.

## Spaces Desktop

Install Git with Git LFS. You can start with an existing ComfyUI installation or create one during setup. Open a terminal in a folder outside ComfyUI and run

```sh
git clone --branch standalone https://github.com/szprivate/comfyui-spaces.git
cd comfyui-spaces
```

| Platform | Install and scan | Launch later |
| --- | --- | --- |
| Windows | `.\install.bat` | `.\start_spaces.bat` |
| macOS | Double-click **install.command** | `./start_spaces.sh` |
| Linux | `./install.sh` | `./start_spaces.sh` |

Setup reuses Node.js 22.12 or newer with npm when available. Otherwise it downloads a verified private copy of Node.js 24 into `.spaces-tools`. It also downloads Electron and registers local ComfyUI builds. The desktop scripts need a writable checkout and internet access during setup.

![Spaces installer with a destination folder and hardware selection](spaces/images/desktop-setup.png)

### Install a new build

1. Choose a parent folder. Setup creates a unique subfolder for each build. Allow several GB of space, plus room for your models.
2. Select your hardware. Choose Metal on Apple silicon, CUDA for supported NVIDIA drivers, ROCm for supported AMD GPUs on Linux, or CPU for basic testing. Install GPU drivers separately.
3. Click **Install build**. Spaces checks the [latest stable ComfyUI release](https://github.com/Comfy-Org/ComfyUI/releases/latest), downloads it with Git, and uses a verified copy of uv to set up Python 3.12. It installs PyTorch, ComfyUI, the release’s [Manager requirements](https://github.com/Comfy-Org/ComfyUI/blob/master/manager_requirements.txt) and Spaces dependencies.
4. Click **Launch Spaces**. Manager starts with the build. Add models separately. You can create another build later with **Install new build…**.

**Open log** shows package installation details. Cancelling leaves the incomplete folder shown in the message. You can delete that folder before retrying. Incomplete builds stay out of the chooser.

### Use an existing build

Click **Use existing build**, then choose a card. Only launch builds you trust. Spaces runs that build’s Python directly and prompts before installing missing packages into its environment. It loads the Spaces checkout through a private search path for that process. Keep the checkout in place. You can leave the build’s `custom_nodes` folder untouched.

![Spaces Desktop showing two detected builds, Rescan and Scan folder](spaces/images/desktop-builds.png)

### Switch installations

- Each card represents one installation. Click **⋯** to edit its Python, folders, address and arguments. Open **Spaces → Choose ComfyUI installation…** to switch while working. Save your work and finish jobs before **Save and restart** stops the current local engine.
- **Rescan** checks common locations, including ComfyUI folders under your home directory and ComfyUI Desktop’s configured location. **Scan folder…** searches a selected build or a folder of builds up to four levels deep. Saved settings are preserved.
- **Add build** lets you specify an existing folder containing `main.py` or a trusted server address. If Python was missed, enter the path to its executable in **Engine settings**. Extra arguments use a JSON list such as `["--lowvram"]`.
- If a server is already using the selected port, stop it or choose another port. To reuse a running server, enable **Connect to an existing server**. A separately started or remote server must already have the [Spaces extension](#browser-extension) installed.
- For the Agent, choose **⋯ → Set up the standalone Agent environment** before starting the build. Configure API keys and MCP tools in **Settings → Spaces Agent**. Windows and macOS can start the local Agent automatically. On Linux, run `./agentY/run_agent.sh` separately.

### Sign in

ComfyUI Cloud and extensions can open HTTPS sign-in windows in Spaces Desktop and return to a local callback. Agent MCP’s **Authorize…** opens the default browser on the Agent host. Finish signing in there and return to Spaces.

### ComfyUI folders

Open **Spaces → Engine settings** and scroll to **ComfyUI folders**. Use **Browse** or enter the absolute path of an existing folder. **User** stores ComfyUI profiles, settings and workflows. Choose the **parent** of `default`. For example, if your History is in `shared/user_dir/default/imageviewer`, select `shared/user_dir`. Check the History path shown below the field or click **Use parent folder** to correct it. **Input** holds source files. **Output** receives generated files. Leave a field blank to use ComfyUI’s defaults or an existing command-line override. Remove duplicate folder flags from **Extra arguments** before setting a path here.

Choose **Save and connect**. The folders take effect the next time Spaces starts ComfyUI locally. If the server is already running, finish any active jobs, stop that server and reopen Spaces. Existing files stay where they are. Remote servers use their own folders.

### Troubleshooting

If **ComfyUI Graph** is missing, try **Reload without cache**, check the build address and choose **Open engine log**. Stop any separately started ComfyUI server before launching a local build. If the log reports a duplicate Spaces extension, disable the other copy before starting that build. Update from the Spaces checkout with `git pull --ff-only` and restart the app.

[Work with the graph and extra windows](spaces/pages/workspace.md#desktop-windows)

## Browser extension

Use the following steps for a separately started ComfyUI server. The same installer scripts switch to extension setup when the checkout is directly inside `custom_nodes`.

## Windows quick start

Stop ComfyUI. Open PowerShell or Command Prompt in `ComfyUI/custom_nodes`.
Use Git for Windows with Git LFS enabled. Run

```powershell
git clone --branch standalone https://github.com/szprivate/comfyui-spaces.git
.\comfyui-spaces\install.bat
```

Or double-click **install.bat** in the clone. This installs the complete suite,
including the local Agent and its machine learning dependencies. If uv is missing,
setup uses pip to install it in `.spaces-tools` inside the clone. uv can download
Python 3.12 for the Agent. Keep the console open until setup finishes.
Restart ComfyUI, reload the browser and open **Settings → Spaces Workspace** or **Settings → Spaces Agent**.

The batch file looks for ComfyUI’s `.venv`, `venv`, the Windows portable
`python_embeded` folder, then an active virtual environment or Conda environment.
For another layout, set the interpreter explicitly in PowerShell before running it.

```powershell
$env:COMFYUI_PYTHON = 'D:\My ComfyUI\env\Scripts\python.exe'
.\comfyui-spaces\install.bat
```

To update, stop ComfyUI and the Agent and run `git pull --ff-only` from the
clone followed by `.\install.bat`. Rerunning the batch file reuses the Agent
environment. For a smaller install without a local Agent, use the Python commands below.

## Linux and macOS

Stop ComfyUI. With Git and Git LFS installed, run these commands from
`ComfyUI/custom_nodes`.

```sh
git clone --branch standalone https://github.com/szprivate/comfyui-spaces.git
./comfyui-spaces/install.sh
```

The script installs the full suite, including the isolated local Agent. It checks
ComfyUI’s `.venv` and `venv` directories, then the active virtual environment
and Conda environment. If none is available, setup stops before installing
packages. For a custom layout, give the script the path to ComfyUI’s Python.

```sh
COMFYUI_PYTHON="/path/to/your/env/bin/python" ./comfyui-spaces/install.sh
```

Restart ComfyUI, reload the browser and open **Settings → Spaces Workspace** or **Settings → Spaces Agent**.
To update, stop ComfyUI and the Agent. Inside the clone, run
`git pull --ff-only` followed by `./install.sh`. For a smaller install
without a local Agent, use the Python commands below.

## API keys and MCP tools

Both browser extension installers offer two optional menus in an interactive terminal after the
Agent installs. Enter one or more numbers separated by commas, or press Enter
to skip a menu. Rerun the launcher to add more tools or keys later.

- **API keys** are hidden while you type. Existing values are kept. New keys
  are stored in plain text in the Git-ignored `agentY/.env`. Keep that file private.
- **MCP tools** use the Agent preset catalogue. The installer asks for the
  selected tools’ credentials and merges servers into `agentY/config/mcp.local.json`.
  This local copy takes precedence over the shared `mcp.json`. Existing servers
  keep their configuration. Review the separate prompt before running setup
  recipes that download software or change application preferences.
  Finish OAuth and any pending setup in **Settings → Spaces Agent → MCP servers**.

For unattended installs, use `python install.py install --agent --non-interactive`
with ComfyUI’s Python. Piped input, checks and `python install.py update` skip
the menus automatically.

## Colour tables

Use Git with Git LFS for a clone. A source archive works for installation only
if it contains the actual colour tables. Setup checks all 92 tables against
`checks/luts.sha256`. Missing tables and LFS pointers trigger an LFS pull in
a Git checkout. An altered table stops setup so you can inspect it first.

## Choose a Python environment

Run commands from `ComfyUI/custom_nodes/comfyui-spaces`. Use ComfyUI’s Python.
For example, a Windows portable install with the default layout can use

```powershell
..\..\..\python_embeded\python.exe install.py install
```

For a regular ComfyUI virtual environment, activate it and run

```sh
python install.py install
python install.py check
```

Setup uses pip when available and otherwise uses uv with the current
interpreter. The base install leaves the local Agent host out. The sidebar can
connect to an existing host. Add `--devices` to install or update for Quest USB
setup, which may download Android platform tools. Device setup is best effort.
ComfyUI Manager runs `install.py` without arguments after installing the base
requirements. That hook verifies assets and retains automatic Quest USB setup.

## Add a local Agent

Run `python install.py install --agent` at any time. The Agent has substantial
additional dependencies, including machine learning libraries. Setup uses
`agentY/.venv` and the bundled core package. With uv it requests Python 3.12
for a new environment. On Linux and macOS without uv it uses the invoking interpreter’s venv
module. For portable Python or a different interpreter, supply a full Python
installation with `--agent-python /path/to/python3.12`. An existing Agent
environment is reused. The installer honours the Agent lock file and the
machine’s configured package indexes. Check GPU support separately.

Setup registers the local host if the connector has no existing registration.
It preserves custom host paths, ports and credentials. An existing AGENTY_ROOT
environment variable takes precedence. Run `python install.py check --agent`
to check required packages. Start the host with `bash agentY/run_agent.sh`
or `.\agentY\run_agent.ps1`. Configure models and credentials under
**Settings → Spaces Agent**.

## Update or recover

Stop ComfyUI and the Agent. Back up your local files, including `agentY/.env`,
`agentY/config`, memory and any workflows. Keep secrets out of Git.
Run `python install.py update`. The current branch must have a trusted Git
upstream.

The updater checks tracked changes, fetches the configured remote and allows
only a fast-forward. It fetches LFS objects first and refuses to overwrite
ignored files. It does not stash, reset, change branches or publish anything.
If you have edited tracked configuration, preserve your changes and reconcile
them before updating.

The new checkout runs its own installer. An existing Agent environment is
included automatically. Use `update --agent` to enable it for the first time.
If package installation fails after Git advances, the code stays at the new
revision. Fix the reported problem and rerun `install` with the same options.
