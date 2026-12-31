"""Spaces installer. No arguments runs the ComfyUI Manager post-install hook."""
import argparse
import hashlib
from importlib import metadata, util
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
AGENT = ROOT / "agentY"
VENV = AGENT / ".venv"
AGENT_PY = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
HOST = ROOT / "agentY-comfyuiConnect" / ".agenty_host.json"
LEGACY = ("ComfyUI-ImageViewer", "ComfyUI-SZToolset", "agentY-comfyuiConnect", "ComfyUI-bEpicWorlds")


def run(*args, cwd=ROOT, capture=False):
    result = subprocess.run(args, cwd=cwd, check=True, text=True,
                            stdout=subprocess.PIPE if capture else None)
    if capture:
        return result.stdout.strip()


def preflight():
    if Path(sys.prefix).resolve() == VENV.resolve():
        raise RuntimeError("Use ComfyUI's Python to run Spaces setup, not the Agent environment.")
    if ROOT.parent.name.lower() == "custom_nodes":
        duplicates = [p.name for p in ROOT.parent.iterdir()
                      if p.name.lower() in {n.lower() for n in LEGACY} and (p / "__init__.py").is_file()]
        if duplicates:
            raise RuntimeError("Move duplicate extensions outside custom_nodes before setup: "
                               + ", ".join(sorted(duplicates)))
    for path in ("requirements.txt", "ComfyUI-ImageViewer/install.py", "agentY/scripts/sync_deps.py",
                 "agentY-core/pyproject.toml", "agentY-mcp/src/mcp_server.py",
                 "ComfyUI-SZToolset/__init__.py", "agentY-comfyuiConnect/__init__.py"):
        if not (ROOT / path).is_file():
            raise RuntimeError(f"Incomplete Spaces checkout. Missing {path}")


def check_assets(repair):
    # Archives can be used without Git when they include the actual colour tables.
    entries = (ROOT / "checks/luts.sha256").read_text(encoding="utf-8").splitlines()
    if not entries:
        raise RuntimeError("Empty colour table manifest")
    missing = []
    for line in entries:
        expected, name = line.split("  ", 1)
        path = ROOT / name
        if not path.is_file() or path.stat().st_size == 0:
            missing.append(name)
            continue
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            if stream.peek(64).startswith(b"version https://git-lfs.github.com/spec/"):
                missing.append(name)
                continue
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest() != expected:
            raise RuntimeError(f"Modified or corrupt colour table: {name}. Restore it before setup.")
    if missing:
        if repair and (ROOT / ".git").exists() and shutil.which("git-lfs"):
            run("git", "lfs", "install", "--local", "--skip-repo")
            run("git", "lfs", "pull", "--include=ComfyUI-SZToolset/ocio/luts/**")
            return check_assets(False)
        raise RuntimeError(f"{len(missing)} colour tables unavailable, including {missing[0]}. "
                           "Use a Git LFS checkout or an archive containing the full assets.")
    print(f"Verified {len(entries)} OCIO colour tables.", flush=True)


def install_base():
    if util.find_spec("pip"):
        run(sys.executable, "-m", "pip", "install", "-r", "requirements.txt")
    elif shutil.which("uv"):
        run("uv", "pip", "install", "--python", sys.executable, "-r", "requirements.txt")
    else:
        raise RuntimeError("Install pip for the ComfyUI interpreter or put uv on PATH.")


def check_base():
    try:
        from packaging.requirements import Requirement
    except ImportError as error:
        raise RuntimeError("Missing packaging. Run install with ComfyUI's Python.") from error
    missing = []
    for line in (ROOT / "requirements.txt").read_text().splitlines():
        line = line.partition("#")[0].strip()
        if not line:
            continue
        req = Requirement(line)
        if req.marker and not req.marker.evaluate():
            continue
        try:
            if metadata.version(req.name) not in req.specifier:
                missing.append(line)
        except metadata.PackageNotFoundError:
            missing.append(line)
    if missing:
        raise RuntimeError("Run install with ComfyUI's Python. Missing or outdated: " + ", ".join(missing))


def ensure_windows_uv():
    """Portable Python lacks venv. Keep a private uv for the Agent and its sync script."""
    if shutil.which("uv"):
        return
    tools = ROOT / ".spaces-tools"
    candidates = [tools / folder / "uv.exe" for folder in ("Scripts", "bin")]
    if not any(path.is_file() for path in candidates):
        if not util.find_spec("pip"):
            raise RuntimeError("Install uv or enable pip in ComfyUI's Python, then retry.")
        print("Installing uv locally for the isolated Agent environment.", flush=True)
        run(sys.executable, "-m", "pip", "install", "--target", tools, "--upgrade", "uv")
    exe = next((path for path in candidates if path.is_file()), None)
    if not exe:
        raise RuntimeError("Could not locate uv.exe. Install uv on PATH and retry.")
    os.environ["PATH"] = str(exe.parent) + os.pathsep + os.environ.get("PATH", "")


