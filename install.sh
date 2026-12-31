#!/bin/sh
# Use ComfyUI's interpreter for Spaces. install.py isolates the Agent.
set -eu
root=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
# A standalone checkout starts the build installer without a Python dependency.
if [ "$(basename "$(dirname "$root")")" != custom_nodes ]; then
    exec "$root/start_spaces.sh" --install "$@"
fi
python=${COMFYUI_PYTHON:-}

if [ -z "$python" ]; then
    for env in "$root/../../.venv" "$root/../../venv" "${VIRTUAL_ENV:-}" "${CONDA_PREFIX:-}"; do
        [ -n "$env" ] || continue
        for name in python python3; do
            if [ -f "$env/bin/$name" ] && [ -x "$env/bin/$name" ]; then
                python="$env/bin/$name"
                break 2
            fi
        done
    done
fi

if [ ! -f "$python" ] || [ ! -x "$python" ]; then
    echo "Cannot find ComfyUI's Python. Activate its environment or set COMFYUI_PYTHON to its executable path." >&2
    exit 1
fi

# Resolve relative overrides before changing directory. Keep venv symlinks intact.
case "$python" in
    /*) ;;
    *) python="$PWD/$python" ;;
esac
cd "$root"
printf 'ComfyUI Spaces setup using %s\n' "$python"
exec "$python" -u install.py install --agent "$@"
