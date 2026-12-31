"""Optional graphical and terminal setup for the Agent bundled with Spaces."""
import getpass
import json
import os
from pathlib import Path
import subprocess
import sys
import warnings

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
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
    from dotenv import dotenv_values, set_key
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


def desktop_catalog(root):
    """Public labels only. The build Python may not have dotenv installed yet."""
    from scripts.optional_deps import OPTIONAL
    catalog = []
    for p in presets.load_catalog():
        catalog.append({"id": p["id"], "name": p["name"], "description": p["description"],
                        "fields": [{"key": f["key"], "label": f.get("label") or f["key"]}
                                   for f in p["env_keys"]], "recipe": bool(p["setup"])})
    return {"providers": KEYS, "tools": catalog,
            "features": {key: value["label"] for key, value in OPTIONAL.items()}}


def configure_desktop(root, data):
    from dotenv import dotenv_values, set_key
    from scripts import optional_deps

    env = root / ".env"
    saved = dotenv_values(env, interpolate=False)
    catalog = {p["id"]: p for p in presets.load_catalog()}
    selected = [catalog[name] for name in data["tools"]]
    allowed = set(KEYS.values()) | {f["key"] for p in selected for f in p["env_keys"]}
    mode, embedder = data["mode"], data["embedder"]
    features = data["features"]
    if (mode not in ("", "local", "hybrid", "cloud") or
            embedder not in ("", "local", "ollama", "openai", "gemini", "dashscope") or
            any(name not in optional_deps.OPTIONAL for name in features)):
        raise ValueError("Invalid Agent options")
    for key, value in data["keys"].items():
        if key not in allowed or not isinstance(value, str) or any(c in value for c in "\r\n\0"):
            raise ValueError("Invalid key field")

    def read(path, default):
        obj = json.loads(path.read_text(encoding="utf-8-sig")) if path.is_file() else default
        if not isinstance(obj, dict):
            raise ValueError("Invalid configuration")
        return obj

    local = root / "config/mcp.local.json"
    settings = root / "config/settings.local.json"
    config = read(presets.active_config(root), {"servers": {}})
    if not isinstance(config.get("servers"), dict):
        raise ValueError("Invalid server configuration")
    merged, status = presets.merge(config, selected, root=root)
    prefs = read(settings, {})
    if mode:
        prefs.setdefault("execution", {})["mode"] = mode
    if embedder:
        prefs.setdefault("memory", {}).setdefault("embedder", {})["preset"] = embedder

    local.parent.mkdir(exist_ok=True)
    for key, value in data["keys"].items():
        aliases = [key, "GOOGLE_API_KEY"] if key == "GEMINI_API_KEY" else [key]
        if value.strip() and not any(saved.get(k) or os.getenv(k) for k in aliases):
            set_key(env, key, value.strip(), quote_mode="never")
    if mode or embedder:
        settings.write_text(json.dumps(prefs, indent=2) + "\n", encoding="utf-8")
    if selected and (not local.exists() or "added" in status.values()):
        local.write_text(json.dumps(merged, indent=2) + "\n", encoding="utf-8")
    pending = "needs_bundle" in status.values()
    for name in features:
        optional_deps.write_choice(name, True, root / "config/optional_deps.json")
        if not optional_deps.installed(name) and optional_deps.install(name):
            pending = True
    recipes = [p["id"] for p in selected if p["setup"]]
    if recipes and data.get("recipes") is True:
        result = subprocess.run([sys.executable, "scripts/mcp_presets.py", "--config", str(local),
                                 "setup", *recipes], cwd=root)
        if result.returncode:
            pending = True
    return pending


if __name__ == "__main__":
    try:
        root = Path(__file__).resolve().parents[1]
        if "--catalog" in sys.argv:
            print(json.dumps(desktop_catalog(root)))
        elif "--desktop" in sys.argv:
            pending = configure_desktop(root, json.loads(sys.stdin.buffer.read()))
            print("SPACES_SETUP_PENDING" if pending else "SPACES_SETUP_OK")
        else:
            configure(root)
    except (ValueError, OSError) as exc:
        sys.exit(f"Agent setup failed: {exc}")
    except (EOFError, getpass.GetPassWarning):
        print("Interactive input unavailable. Finish setup in Settings > Spaces > Agent.")