def setup_agent(python, check=False):
    if os.name == "nt" and not check and not python:
        ensure_windows_uv()
    if not AGENT_PY.is_file():
        if check or VENV.exists():
            raise RuntimeError(f"Missing {AGENT_PY}. Check the Agent environment before continuing.")
        if shutil.which("uv"):
            run("uv", "venv", "--python", python or "3.12", VENV)
        else:
            run(python or sys.executable, "-m", "venv", VENV)
    if not (VENV / "pyvenv.cfg").is_file():
        raise RuntimeError("Run setup with ComfyUI's Python and a separate agentY/.venv.")
    if check:
        run(AGENT_PY, "scripts/check_env.py", "--quiet", cwd=AGENT)
        return
    run(AGENT_PY, "scripts/sync_deps.py", "--strict", cwd=AGENT)
    # The connector may already point to an external installation or a custom port.
    if not HOST.exists():
        with HOST.open("x", encoding="utf-8") as stream:
            json.dump({"project_root": str(AGENT)}, stream)
    else:
        print("Keeping existing Agent host registration.")


def update(args):
    if not (ROOT / ".git").exists():
        raise RuntimeError("Updating requires a Git checkout of Spaces.")
    if run("git", "status", "--porcelain", "--untracked-files=no", capture=True):
        raise RuntimeError("Tracked files have local changes. Preserve them before updating.")
    branch = run("git", "branch", "--show-current", capture=True)
    if not branch:
        raise RuntimeError("Check out a branch with a configured upstream before updating.")
    remote = run("git", "for-each-ref", "--format=%(upstream:remotename)",
                 f"refs/heads/{branch}", capture=True)
    if not remote or remote == ".":
        raise RuntimeError(f"No remote tracking branch for {branch}. Configure an upstream first.")
    run("git", "fetch", "--no-tags", remote)
    old = run("git", "rev-parse", "HEAD", capture=True)
    new = run("git", "rev-parse", "@{upstream}", capture=True)
    if old != new:
        if subprocess.run(["git", "merge-base", "--is-ancestor", old, new], cwd=ROOT).returncode:
            raise RuntimeError("Local branch is ahead or diverged. No changes applied.")
        for path in ("install.py", "SOURCES", "checks/luts.sha256", "requirements.txt"):
            run("git", "cat-file", "-e", f"{new}:{path}")
        if not shutil.which("git-lfs"):
            raise RuntimeError("Install Git LFS before updating Spaces.")
        run("git", "lfs", "install", "--local", "--skip-repo")
        run("git", "lfs", "fetch", remote, new)
        print(f"Updating {branch} from {old} to {new}", flush=True)
        run("git", "merge", "--ff-only", "--no-overwrite-ignore", new)
    else:
        print(f"{branch} is current. Checking installation.")
    # Run the new installer, including changes to its dependency and asset checks.
    try:
        run(sys.executable, ROOT / "install.py", "install", *args)
    except subprocess.CalledProcessError:
        print(f"Setup failed at {new}. Previous revision: {old}. Fix setup and rerun install.",
              file=sys.stderr)
        raise


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("install", "update", "check", "agent"), nargs="?")
    parser.add_argument("--agent", action="store_true", help="Include the isolated Agent host")
    parser.add_argument("--agent-python", help="Python executable for a new Agent environment")
    parser.add_argument("--devices", action="store_true", help="Set up Quest USB tools")
    parser.add_argument("--non-interactive", action="store_true", help="Skip Agent key and MCP prompts")
    opts = parser.parse_args(argv)
    if opts.agent_python and not opts.agent:
        parser.error("--agent-python requires --agent")
    if opts.action == "check" and (opts.devices or opts.agent_python):
        parser.error("check only accepts --agent")
    preflight()
    if opts.action == "agent":
        setup_agent(opts.agent_python)
        return
    if opts.action == "update":
        flags = []
        if opts.agent or AGENT_PY.is_file():
            flags.append("--agent")
        if opts.agent_python:
            flags.extend(["--agent-python", opts.agent_python])
        if opts.devices:
            flags.append("--devices")
        update(flags + ["--non-interactive"])
        return
    check_assets(opts.action != "check")
    if opts.action == "install":
        install_base()
    if opts.action:
        check_base()
    if opts.agent:
        setup_agent(opts.agent_python, check=opts.action == "check")
        if opts.action == "install" and not opts.non_interactive and sys.stdin and sys.stdin.isatty():
            run(AGENT_PY, "-m", "scripts.spaces_setup", cwd=AGENT)
    if opts.action is None or opts.devices:
        runpy.run_path(str(ROOT / "ComfyUI-ImageViewer/install.py"), run_name="__main__")
    print("Spaces checks passed." if opts.action == "check" else "Spaces setup complete. Restart ComfyUI.")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Spaces: {error}")
