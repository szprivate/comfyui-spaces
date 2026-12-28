# Connect tools with MCP

## Give the Agent access to a tool

Open **Settings → Spaces → Agent → Costs & MCP servers**. Choose a preset or configure a trusted server, review its requested permissions and save. Restart the Agent and verify the server status. Selecting presets during installation creates `agentY/config/mcp.local.json` from the current configuration. The Agent uses this local file when present and falls back to `agentY/config/mcp.json`. Keep credentials separate.

See [Agent MCP configuration](agent/using-agentY.md#mcp-servers) for available controls.

## Give an external client access to Spaces

The bundled `agentY-mcp/` directory contains a separate stdio server. Use this path when an external application supplies the model and calls Spaces tools. The root `--agent` option installs the chat host. Set up the MCP environment separately if you need it.

From the Spaces root, with a full Python installation, run the commands for your system.

### Linux and macOS

```sh
cd agentY-mcp
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

### Windows PowerShell

```powershell
cd agentY-mcp
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Set your MCP client’s working directory to the absolute path of **agentY-mcp**. Use its virtual environment’s Python executable as the command and pass `-m` and `src` as separate arguments. The working directory matters because the chat host also contains a package named `src`.

Start ComfyUI for graph operations. Confirm that the client lists the expected tools before granting access to a project. The server may load credentials from its own `.env` and the sibling Agent’s `.env`. Only connect clients you trust.
