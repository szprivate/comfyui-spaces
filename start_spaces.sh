#!/bin/sh
set -eu
cd "$(dirname "$0")/desktop"
runtime="$PWD/../.spaces-tools/node-v24.24.0"
if [ -x "$runtime/bin/node" ]; then PATH="$runtime/bin:$PATH"; export PATH; fi
if ! command -v npm >/dev/null || ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(+(a<22||a===22&&b<12))' 2>/dev/null; then
    need_node=yes
else
    need_node=no
fi
if [ "$need_node" = yes ] || [ ! -x node_modules/.bin/electron ] ||
   { [ -z "${ELECTRON_OVERRIDE_DIST_PATH:-}" ] && [ ! -s node_modules/electron/path.txt ]; }; then
    sh ./bootstrap.sh "$need_node" "$runtime"
    if [ "$need_node" = yes ]; then PATH="$runtime/bin:$PATH"; export PATH; fi
fi
SPACES_NODE_VERSION=$(node -v)
export SPACES_NODE_VERSION
exec npm start -- "$@"
