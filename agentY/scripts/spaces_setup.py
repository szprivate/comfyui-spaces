"""Optional terminal setup for the Agent bundled with ComfyUI Spaces."""
import getpass
import json
import os
from pathlib import Path
import subprocess
import sys
import warnings

from dotenv import dotenv_values, set_key
from scripts import mcp_presets as presets

KEYS = {
    "Anthropic (Claude)": "ANTHROPIC_API_KEY",
    "OpenAI": "OPENAI_API_KEY",
    "Google Gemini": "GEMINI_API_KEY",
    "DashScope (Qwen)": "DASHSCOPE_API_KEY",
    "Hugging Face": "HF_TOKEN",
    "ComfyUI": "COMFYUI_API_KEY",
}


def choose(title, labels):
    print("\n" + title)
    for i, label in enumerate(labels, 1):
        print(f"  {i:2}. {label}")
    while True:
        answer = input("Numbers, separated by commas (Enter to skip): ")
        try:
            indices = list(dict.fromkeys(int(n)-1 for n in answer.replace(",", " ").split()))
            if all(0 <= i < len(labels) for i in indices):
                return indices
        except ValueError:
            pass
        print("Choose numbers from the list.")


def configure(root):
    print("\nOptional Agent setup. Existing keys and servers are kept. "
          "You can also configure these later in Settings > Spaces > Agent.")
    env = root / ".env"
    saved = dotenv_values(env, interpolate=False)

    def ask(key, label):
        if saved.get(key) or os.getenv(key) or (
                key == "GEMINI_API_KEY" and (saved.get("GOOGLE_API_KEY") or os.getenv("GOOGLE_API_KEY"))):
            print(f"{label} already configured.")
            return
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            value = getpass.getpass(f"{label} (hidden, Enter to skip): ").strip()
        if value:
            # Agent settings also read the raw text after "=".
            set_key(env, key, value, quote_mode="never")
            saved[key] = value

    providers = list(KEYS)
    for i in choose("API keys to save in agentY/.env (local Ollama needs none)", providers):
        ask(KEYS[providers[i]], providers[i] + " key")

    catalog = presets.load_catalog()
    selected = [catalog[i] for i in choose("MCP tools to configure", [p["name"] for p in catalog])]
    if not selected:
        return
    local = root / "config" / "mcp.local.json"
    source = presets.active_config(root)
    config = json.loads(source.read_text(encoding="utf-8")) if source.exists() else {"servers": {}}
    if not isinstance(config, dict) or not isinstance(config.get("servers"), dict):
        raise ValueError(f"Invalid MCP configuration in {source}")
    for preset in selected:
        for field in preset["env_keys"]:
            ask(field["key"], field.get("label") or field["key"])
    merged, status = presets.merge(config, selected, root=root)
    if not local.exists() or "added" in status.values():
        local.parent.mkdir(exist_ok=True)
        local.write_text(json.dumps(merged, indent=2) + "\n", encoding="utf-8")
    for name, state in status.items():
        print(name, {"added": "added", "skipped": "already configured",
                     "needs_bundle": "requires bundle setup"}[state])
    recipes = [p["id"] for p in selected if p["setup"]]
    if recipes and input("Run setup for the selected tools? This may download packages, install add-ons, "
                         "change app preferences and test connections. [y/N] ").strip().lower() in ("y", "yes"):
        result = subprocess.run([sys.executable, "scripts/mcp_presets.py", "--config", str(local),
                                 "setup", *recipes], cwd=root)
        if result.returncode:
            print("Some tools need further setup.")
    print("Finish setup or OAuth in Settings > Spaces > Agent > MCP servers.")


if __name__ == "__main__":
    try:
        configure(Path(__file__).resolve().parents[1])
    except (ValueError, OSError) as exc:
        sys.exit(f"Agent setup failed: {exc}")
    except (EOFError, getpass.GetPassWarning):
        print("Interactive input unavailable. Finish setup in Settings > Spaces > Agent.")
