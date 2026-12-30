# ComfyUI Agent

<img src="../logos/agent.svg" width="32" alt="Agent"> Select **Agent** in the ComfyUI sidebar to work with a workflow in plain language. The Agent can explain a graph, change a selection or run a workflow. You choose the model and where it runs.

![Agent sidebar beside the ComfyUI canvas](images/overview.png)

## Panels and tools

| Control | What to do here |
| --- | --- |
| Agent sidebar | Start the host, choose a conversation and send instructions. Type `/` to see commands. |
| Canvas | Select the nodes you want to discuss. |
| History | Select renders to compare or annotate before asking for changes. |
| Agent settings | Configure authentication, models, execution and MCP tools. |

## Connect an OpenAI-compatible endpoint

1. Open **Settings → Spaces Agent → Authentication → + Add API key → Other service…**.
2. Enter the service name, API key and base URL, such as `http://localhost:1234/v1` for a local server listening there. Use the base URL your provider specifies.
3. Enable **OpenAI-compatible LLM provider**. Select **can read images** only if the model supports it. Save the settings.
4. Under **Application settings → Models**, select the provider and model for the roles you want it to handle. Choose **Save Agent settings** and restart the Agent.

If you added a built-in provider’s key during installation, start with step 4. Check [execution modes](execution_modes.md) before sharing private media. A remote endpoint may receive your prompt and attached files.

## Ask about a workflow

1. Open **Agent** in the sidebar. Use **Start server** if needed. You can also run `bash agentY/run_agent.sh` or `.\agentY\run_agent.ps1` from the Spaces directory.
2. Select a node in your graph. Ask “What feeds the selected node, and which setting controls the output size? Explain without changing or running the workflow.”
3. Check the answer against the connections on the canvas. For a first edit, ask for a proposed change and review it before running the graph.

## Go deeper

- [Use canvas hooks](workflows.md#the-hook-system) to give instructions at a specific point in a workflow.
- [Review generated outputs](workflows.md#checking-outputs-qa) or [discuss Viewer selections](../spaces/pages/agentY.md).
- [Connect MCP tools](../mcp.md) and [check costs](workflows.md#token-usage-and-cost).
- [Agent workflows and tools](workflows.md) · [Technical reference](reference.md) · [Troubleshooting](workflows.md#troubleshooting)
