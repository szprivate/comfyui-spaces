# History

[Home](../index.md)

<img src="../images/history.png" alt="The History panel with three groups" width="220" align="right">

The History panel (**Window → History**) collects every render from every tab: 100 items by default, up to 500 (set under History options **•••**). It is kept across page reloads and ComfyUI restarts. Clicking a thumbnail shows it in the tab it was created in.

### Where the History is saved

The History, its groups and their order (with the open tabs and the panel layout) are saved in two places: in the browser, and as a file in ComfyUI's user folder, `user/<user>/imageviewer/viewer_state.json` (`default` unless ComfyUI runs with several users). Normally the viewer opens the newer copy. For AYON shots, Spaces Desktop opens the ComfyUI file whenever available. The file is what brings the History back when ComfyUI comes up on another address or port, or in another browser; a launcher that gives each project its own user folder (`--user-directory`) gets a History per project. The file is written about once a second while you work, atomically, and the copy before it is kept as `viewer_state.prev.json`.

Open the context menu to see the restore source, server and filename. If a newer Electron copy conflicts with an AYON file, **Download local History copy** saves that copy as JSON. For AYON shots, repeated autosaves with an empty or unchanged History preserve an existing `.prev.json` backup.

If the counter shows items but every group is collapsed, click **Show … hidden items** to expand them. Desktop keeps AYON History entries when their files are offline.

Spaces Desktop follows the active workflow. Each AYON project, folder and task has its own History, tabs and layout in a `viewer_state.ayon_…json` file. Hover over the context button to see which History is open and its filename. A warning appears if unsaved changes block the switch. Save or close those tabs to continue.

Click **Pin** beside **Set context** to keep the current History, tabs and layout while you switch ComfyUI workflows. This also works for shared History. Click **Pin** again to follow the active workflow. Each workflow keeps its own output settings. Applying a new context explicitly changes the pinned selection.

[Automation](automation.md) pins the current History when you enter the tab and releases that pin when you leave. A pin you set yourself stays on across tabs for this session.

In Desktop, **Automatic** opens the one saved AYON History matching the shot and any sequence or task you entered. If several match, select one in **Saved AYON History**. **Manual history only** keeps the separate manual History accessible. Switching between them leaves their contents separate.

To reopen an existing History, click the context button, choose **Saved AYON History**, check **Task** and click **Apply**. Save the workflow to remember the selection. With an active AYON node you can switch tasks within its project and folder. Choose **Follow AYON task** to undo a task override. This changes only the viewer context.

Workflows without a shot share a History within the same ComfyUI user profile. Check **Set context** in the top bar and save the workflow to keep a manual shot assignment.

## Groups

The **ComfyUI** group collects [new media from other save nodes](viewer.md#loading-media) in this session. Spaces Save uses its own `group` input, and the Agent can group renders by stage. The most recently used group appears first, with its newest items at the top.

| Action | Input |
|---|---|
| Collapse a group | Click its heading |
| Reorder groups | Drag a heading up or down |
| Move thumbnails to a group | Drag them onto the heading, or right-click ▸ **Move to group** |
| Rename a group | ✎ on the heading, or right-click it; an existing name merges both groups |

## Navigation

| Action | Input |
|---|---|
| Newer / older | <kbd>↑</kbd> / <kbd>↓</kbd> |
| Multi-select | Click the first item, then **Shift**-click the last for a range. **Ctrl**-click (**Cmd** on Mac) toggles individual items. Hold **Ctrl** or **Cmd** with **Shift** to add another range. |
| Compare | Select two or more items and press <kbd>C</kbd> ([Comparing](viewer.md#comparing)) |
| Remove from History | <kbd>Shift</kbd>+<kbd>Delete</kbd> or right-click ▸ **Remove**; the file on disk is kept |
| Clear | History options **••• → Clear History** |

## Thumbnail actions

- **Drag onto the canvas** to create a loader node (one per selected item), or onto an existing loader to replace its file.
- **Drag into a cut, a Paint canvas, a 3D scene** or the agentY chat.
- **Right-click**: copy path, remove, move to group, **Convert Footage** for films (alpha matte, SDR to HDR, reframe, upscale), **Destutter…** for films (finds stalled or repeated frames and rebuilds only those; Find lists them (a click on one moves the playhead there), Rebuild puts the mended film beside the original - same frame count and sound, written to `output/destutter/`; see [Destutter](nodes.md#destutter)), **Show dependencies** ([Dependencies](dependencies.md)), **Load workflow**, **Edit in Paint** / **Edit in Motion**, and with agentY the tags and approvals ([Working with agentY](agentY.md)).

Items whose file has been deleted are removed once the server has confirmed it twice. Duplicate renders are kept once.
