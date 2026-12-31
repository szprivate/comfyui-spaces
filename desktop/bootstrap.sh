#!/bin/sh
# Runs before Electron is available. Keep Node private to this checkout.
set -eu
need_node=$1
runtime=$2
message='Download the desktop runtime for Spaces? Setup will open when the download finishes.'
if [ "$need_node" = yes ]; then
    message='Install a private copy of Node.js 24 and download Electron? Setup will open when the downloads finish.'
fi
os=$(uname -s)
if [ "$os" = Darwin ]; then
    osascript -e "display dialog \"$message\" with title \"Spaces Desktop\" buttons {\"Cancel\",\"Continue\"} default button 2 cancel button 1" >/dev/null
elif command -v zenity >/dev/null && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    zenity --question --title='Spaces Desktop' --text="$message" --ok-label=Continue
fi
mkdir -p ../.spaces-tools
tmp=$(mktemp -d ../.spaces-tools/setup.XXXXXXXX)
cleanup() {
    if [ -n "${notice:-}" ]; then kill "$notice" 2>/dev/null || :; fi
    rm -rf "$tmp"
}
trap cleanup EXIT
if [ "$os" = Darwin ]; then
    osascript -e 'display dialog "Preparing Spaces Desktop… Downloads may take a few minutes." buttons {"Hide"} giving up after 900' &
    notice=$!
elif command -v zenity >/dev/null && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    zenity --progress --pulsate --no-cancel --title='Spaces Desktop' --text='Downloading desktop runtime…' < /dev/null &
    notice=$!
fi
install_runtime() {
    if [ "$need_node" = yes ]; then
        case "$os-$(uname -m)" in
            Darwin-arm64) target=darwin-arm64; sha=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
            Darwin-x86_64) target=darwin-x64; sha=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
            Linux-aarch64|Linux-arm64) target=linux-arm64; sha=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8 ;;
            Linux-x86_64) target=linux-x64; sha=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937 ;;
            *) echo 'Install Node.js 22.12 or newer for this platform.' >&2; exit 1 ;;
        esac
        curl --fail --location --proto '=https' --retry 2 -o "$tmp/node.tar.gz" "https://nodejs.org/dist/v24.24.0/node-v24.24.0-$target.tar.gz"
        if command -v sha256sum >/dev/null; then actual=$(sha256sum "$tmp/node.tar.gz")
        else actual=$(shasum -a 256 "$tmp/node.tar.gz"); fi
        [ "${actual%% *}" = "$sha" ] || { echo 'Node.js checksum mismatch.' >&2; exit 1; }
        tar -xzf "$tmp/node.tar.gz" -C "$tmp"
        [ ! -e "$runtime" ] || { echo "Check the incomplete runtime at $runtime" >&2; exit 1; }
        mv "$tmp/node-v24.24.0-$target" "$runtime"
        PATH="$runtime/bin:$PATH"; export PATH
    fi
    if [ ! -x node_modules/.bin/electron ]; then npm ci --no-audit --no-fund; fi
    node -e 'require("electron")'
}
log="$PWD/../.spaces-tools/setup.log"
set +e
( set -e; install_runtime ) >"$log" 2>&1
rc=$?
set -e
if [ "$rc" != 0 ]; then
    cat "$log" >&2
    if [ "$os" = Darwin ]; then
        osascript -e 'display alert "Desktop setup failed" message "See .spaces-tools/setup.log in the Spaces folder."'
    elif command -v zenity >/dev/null; then
        zenity --error --text='Desktop setup failed. See .spaces-tools/setup.log in the Spaces folder.'
    fi
    exit "$rc"
fi
