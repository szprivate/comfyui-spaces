# Connect tools with MCP

## Give the Agent access to a tool

Open **Engine settings → Agent → MCP servers**. Choose a preset or configure a trusted server, review its requested permissions and save. Restart the Agent and verify the server status. Selecting presets during installation creates `agentY/config/mcp.local.json` from the current configuration. The Agent uses this local file when present and falls back to `agentY/config/mcp.json`. Keep credentials separate.

See [Agent MCP configuration](agent/workflows.md#mcp-servers) for available controls.

## Give an external client access to Spaces

For connected [Automation reviews](spaces/pages/automation.md#use-gpt-in-codex-for-one-stage), run the local Agent host and restart the MCP client after updating. The host needs to be reachable on loopback with the same user identity. The default Agent port is 5000 or 5001 on macOS. Set `AGENTY_HOST_URL` for another port. The MCP server reads the sibling Agent's session token or an explicitly configured `AGENTY_TOKEN_FILE`.

| Tool | Purpose |
| --- | --- |
| `automation_capabilities` | Search Automation nodes by name, category or ID. Set `detail` to true for port types, defaults and typed task permissions. |
| `automation_pending_tasks` | List pending work filtered by run and provider. |
| `automation_get_task` | Retrieve the brief, a receipt and ordered images for one task. |
| `automation_submit_result` | Return the receipt with a text reply, structured QA findings, a 3D layout, named typed values or an unavailable verdict. |

For a [typed task](spaces/pages/automation.md#configure-a-typed-task), follow the supplied contract and return the exact output keys under `values`. Use `result_example` to see the required structure. Capability discovery is read-only. The artist's graph runs the operations.

For [Build 3D scene](spaces/pages/automation.md#turn-an-environment-brief-into-a-3d-scene), follow the example returned by `automation_get_task`. Submit camera, object and light data. Spaces saves a new scene and attaches the original concept as a camera reference. The client does not need to modify the open 3D tab.

Use the model in the client to inspect the returned images. Calling `agenty_turn` delegates to the Spaces Agent's own model. Only the artist can approve a shot in Automation.

### Manual installation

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
