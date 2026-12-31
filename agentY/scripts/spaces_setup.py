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


def _key_names(root):
    """Report names only, including before the Agent's dotenv dependency is available."""
    path = root / ".env"
    try:
        from dotenv import dotenv_values
    except ImportError:
        saved = {}
        if path.is_file():
            for line in path.read_text(encoding="utf-8-sig").splitlines():
                key, _, value = line.strip().removeprefix("export ").partition("=")
                saved[key.strip()] = value.strip().strip("'\"")
    else:
        saved = dotenv_values(path, interpolate=False)
    names = {k for source in (saved, os.environ) for k, v in source.items() if v}
    if "GOOGLE_API_KEY" in names:
        names.add("GEMINI_API_KEY")
    return names


def _plugin_installed():
    base = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
    try:
        data = json.loads((base / "plugins/installed_plugins.json").read_text(encoding="utf-8-sig"))
        return any(k.lower().startswith("agenty@") and bool(v) for k, v in data["plugins"].items())
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return False


def desktop_catalog(root):
    """Refresh install state without returning keys, server options or environment values."""
    from scripts import optional_deps

    def read(path):
        data = json.loads(path.read_text(encoding="utf-8-sig")) if path.is_file() else {}
        if not isinstance(data, dict):
            raise ValueError("Invalid Agent settings")
        return data

    names = _key_names(root)
    prefs = read(root / "config/settings.local.json")
    mode = prefs.get("execution", {}).get("mode", "local")
    embedder = prefs.get("memory", {}).get("embedder", {}).get("preset", "")
    servers = read(presets.active_config(root)).get("servers", {})
    catalog = []
    allowed = set(KEYS.values())
    for p in presets.load_catalog():
        server = servers.get(p["id"])
        state = ""
        if isinstance(server, dict):
            if not server.get("enabled", True):
                state = "Disabled"
            elif presets.needs_bundle(server, root):
                state = "Missing bundle"
            else:
                state = "Configured"
        allowed.update(f["key"] for f in p["env_keys"])
        catalog.append({"id": p["id"], "name": p["name"], "description": p["description"],
                        "fields": [{"key": f["key"], "label": f.get("label") or f["key"]}
                                   for f in p["env_keys"]], "recipe": bool(p["setup"]), "state": state})
    known = {p["id"] for p in catalog}
    agent_env = Path(sys.prefix).resolve() == (root / ".venv").resolve()
    installed = [key for key in optional_deps.OPTIONAL
                 if (_plugin_installed() if key == "claude_code_plugin"
                     else agent_env and optional_deps.installed(key))]
    return {"providers": KEYS, "tools": catalog, "savedKeys": sorted(names & allowed),
            "otherServers": [name for name in servers if name not in known],
            "mode": mode if mode in ("local", "cloud", "hybrid") else "",
            "embedder": embedder if embedder in ("local", "ollama", "openai", "gemini", "dashscope") else "",
            "installed": installed,
            "features": {key: value["label"] for key, value in optional_deps.OPTIONAL.items()}}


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
    # A configured tool may still need a credential. Accept its key without
    # selecting it for installation again or running its setup recipe.
    for name in config["servers"]:
        if name in catalog:
            allowed.update(f["key"] for f in catalog[name]["env_keys"])
    for key, value in data["keys"].items():
        if key not in allowed or not isinstance(value, str) or any(c in value for c in "\r\n\0"):
            raise ValueError("Invalid key field")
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
