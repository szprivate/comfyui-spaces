#!/bin/bash
# Keep the independent launcher check for shell test runners.
set -eu
root="${1:?usage: free_port_test.sh <repo-root>}"
if grep -q 'free_port' "$root/run_agent.sh" || grep -q 'Stop-Process' "$root/run_agent.ps1"; then
    echo "Launchers must leave existing listeners alone" >&2
    exit 1
fi
echo "0 failed"
