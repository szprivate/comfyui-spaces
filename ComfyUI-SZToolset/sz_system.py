"""Spaces System: the canvas-menu actions that act on the server itself.

Clearing VRAM/RAM needs nothing here -- the JS calls ComfyUI's own /free
endpoint, which parks the request as a queue flag so the unload happens on the
worker thread between jobs instead of underneath a running one.

Rebooting has no built-in route, so it lives here. The hard part is not the
re-exec, it is working out what to re-exec WITH: see _launch_command below.
"""
import asyncio
import logging
import os
import shutil
import sys

from aiohttp import web
from server import PromptServer

# Content types a cross-origin <form method=POST> is allowed to send without a
# CORS preflight. This route reads no body, so an attacker would need nothing
# but the URL to reboot the server; anything a form can send is refused. (The
# same reason ComfyUI-Manager gates /manager/reboot this way.)
_SIMPLE_FORM_CONTENT_TYPES = frozenset({
    "application/x-www-form-urlencoded",
    "multipart/form-data",
    "text/plain",
})

_PATHS_FLAG = "--extra-model-paths-config"
_COPY_PREFIX = ".sz_reboot_"

# Set at import, while the launcher's files are still on disk.
_LAUNCH_ARGV = []
_LAUNCH_NOTES = []


def _preserve_paths_config(path):
    """Return a path to this model-paths YAML that will still exist at reboot.

    ComfyUI is frequently started by a wrapper that writes this YAML to a temp
    file and deletes it as soon as the server is up. Re-exec'ing with the
    original path would then die in load_extra_path_config(), which opens the
    file without a guard -- the reboot button would take the server down for
    good. So the file is copied now, while it is still there.

    The copy goes next to the original: load_extra_path_config() resolves
    relative entries against the YAML's own directory, so moving it elsewhere
    would silently repoint every relative model path.
    """
    if not os.path.isfile(path):
        return None

    directory, name = os.path.split(os.path.abspath(path))
    # After one reboot the argv already names a copy. Copying that again would
    # add a second prefix, and the name would grow with every reboot until it
    # ran into the path length limit -- so a copy is simply reused.
    if name.startswith(_COPY_PREFIX):
        return path

    copy = os.path.join(directory, _COPY_PREFIX + name)
    try:
        shutil.copyfile(path, copy)
        return copy
    except OSError:
        # A read-only directory is not fatal -- the original may well outlive
        # the server, in which case reusing it as-is is exactly right.
        return path


def _launch_command():
    """The command line that relaunches this ComfyUI, with its paths made safe.

    sys.orig_argv carries the interpreter's own flags (ComfyUI is normally
    started with -s), which rebuilding from sys.executable + sys.argv drops.
    """
    argv = list(getattr(sys, "orig_argv", None) or [sys.executable] + sys.argv)
    out, notes = [], []

    i = 0
    while i < len(argv):
        arg = argv[i]
        i += 1

        # The standalone launcher adds this itself; passing it to a bare
        # python re-exec makes ComfyUI act as if it were still under the
        # launcher (it opens a browser tab, among other things).
        if arg == "--windows-standalone-build":
            continue

        if arg.startswith(f"{_PATHS_FLAG}="):
            kept = _preserve_paths_config(arg.split("=", 1)[1])
            if kept:
                out.append(f"{_PATHS_FLAG}={kept}")
            else:
                notes.append(arg.split("=", 1)[1])
            continue

        if arg != _PATHS_FLAG:
            out.append(arg)
            continue

        # nargs='+': every following value up to the next flag belongs to it.
        values = []
        while i < len(argv) and not argv[i].startswith("-"):
            kept = _preserve_paths_config(argv[i])
            if kept:
                values.append(kept)
            else:
                notes.append(argv[i])
            i += 1
        if values:
            out.append(_PATHS_FLAG)
            out.extend(values)

    return [_quote(a) for a in out], notes


def _quote(arg):
    """Quote an argument that os.execv would otherwise split on Windows.

    execv takes a list everywhere, but the Windows CRT flattens it back into
    one command line by joining on spaces and quotes nothing itself -- so a
    user directory with a space in it would arrive as two arguments.
    """
    if sys.platform != "win32" or not arg or arg.startswith('"'):
        return arg
    return f'"{arg}"' if " " in arg or "\t" in arg else arg


try:
    _LAUNCH_ARGV, _LAUNCH_NOTES = _launch_command()
    for _missing in _LAUNCH_NOTES:
        logging.warning(
            "[Spaces System] extra model paths config '%s' is already gone; a "
            "reboot from the canvas menu will start without it.", _missing)
except Exception as e:  # pragma: no cover - never break the import
    logging.warning("[Spaces System] could not snapshot the launch command: %s", e)


def _restart():
    """Replace this process with a fresh ComfyUI. Does not return."""
    # ComfyUI-Manager wraps stdout to tee the console into a log file; letting
    # go of it keeps the successor from inheriting a half-written handle.
    try:
        sys.stdout.close_log()
    except Exception:
        pass

    # Under comfy-cli the session wrapper does the relaunching -- it watches
    # for this file and restarts us after we exit.
    session = os.environ.get("__COMFY_CLI_SESSION__")
    if session:
        try:
            with open(session + ".reboot", "w"):
                pass
            print("\n[Spaces System] Restarting...\n", flush=True)
            os._exit(0)
        except OSError as e:
            logging.error("[Spaces System] comfy-cli restart failed (%s); "
                          "falling back to a direct relaunch.", e)

    print(f"\n[Spaces System] Restarting: {_LAUNCH_ARGV}\n", flush=True)
    try:
        os.execv(sys.executable, _LAUNCH_ARGV)
    except Exception as e:
        # execv has replaced nothing if it raised, so the server is still up
        # and can report the failure on the next request.
        logging.error("[Spaces System] restart failed: %s", e)


try:
    @PromptServer.instance.routes.post("/sztoolset/system/reboot")
    async def _sz_reboot(request):
        """Restart the ComfyUI process with the arguments it was started with."""
        if request.content_type in _SIMPLE_FORM_CONTENT_TYPES:
            return web.Response(status=400, text="Use application/json.")

        if not _LAUNCH_ARGV:
            return web.json_response(
                {"status": "error",
                 "message": "The launch command could not be determined."},
                status=500)

        # Answer first, restart a moment later: once execv fires there is no
        # process left to write a response, and the UI would only see a dead
        # socket it cannot tell apart from a crash. The delay has to outlast
        # the write, which is not always to a client on this machine.
        asyncio.get_running_loop().call_later(0.5, _restart)
        return web.json_response({
            "status": "ok",
            "command": _LAUNCH_ARGV,
            "dropped_configs": _LAUNCH_NOTES,
        })
except Exception as e:  # pragma: no cover - registration guard (e.g. reload)
    print(f"[Spaces System] failed to register the reboot route: {e}")
