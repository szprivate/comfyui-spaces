// Spaces System: "Clear VRAM", "Clear RAM" and "Reboot ComfyUI" on the canvas
// right-click menu (and as commands, so they can be given a keybinding in
// Settings > Keybindings).
//
// Clearing memory goes through ComfyUI's own /free endpoint rather than
// touching torch from a request handler: /free only raises a flag on the
// prompt queue, and the worker thread acts on it between jobs, so nothing is
// ever unloaded out from under a running workflow. That is also why the two
// clears report what they actually managed to free instead of claiming
// success -- the work happens elsewhere, a moment later.
//
// The frontend collects menu items from every extension's getCanvasMenuItems()
// hook (frontend >= 1.16); `null` is a separator.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

// How long to let the worker thread get to the flag before measuring. It is
// woken immediately by set_flag, but unload_all_models + gc.collect take a
// moment on a full card.
const SETTLE_MS = 1200;

const REBOOT_POLL_MS = 2000;
const REBOOT_TIMEOUT_MS = 300000; // 5 min: a cold start pulls in torch again
// How long to wait for the old process to actually go down. execv can still
// fail after we have answered 200 -- if it does, the server never dies.
const REBOOT_SHUTDOWN_MS = 20000;

function toast(severity, summary, detail, life = 4000) {
    const add = app.extensionManager?.toast?.add;
    if (add) app.extensionManager.toast.add({ severity, summary, detail, life });
    else console.log(`[Spaces System] ${summary}${detail ? ` -- ${detail}` : ""}`);
}

function gib(bytes) {
    return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Free bytes right now, or null when the server won't say.
async function freeMemory() {
    try {
        const stats = await (await api.fetchApi("/system_stats")).json();
        return {
            vram: (stats.devices ?? [])
                .filter((d) => d.type !== "cpu")
                .reduce((sum, d) => sum + (d.vram_free ?? 0), 0),
            ram: stats.system?.ram_free ?? 0,
        };
    } catch (e) {
        return null;
    }
}

// POST /free and report the change in whichever pool this action targets.
// `free_memory` also drops the node output cache, and ComfyUI treats that as
// implying an unload -- so "Clear RAM" clears VRAM too, and is the superset.
async function clearMemory({ label, freeCache, pool }) {
    const before = await freeMemory();

    let response;
    try {
        response = await api.fetchApi("/free", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ unload_models: true, free_memory: freeCache }),
        });
    } catch (e) {
        toast("error", label, `Could not reach the server: ${e.message}`);
        return;
    }
    if (!response.ok) {
        toast("error", label, `Server returned ${response.status}.`);
        return;
    }

    await sleep(SETTLE_MS);
    const after = await freeMemory();
    if (!before || !after) {
        toast("info", label, "Requested.");
        return;
    }

    const freed = after[pool] - before[pool];
    // A workflow running alongside this can allocate while we measure, so a
    // negative delta says nothing went wrong -- only that the reading moved
    // the other way.
    toast(
        "success",
        label,
        freed > 0
            ? `Freed ${gib(freed)}, ${gib(after[pool])} now free.`
            : `${gib(after[pool])} free.`
    );
}

async function serverIsUp() {
    try {
        return (await api.fetchApi("/system_stats", { cache: "no-store" })).ok;
    } catch (e) {
        return false;
    }
}

// Watch the server down and back up again, then reload -- otherwise the UI is
// left talking to a socket that has gone away.
async function waitForServer() {
    // Down first. Waiting only for "up" would match the server we just asked
    // to quit, and a restart that never happened would look like one that did.
    const shutdownBy = Date.now() + REBOOT_SHUTDOWN_MS;
    while (await serverIsUp()) {
        if (Date.now() > shutdownBy) {
            toast("error", "Reboot ComfyUI",
                  "The server is still running -- the restart did not take. " +
                  "See the ComfyUI console.", 15000);
            return;
        }
        await sleep(500);
    }

    const deadline = Date.now() + REBOOT_TIMEOUT_MS;
    while (Date.now() < deadline) {
        await sleep(REBOOT_POLL_MS);
        if (await serverIsUp()) {
            window.location.reload();
            return;
        }
    }
    toast("warn", "Reboot ComfyUI",
          "The server has not come back yet. Reload once it has.", 15000);
}

async function reboot() {
    let queued = 0;
    try {
        const q = await api.getQueue();
        queued = (q.Running?.length ?? 0) + (q.Pending?.length ?? 0);
    } catch (e) {
        // Not knowing is not a reason to refuse; the confirm still asks.
    }

    const message = queued
        ? `Restart the ComfyUI server? ${queued} job${queued > 1 ? "s" : ""} ` +
          `will be lost, and unsaved workflow changes with them.`
        : "Restart the ComfyUI server? Unsaved workflow changes will be lost.";

    const confirm = app.extensionManager?.dialog?.confirm;
    const ok = confirm
        ? await app.extensionManager.dialog.confirm({
              title: "Reboot ComfyUI",
              message,
              type: "default",
          })
        : window.confirm(message);
    if (!ok) return;

    let response;
    try {
        response = await api.fetchApi("/sztoolset/system/reboot", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
        });
    } catch (e) {
        // The route answers before it restarts, so a dead connection here
        // means the request never landed -- not that the reboot began.
        toast("error", "Reboot ComfyUI", `Could not reach the server: ${e.message}`);
        return;
    }

    // A refusal comes back as an error page rather than our JSON.
    let payload = null;
    try {
        payload = await response.json();
    } catch (e) {
        // Left null; the status below is what gets reported.
    }
    if (!response.ok || payload?.status !== "ok") {
        toast("error", "Reboot ComfyUI",
              payload?.message ?? `Server returned ${response.status}.`, 10000);
        return;
    }

    // The server drops these when the file they name is gone (a launcher that
    // writes them to a temp file and deletes it). Say so -- the restarted
    // ComfyUI will be missing those model directories.
    if (payload.dropped_configs?.length) {
        toast("warn", "Reboot ComfyUI",
              `Restarting without ${payload.dropped_configs.length} extra model ` +
              `path config(s); the file(s) no longer exist.`, 10000);
    }

    toast("info", "Reboot ComfyUI", "Restarting -- the page reloads when it is back.",
          REBOOT_TIMEOUT_MS);
    waitForServer();
}

const ACTIONS = [
    {
        id: "sztoolset.system.clearVram",
        content: "Clear VRAM",
        label: "Spaces System: Clear VRAM (unload models)",
        run: () => clearMemory({ label: "Clear VRAM", freeCache: false, pool: "vram" }),
    },
    {
        id: "sztoolset.system.clearRam",
        content: "Clear RAM",
        label: "Spaces System: Clear RAM (unload models + node cache)",
        run: () => clearMemory({ label: "Clear RAM", freeCache: true, pool: "ram" }),
    },
    {
        id: "sztoolset.system.reboot",
        content: "Reboot ComfyUI",
        label: "Spaces System: Reboot ComfyUI",
        run: reboot,
    },
];

app.registerExtension({
    name: "sztoolset.SystemMenu",
    commands: ACTIONS.map((a) => ({ id: a.id, label: a.label, function: a.run })),
    getCanvasMenuItems() {
        return [null, ...ACTIONS.map((a) => ({ content: a.content, callback: a.run }))];
    },
});
