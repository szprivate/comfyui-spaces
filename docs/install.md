# Install Spaces

| How you want to work | Where to clone the repository | What opens |
| --- | --- | --- |
| [Spaces Desktop](#spaces-desktop) | A writable folder outside ComfyUI | Graphical setup for a new or existing ComfyUI build |
| [Browser extension](#browser-extension) | Directly inside `ComfyUI/custom_nodes` | Terminal setup for a ComfyUI server you start yourself |

**Choose one setup per build.** Desktop loads Spaces from its own folder when it starts ComfyUI. A second copy in that build’s `custom_nodes` can cause duplicate nodes.

## Spaces Desktop

Working with AYON? Finish Desktop setup once, then [connect Spaces to AYON Launcher](ayon.md).

Install [Git](https://git-scm.com/downloads) and [Git LFS](https://git-lfs.com/). You’ll need internet access during setup and several GB of free space for a new build, plus room for your models. On Linux, use a graphical desktop with `curl` and `tar` available.

Open Terminal or PowerShell in the folder where you want to keep Spaces, outside ComfyUI. Run these commands once.

```sh
git lfs install
git clone https://github.com/szprivate/spaces.git
cd spaces
```

Run the command for your platform from the `spaces` folder. Keep the terminal open until setup opens the installed app.

| Platform | Open setup | Launch later |
| --- | --- | --- |
| macOS | Double-click **install.command** in Finder or run `./install.command` | **Spaces** in Applications |
| Windows | Double-click **install.bat** in File Explorer or run `.\install.bat` | **Spaces** in the Start menu |
| Linux | `./install.sh` | **Spaces** in the applications menu |

Approve the runtime download if prompted. Setup reuses Node.js 22.12 or newer with npm, or installs a private copy of Node.js 24 in `.spaces-tools`. Once the desktop runtime is ready, review the [detected MCP clients](#connect-mcp-clients) and choose **Install Spaces**. The progress bar shows the application files being installed. Click **Continue in Spaces** to scan for ComfyUI installations. Each installation is called a **build**.

| Platform | Installed application |
| --- | --- |
| macOS | `~/Applications/Spaces.app` |
| Windows | `%LOCALAPPDATA%\Programs\Spaces\Spaces.exe` with a Start menu shortcut |
| Linux | `~/.local/opt/Spaces/spaces` with an applications menu entry |

The app is installed for your account. Its working files live in the Spaces profile under `installed`. The app runs independently of the source checkout. Keep the checkout for updates. **Run from checkout** skips application installation and uses the source tree directly.

![Spaces setup showing Install inside, Processing hardware and Use existing build](spaces/images/desktop-setup.png)

Already have ComfyUI? Click [**Use existing build**](#use-an-existing-build) to see the scan results.

### Install a new build

1. Under **Install inside**, click **Browse…** and choose a parent folder. Setup creates a separate subfolder for each build.
2. Under **Processing hardware**, select the option that matches your system. Install any required GPU drivers separately.
3. Click **Install build**. Setup downloads the [latest stable ComfyUI release](https://github.com/Comfy-Org/ComfyUI/releases/latest), creates a Python 3.12 environment and installs PyTorch, ComfyUI, the release’s version of ComfyUI Manager and Spaces dependencies.
4. Complete [Agent setup](#desktop-agent) or click **Skip and launch**. Manager starts with this build. Add models separately when you need them.

| Platform | GPU options in setup | Without a compatible GPU |
| --- | --- | --- |
| macOS | Apple silicon · Metal | CPU only |
| Windows | NVIDIA · CUDA 13.0 | CPU only |
| Linux | NVIDIA · CUDA 13.0 or AMD · ROCm 7.2 | CPU only |

Use **Open log** to follow package installation. If you cancel after setup creates the build folder, the message identifies the incomplete folder. You can remove it before choosing **Try again**. Incomplete builds stay out of the chooser.

### Use an existing build

1. Click **Use existing build**. If the build is missing, choose **Scan folder…** and select its folder containing `main.py`. **Rescan** checks common locations and ComfyUI Desktop’s configured location.
2. Select a trusted build card. Spaces runs the build’s Python directly. If you see **Choose Python**, click **⋯** and enter the full path to its Python executable in **Engine settings**.
3. Complete [Agent setup](#desktop-agent) or choose **Skip and launch**. If prompted, review the Python path and choose **Install and launch** to add missing Spaces dependencies to that environment. You can leave the virtual environment inactive.

![Spaces build chooser with two detected installations, Scan folder and Add build](spaces/images/desktop-builds.png)

### Launch and switch builds

Open **Spaces** from your applications menu and click a build card. Use the Spaces window’s own panels to access the Agent and workspaces. The embedded ComfyUI canvas omits the duplicate launch buttons. The workspace opens maximized. Use **ComfyUI Graph** below the Viewer to [try your first workflow](first-run.md) or [move panels between windows](spaces/pages/workspace.md#desktop-windows).

- **Install new build…** creates another installation. **Add build** registers an existing folder or a trusted server address.
- **⋯** edits a build’s Python, folders, address and arguments. Enter extra arguments as a JSON list such as `["--lowvram"]`.
- **Tools → Engine settings → Builds & engine** switches builds while working. Save your work and finish jobs before **Save and restart** stops the current local engine.
- To use a separately started or remote server, install the [browser extension](#browser-extension) on that server and enable **Connect to an existing server**.

### Remove a build

In **Tools → Engine settings → Builds & engine**, click **Remove…** on the build card. If the build is active, quit Spaces and reopen the chooser first.

- **Remove from list** forgets the profile and leaves its files in place. Use **Rescan** or **Scan folder…** to add a local build again.
- **Uninstall…** is available for builds installed by Spaces. Stop the server, check the displayed folder and back up anything you want to keep. Confirm to move the **entire folder** to the Trash or Recycle Bin, including any models, workflows, custom nodes, inputs and outputs inside it. External folders stay in place.

For a separate ComfyUI installation or a remote server, Spaces only offers **Remove from list**.

### ComfyUI startup log

When Spaces starts a local build, the **ComfyUI log** window opens automatically. It shows startup messages and errors, then keeps following the running server. Scroll up to read an earlier message and tick **Follow output** to jump back to the latest line.

Closing the log leaves ComfyUI running. Reopen it from **Tools → Engine settings → Builds & engine → Build settings → Open engine log**. Choose **Open full log file** for older messages and installation details. For an existing or remote server, check the log where that server was started.

### Connect MCP clients

When you install Spaces, setup looks for **Codex**, **Claude Code** and **Claude Desktop** on this computer. It selects detected clients automatically. Clear any you want to skip. If you select a client, setup installs a shared, isolated Python environment and checks the bundled MCP server before registering it in each client’s user settings.

1. Click **Install Spaces** and review the result for each client. Existing Spaces and agentY entries stay in place.
2. Launch a local ComfyUI build in Spaces, then restart the connected clients. The server reads the saved local build address at startup. Restart clients after switching ports.
3. In Codex, run `codex mcp list`. In Claude Code, use `/mcp`. In Claude Desktop, check **Settings → Developer**. Try asking the client to list available workflow templates.

To connect another client or retry a failed setup, open **Tools → Engine settings → Builds & engine → Build settings → Connect MCP clients…**. If Claude Code is missing, check that the `claude` command is installed. On macOS, launching a GUI app can use a different search path from Terminal. If a custom entry was kept, review its command in that client before replacing it.

Direct MCP tools can inspect and run workflows without the optional Spaces Agent. Each client uses its own model access. Paid services and workflows can still require keys. Delegating a task with [`agenty_turn`](agent/integrations/turn-api.md) uses the running Agent’s configured model.

### Desktop Agent

After choosing a local build, select **Install Agent** or **Skip and launch**. You can reopen this page under **Tools → Engine settings → Builds & engine → Build settings → Set up Agent…**. Choose the build and its Python first. Each time you open setup, Spaces checks the Agent environment and shows configured keys, existing MCP servers, installed options and your saved execution and memory settings.

![Agent setup showing a configured OpenAI key and links to all six provider consoles](spaces/images/desktop-agent-setup.png)

- **API keys** accepts Anthropic, OpenAI, Gemini, DashScope, Hugging Face and ComfyUI keys. Local Ollama needs none. Click **Create or manage key** under a field to sign in through your browser, then paste the new key into Spaces. For Hugging Face, choose **Create or manage token**. **Configured** indicates a saved or environment value. Spaces does not display or test the existing secret. Existing keys are kept. New keys are saved as plain text in the installed `agentY/.env`. Keep that file private. The installer leaves secrets in the source checkout in place.
- **MCP servers** lists the Agent’s presets. Tick a tool to see its credential fields. Existing servers keep their configuration. Running setup recipes is optional and can install software or change application preferences. Complete OAuth and any pending setup in **Engine settings → Agent → MCP servers**.
- **Options** lets you select local, hybrid or cloud execution, a memory embedder, reverse image search and the Claude Code plugin. The plugin also supplies MCP tools. If you want its extra skills and commands, deselect Claude Code in the client list before installing the plugin.

Select **Start the Agent with this build** to have Spaces start and stop its local Agent on macOS, Windows or Linux. **Install Agent** creates an isolated Python environment and shows progress. Choose **Launch Spaces** when setup is complete. If the preferred Agent port is busy, the Agent uses the next available port for that session and tells the panel where to connect.

### Sign in

ComfyUI Cloud and extensions can open HTTPS sign-in windows in Spaces Desktop and return to a local callback. Agent MCP’s **Authorize…** opens the default browser on the Agent host. Finish signing in there and return to Spaces.

### ComfyUI folders

Open **Tools → Engine settings → Builds & engine → Build settings** and scroll to **ComfyUI folders**. Use **Browse** or enter the absolute path of an existing folder. **User** stores ComfyUI profiles, settings and workflows. Choose the **parent** of `default`. For example, if your History is in `shared/user_dir/default/imageviewer`, select `shared/user_dir`. Check the History path shown below the field or click **Use parent folder** to correct it. **Input** holds source files. **Output** receives generated files. Leave a field blank to use ComfyUI’s defaults or an existing command-line override. Remove duplicate folder flags from **Extra arguments** before setting a path here.

Choose **Save and connect**. The folders take effect the next time Spaces starts ComfyUI locally. If the server is already running, finish any active jobs, stop that server and reopen Spaces. Existing files stay where they are. Remote servers use their own folders.

### Update Spaces Desktop

Quit Spaces and stop the local Agent. Open a terminal in your existing Spaces clone. Keep the folder in place so the installer can find your settings.

If `git remote get-url origin` shows the old GitHub address for the official repository, update the remote once. The same command works for browser extension installs. Leave fork remotes unchanged.

```sh
git remote set-url origin https://github.com/szprivate/spaces.git
```

For a release, save any local work and switch to `main`. To test a change on `dev`, stay on that branch and skip the switch to `main`. For a single-branch clone, first run `git remote set-branches origin main`.

```sh
git fetch origin --prune
git switch main
```

On your chosen branch, run

```sh
git pull --ff-only
git lfs pull
```

**The installed app, including the Quest controller, runs a separate copy.** After pulling, rerun `./install.command` on macOS, `.\install.bat` on Windows or `./install.sh` on Linux. Check the checkout revision, choose **Update Spaces**, then **Continue in Spaces → Use existing build**. Setup keeps your local Agent settings and build profiles. The bottom of **Tools → Engine settings → Builds & engine** shows the running revision and folder.

For a checkout-only installation, use `./start_spaces.sh` or `.\start_spaces.bat` after pulling. To try the latest ComfyUI release alongside your current build, choose **Install new build…**.

### Troubleshooting

| Symptom | What to check |
| --- | --- |
| Setup asks for ComfyUI’s Python before the graphical installer opens | Check the clone location. A clone directly under `custom_nodes` starts the browser extension installer. |
| Runtime download fails | Check your internet connection. On macOS and Linux, see `.spaces-tools/setup.log`. On Windows, check the error dialog and terminal output. |
| The server port is in use | Stop the other server after its jobs finish, change the port in **Engine settings**, or connect to a server that already has Spaces installed. |
| **ComfyUI Graph** is missing | Check the build address, try **Reload without cache** and choose **Open engine log**. If the log reports a duplicate extension, disable the other copy before starting that build. |
| History is empty | Check the [ComfyUI user folder](#comfyui-folders). It should contain `default`. |

## Browser extension

Use the following steps for a separately started ComfyUI server. Install Git and Git LFS, then run `git lfs install` once. The installer uses extension setup when the clone is directly inside `custom_nodes`.

The extension commands use `comfyui-spaces` as the local folder name. If you already have a clone, [update its remote and branch](#update-spaces-desktop) in place before running the extension installer again.

### Windows quick start

Stop ComfyUI. Open PowerShell or Command Prompt in `ComfyUI/custom_nodes`.
Use Git for Windows with Git LFS enabled. Run

```powershell
git clone https://github.com/szprivate/spaces.git comfyui-spaces
.\comfyui-spaces\install.bat
```

Or double-click **install.bat** in the clone. This installs the complete suite,
including the local Agent and its machine learning dependencies. If uv is missing,
setup uses pip to install it in `.spaces-tools` inside the clone. uv can download
Python 3.12 for the Agent. Keep the console open until setup finishes.
Restart ComfyUI, reload the browser and open Spaces. Choose **Tools → Engine settings** for Workspace, Agent and Hotkeys.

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

### Linux and macOS

Stop ComfyUI. With Git and Git LFS installed, run these commands from
`ComfyUI/custom_nodes`.

```sh
git clone https://github.com/szprivate/spaces.git comfyui-spaces
./comfyui-spaces/install.sh
```

The script installs the full suite, including the isolated local Agent. It checks
ComfyUI’s `.venv` and `venv` directories, then the active virtual environment
and Conda environment. If none is available, setup stops before installing
packages. For a custom layout, give the script the path to ComfyUI’s Python.

```sh
COMFYUI_PYTHON="/path/to/your/env/bin/python" ./comfyui-spaces/install.sh
```

Restart ComfyUI, reload the browser and open Spaces. Choose **Tools → Engine settings** for Workspace, Agent and Hotkeys.
To update, stop ComfyUI and the Agent. Inside the clone, run
`git pull --ff-only` followed by `./install.sh`. For a smaller install
without a local Agent, use the Python commands below.

### API keys and MCP tools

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
  Finish OAuth and any pending setup in **Engine settings → Agent → MCP servers**.

For unattended installs, use `python install.py install --agent --non-interactive`
with ComfyUI’s Python. Piped input, checks and `python install.py update` skip
the menus automatically.

### Colour tables

Use Git with Git LFS for a clone. A source archive works for installation only
if it contains the actual colour tables. Setup checks all 92 tables against
`checks/luts.sha256`. Missing tables and LFS pointers trigger an LFS pull in
a Git checkout. An altered table stops setup so you can inspect it first.

### Choose a Python environment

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

### Add a local Agent

For the desktop app, see [Desktop Agent](#desktop-agent). For the browser extension, run `python install.py install --agent` at any time. The Agent has substantial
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
**Engine settings → Agent**.

## Update or recover

For the desktop app, follow [Update Spaces Desktop](#update-spaces-desktop). The steps below apply to the browser extension.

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
