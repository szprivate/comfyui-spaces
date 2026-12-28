# Agent technical reference

[Using the Agent](using-agentY.md) · [Settings](../settings.md)

All components live under the Spaces root. The host runs from `agentY/`,
the connector from `agentY-comfyuiConnect/`, and shared tools from
`agentY-core/`. The optional [MCP server](../mcp.md) runs from `agentY-mcp/`.
The workspace and nodes live in `ComfyUI-ImageViewer/` and `ComfyUI-SZToolset/`.
Paths below are relative to `agentY/` unless stated otherwise.

## Architecture

```
ComfyUI  (your browser)
  ├─ agentY sidebar tab   ┐
  └─ agentY canvas nodes  ┘── agentY-comfyuiConnect
        │  HTTP + SSE (port 5000, or 5001 on macOS)
        ▼
  agentY host
        │  Orchestrator agent + specialist agents
        │  tools ── ../agentY-core
        ├──HTTP/WS──►  ComfyUI  (run workflows, check outputs, stage results)
        └──►  memory/conversations.sqlite
```

The **Orchestrator** agent owns each turn. It has the tools and calls specialist
agents (template research, workflow building, vision, QA, coder, web search). A
finished workflow goes to ComfyUI; outputs are checked against your QA briefing
and staged onto the graph as loader nodes.

## Releases

Use the [Spaces updater](../install.md#update-or-recover). Bundled launchers skip standalone updates.

## Ports

The host listens on **5000**, and on **5001 on macOS**, where AirPlay Receiver
already holds 5000. The host tells the ComfyUI extension which port it bound, so
the panel finds it without configuration.

To pin a port, set `agent_server_url` in `config/settings.local.json`, set
`AGENTY_UI_PORT`, or pass `-Port` / `--port` to the launcher for one run.

### ComfyUI alive but port 8188 not listening (Windows)

Symptom: the ComfyUI process is running, but nothing connects and `netstat -ano | findstr :8188`
shows no `LISTENING` line. The ComfyUI log has `Accept failed on a socket` right before,
usually with `OSError: [WinError 64]`. Cause: on Windows asyncio's Proactor loop closes the
listening socket for good when one client resets while being accepted (CPython gh-93821); a
storm of aborted connections from browsers or tests is enough. The agentY ComfyUI extension
patches this at startup (`_proactor_accept.py` in agentY-comfyuiConnect): such accept errors
are logged once as `accept ... failed with a transient error ... still listening` and
serving continues. If you see the symptom with the extension installed, ComfyUI has not yet
been restarted with that version. The agentY host on :5000 is Flask/werkzeug and is not affected.

## Security

The host listens on localhost only. Three protections are on by default, all
under `[security]` in the settings:

- **Only the panel may call the host.** Requests need the `Origin` of the page
  ComfyUI served, and the host only answers to an IP address or `localhost`. Add
  your machine's name to `security.allowed_hosts` if you use one.
- **A session token** in `.agenty_token` next to the checkout. ComfyUI hands it to
  the panel, which sends it with every call. It is kept across restarts; delete
  the file to rotate it.
- **API keys are never sent to the browser.** The settings page gets a mask, not
  the values.

The host also warns at startup when a key in `.env` is older than
`security.api_key_max_age_days` (30; `0` turns it off).

Other programs (Claude Code, MCP clients) can start turns on a running host and read
the result back: see [turn-api.md](integrations/turn-api.md).

To run the host on a server for a team (binding beyond loopback, a service, TLS behind a
reverse proxy, a token per person, headless mode, a visible turn queue), see
[server.md](setup/server.md); for Slack channels with several people, [slack.md](setup/slack.md).

## What the agent may run

`run_script` runs **one program, with no shell**: pipes, redirects and `&&` chains
are refused. The program must be on the allowed list (python, ffmpeg/ffprobe, git,
and the usual listing and search tools; extend with
`security.shell_allowed_commands`), and paths must stay inside the project,
ComfyUI's folders or a temp file (`security.shell_extra_roots`).

Python can still do anything Python can do, so three tools **ask you first** in the
panel, showing the exact command: `run_script`, `iterate` and
`install_custom_node`. Answer *allow once* or *allow for this session*.

With no panel open to ask (a Slack turn, an unattended machine) the request is
declined. `security.unattended_tool_policy = "allow"` changes that;
`security.ask_before_tools` is the list of tools that ask.

## Dependencies between files

`agenty_core.utils.dependencies` keeps the record, beside the files:

- an output's provenance sidecar (`agent_metadata/<file>.prov.json.gz`) holds
  `deps`: the pass `kind`, the settings that matter (`params`), and the `inputs`
  its graph loaded, each with its node and a fingerprint (size plus a hash of the
  first and last MiB);
- each input lists what was made from it in `agent_metadata/<input>.derived.json`.

Readers: the `file_dependencies` tool (orchestrator, tool pack `deps`), the
host's `GET /agentY/deps?path=<file>&up=4&down=4[&scan=1]`, and the reuse check before
a run (`[dependencies] reuse_check`, env `AGENTY_REUSE_CHECK`). `scan=1` first
records the files in the file's folder that were made before this existed (from
their sidecar or embedded graph).

