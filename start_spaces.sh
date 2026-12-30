#!/bin/sh
set -eu
cd "$(dirname "$0")/desktop"
if ! command -v npm >/dev/null; then
    echo 'Install Node.js 22.12 or newer to launch Spaces Desktop.' >&2
    exit 1
fi
if [ ! -x node_modules/.bin/electron ]; then npm ci --no-audit --no-fund; fi
exec npm start -- "$@"
