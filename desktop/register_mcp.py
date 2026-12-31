"""Register Spaces in user-scoped client settings. Never echo client configuration."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import tomllib


def read(path):
    try:
        return path.read_bytes()
    except FileNotFoundError:
        return None


def settings(path):
    data = read(path)
    return json.loads(data) if data is not None else {}


def save(path, old, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    # Keep a client's other preferences (including credentials) private and
    # never replace a symlink or a file edited since we read it.
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
    try:
        tmp.write_bytes(content)
        if path.is_symlink() or read(path) != old:
            raise ValueError("configuration changed")
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def existing(servers, spec):
    for name, entry in servers.items():
        if isinstance(entry, dict) and all(entry.get(k) == v for k, v in spec.items()):
            return "already connected" if entry.get("enabled", True) else "existing disabled entry kept"
        if name.lower() in ("spaces", "agenty", "agenty-mcp", "comfyui-spaces"):
            return "existing entry kept"
    return None


def register(client, spec):
    path = Path(client["file"])
    old = read(path)
    text = old.decode("utf-8-sig") if old is not None else ""
    if client["id"] == "codex":
        cfg = tomllib.loads(text)
        state = existing(cfg.get("mcp_servers", {}), spec)
        if state:
            return state
        extra = "\n[mcp_servers.spaces]\n" + "".join(
            f"{k} = {json.dumps(v, ensure_ascii=False)}\n" for k, v in spec.items())
        # Inline tables cannot always be extended. Validate the entire result first.
        if tomllib.loads(text + extra)["mcp_servers"]["spaces"] != spec:
            raise ValueError("invalid server")
        save(path, old, (old or b"") + extra.encode())
    else:
        cfg = json.loads(text) if old is not None else {}
        servers = cfg.setdefault("mcpServers", {})
        state = existing(servers, spec)
        if state:
            return state
        if client["id"] == "code":
            # Use Claude Code's own writer for ~/.claude.json, which may contain
            # account state. The optional agentY plugin already supplies this server.
            plugins = settings(Path(client["settings"])).get("enabledPlugins", {})
            if any(k.lower().startswith("agenty@") and enabled for k, enabled in plugins.items()):
                return "Claude Code plugin already enabled"
            subprocess.run([*client["cli"], "mcp", "add", "--scope", "user", "--transport",
                            "stdio", "spaces", "--", spec["command"], *spec["args"]],
                           check=True, timeout=45, stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        elif client["id"] == "desktop":
            servers["spaces"] = spec
            save(path, old, (json.dumps(cfg, indent=2) + "\n").encode())
        else:
            raise ValueError("unknown client")
    return "connected"


if __name__ == "__main__":
    client = json.loads(sys.stdin.buffer.read())
    spec = {"command": sys.executable,
            "args": ["-I", str(Path(__file__).with_name("spaces_mcp.py")), sys.argv[1]]}
    try:
        print(register(client, spec))
    except subprocess.SubprocessError:
        print("could not register. Check the Claude CLI and retry")
    except (ValueError, KeyError, TypeError, AttributeError, OSError):
        print("could not update settings. Check the client configuration and retry")