The viewer's Dependencies tab reads the same records in ComfyUI itself (its
`deps_graph.py`, a copy of `agenty_core.utils.dependencies` kept in step by the
viewer's `tests/test_deps_parity.py`), so it works without the host; its Send
node writes `deps` and the inputs' `.derived.json` as agentY does.

## Configuration files

| file | holds |
|---|---|
| `.env` | API keys and tokens |
| `config/settings.default.toml` | the committed defaults — don't edit |
| `config/settings.local.json` | your overrides, merged over the defaults (gitignored) |
| `config/mcp.json` | MCP servers (no secrets) |
| `config/pricing.json` | your model prices |
| `config/qa/` | named QA briefings |

Everything in `settings.local.json` can be set from the Settings dialog. By hand,
model choices look like this:

```jsonc
{
  "comfyui_url": "http://127.0.0.1:8188",
  "llm": {
    "tiers": {
      "orchestrator":      "dashscope,qwen3.7-max",
      "research_assembly": "dashscope,qwen3.6-plus",
      "fast_utility":      "dashscope,qwen3.6-flash",
      "vision":            "dashscope,qwen3-vl-flash",
      "qa_judge":          "dashscope,qwen3-vl-plus",
      "coder":             "dashscope,kimi-k2.7-code"
    },
    "pipeline": {
      "video_agent": "dashscope,qwen3-vl-plus"   // per-role override
    }
  }
}
```

Each value is `"provider,model"`: `claude`, `ollama`, `strata`, `dashscope` (aliases `qwen`,
`modelstudio`, `alibaba`), `openai`, `google` (alias `gemini`).

`strata` is a local model server (Qwen 3.6 35B on one GPU) that agentY stops before a render and
starts again afterwards: [setup/strata.md](setup/strata.md).

#### DashScope: key, plan and endpoint must match

Alibaba Model Studio has three kinds of access, each with its **own key and its own base URL**
(a mismatch answers 401). Open **Settings → Spaces → Agent** and use the plan and region controls under Connections to match the key to its endpoint.

| Access | Key | Region | `DASHSCOPE_BASE_URL` |
|---|---|---|---|
| Pay-as-you-go | workspace key | Singapore (default) | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` |
| | | Beijing | `https://dashscope.aliyuncs.com/compatible-mode/v1` |
| | | US (Virginia) | `https://dashscope-us.aliyuncs.com/compatible-mode/v1` |
| | | Hong Kong | `https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1` |
| Token Plan | `sk-sp-...` | Singapore | `https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` |
| | | Beijing | `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` |
| Coding Plan | `sk-sp-...` | Singapore | `https://coding-intl.dashscope.aliyuncs.com/v1` |
| | | Beijing | `https://coding.dashscope.aliyuncs.com/v1` |

Workspace-dedicated hosts (`https://{WorkspaceId}.{region}.maas.aliyuncs.com/compatible-mode/v1`,
also Tokyo and Frankfurt) are pay-as-you-go too; set `DASHSCOPE_BASE_URL` by hand. The table lives
in `agenty_core/dashscope_endpoints.py`; nothing else hardcodes a host.

**Terms caveat.** Alibaba restricts Token Plan and Coding Plan keys to interactive AI coding tools.
Its docs list "automated scripts, application backends calling the API directly" as unsupported
and call use outside that scope "a violation or abuse" (subscription suspension, key ban). agentY is
a backend, so a plan key here may break Alibaba's terms. Also, the plans
document only the chat APIs: **image/video generation** (`dashscope_generate`, the native
`/api/v1`) and **embeddings** (`text-embedding-v4`, long-term memory) need a pay-as-you-go key.
Set it beside the main one:

```
DASHSCOPE_API_KEY=sk-sp-...                # chat models (the plan)
DASHSCOPE_BASE_URL=https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1
DASHSCOPE_PAYG_API_KEY=sk-...              # generation + embeddings
DASHSCOPE_PAYG_BASE_URL=https://dashscope-intl.aliyuncs.com/compatible-mode/v1
```

Generation and the DashScope embedder use the `PAYG` pair when set, else the main pair; a plan key
alone is refused with a message naming `DASHSCOPE_PAYG_API_KEY`.

A value resolves as: CLI flag → environment variable → `settings.local.json` →
`settings.default.toml` → built-in default.

### Adding a custom OpenAI-compatible provider

Any service with an OpenAI-style `/v1` API (Mercury, OpenRouter, Together, vLLM, LM Studio...) can be
used as a provider. In Settings, **Authentication > + Add API key > Other service...**: give the service
name, the key and the server URL, and tick *OpenAI-compatible LLM provider* (and *can read images* if its
models take image input). The key and URL are written to `.env` as `<NAME>_API_KEY` and `<NAME>_BASE_URL`;
the registry entry goes to `llm.custom_providers.<id>` in `config/settings.local.json`:

```json
{"llm": {"custom_providers": {"mercury": {"label": "Mercury", "key_env": "MERCURY_API_KEY",
                                           "url_env": "MERCURY_BASE_URL", "vision": false}}}}
```

The id is the lowercased service name and may not be a built-in provider name (`claude`, `anthropic`,
`dashscope`/`qwen`/`alibaba`/`modelstudio`, `openai`/`gpt`, `google`/`gemini`, `ollama`, `strata`, `bedrock`). A tier
then reads `"mercury,<model id>"`. The model menus list the models from `GET {url}/models`; if that fails the
provider is still offered and a model id can be typed. Under Connections the provider has a **Test** button
and a **Remove** button (Remove drops the registry entry; the keys stay in `.env` until removed under
Authentication). A missing key or URL is reported by variable name when the agent is built.

## Checking the environment

```powershell
.venv\Scripts\python.exe scripts\check_env.py --gpu     # Windows
```
```bash
.venv/bin/python scripts/check_env.py --gpu              # macOS
```

Lists every dependency agentY needs and whether it imports, and whether torch
found the GPU. The launcher runs a quiet version on every start and reinstalls
`requirements.txt` when something is missing or the file changed.

## OpenMP on macOS

If the host dies with `OMP: Error #15 … libomp.dylib already initialized`, torch
and faiss-cpu each loaded their own OpenMP runtime. `./run_agent.sh` prevents this by making faiss's copy a symlink to torch's (the
original is kept as `libomp.dylib.orig`). Reinstalling faiss undoes it, so run the
launcher again. `scripts/check_env.py` reports the condition. Windows is not
affected.
