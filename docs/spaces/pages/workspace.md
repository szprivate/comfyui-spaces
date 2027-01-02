# Panels & workspace

[Home](../index.md)

## Desktop windows

Spaces Desktop opens the workspace maximized. The default 2D Viewer shows **ComfyUI Graph** beneath the picture. Saved arrangements keep their visibility settings. To restore the default, open the Viewer and choose **Window → Reset layout**.

The menu below the tabs follows the active Space. [See the Windows window with the Graph hidden](../images/spaces-windows.png).

- **Windows and Linux** use one menu bar. Choose **Tools → Engine settings** or press **Ctrl+,**. Press **Ctrl+W** to close the focused window.
- **macOS** also has a **Spaces** menu with **Engine settings** (**Cmd+,**), **Close Window** (**Cmd+W**) and **Quit Spaces** (**Cmd+Q**).

A green chain link beside the context pin means ComfyUI is connected. A red broken link means it is offline. Hover over it for the server address. The pin beside the selector keeps the current History and tabs when you change workflows.

Click the three connected nodes (**ComfyUI Graph**) on the left rail to show or hide the live workflow. You can also choose **Window → ComfyUI Graph** or press **Ctrl+Shift+G** (**Cmd+Shift+G** on macOS). In Paint and the Comp node graph, the same shortcut ungroups the selection. Drag its divider to resize it or double-click its header to maximise. Drag the Graph header onto a second monitor or choose **••• → Move to new window**. The same live workflow moves with the panel, including unsaved edits. You can group it with other panels and return it to the main window at any time.

Drag a Spaces panel header out onto the desktop to open a new window. To move it between windows, drop the header over a visible panel in the destination window. Press **Esc** to cancel a drag. You can also use **••• → Move to new window**.

- Drag a header to the edge of another panel to split it. Drop in the centre to group the panels as tabs.
- Drag a divider to resize. Double-click a header to maximise or restore that panel within its window.
- Open **•••** to add or change a panel, move it to another window or choose **Return to main window**. Closing a secondary window returns all its panels.

Save a workspace layout to recall the window positions, splits and tabs.

![A detached ComfyUI Graph with the Return to main window command](../images/desktop-graph.png)

## The viewer window in browser mode

- Click **Spaces** in the ComfyUI action bar to show or hide the workspace.
- Spaces opens docked on the right. Click the dock button in the tab bar or press <kbd>Shift</kbd>+<kbd>D</kbd> to cycle through right, left and bottom. Drag the edge beside the canvas to resize.
- Click **Undock** to move Spaces to a separate window or tab. Dock it again to return to the same side.

## Find your way around

![Viewer with History on the left and Inspector on the right](../images/workspace-layout.jpg)

[See History in a narrow dock](../images/workspace-drawer.jpg) · Sample images from scikit-image.

- **Top left** — The **Spaces** button takes on the active space’s accent colour. Open **Spaces** to start a new Viewer, 3D, Matchmove, Comp, Paint, Edit, [Automation](automation.md) or Farm tab. Use **File → Open recent** to return to a document where available.
- **Menu bar** — The menus follow the active space. In a narrow dock, open the menu at the top left. **Window** lists available panels. **Tools** includes Queue prompt and Clear viewer temp files.
- **Left** — Open [History](history.md) or Files to find media. Search History by name or group. Use the list button to switch between thumbnails and rows. Its **•••** menu shows tag filters, retention, thumbnail size and Clear History.
- **Centre** — In Viewer, use the bar above the image for fit, zoom, channel, colour space, exposure and comparison. **Overlays** and **Framing mask** sit at the top right of the picture panel in Viewer, 3D and Comp. Edit shows only **Framing mask** there. Use the arrow beside each button for options. For a full-screen picture in the 2D Viewer, click **Full screen** in the Viewer header or press **Shift+F**. Press **Esc** to return. Click the filename below the picture to copy the path or open its folder when an absolute path is available.
- **Right** — Choose **Inspector** or **Agent** on the left tool strip to open the corresponding panel on the right. The dot shows connection and activity. An offline Agent offers **Start server** when opened.
- **Bottom** — Scrub, step, play, change speed or set keys. On narrow docks, **•••** also offers layout, overlay, sound and framing options.

Press **Ctrl+K** (**Cmd+K** on macOS) over Spaces to search commands, menus and panels. Use the arrow keys to select a result, **Enter** to run it and **Esc** to dismiss. Unavailable actions are dimmed. Change the shortcut in ComfyUI's keybinding settings.

## Left tool strip

History, Files, ComfyUI Graph (Desktop), Inspector and Agent share one strip on the left. Below these buttons, the tools follow the active Space. Hover over an icon for its name and shortcut. The active tool uses the Space’s accent colour. Close the sidebar to give the picture more room while keeping the tools visible.

- **Viewer** offers Roto, SAM3 points and boxes, and Annotate.
- **3D** offers selection, transforms, measurement, snapping and navigation. Open the **Matchmove** plate to select or add tracks, draw masks and lines, or set the ground.
- **Paint** groups related tools. Right-click a grouped icon to choose another tool.
- **Edit** offers Selection, Trim, Dynamic Trim and Blade. Snapping and cut commands stay beside the timeline.
- **Comp** adds Transform, Roto or Paint nodes. **Motion** adds text, rectangle or ellipse layers.

Hover over an icon to enlarge it and see its name. Scroll the tools on short screens. The panel pin stays at the bottom left.

## Panels

Click a sidebar icon to switch panels. Click the active icon again to close that group. Panels you split into separate areas stay independent.

- Drag a header to a panel edge to split the area. Drop it in the middle to stack panels as tabs. Drag the divider to resize.
- Open **•••** in a header to change or add a panel, duplicate a supported panel beside or below, fold it, maximise it or close it. Double-click a header to maximise or restore. Double-click a folded header to expand it.
- A duplicate has its own state. Closing a duplicate removes that instance. Closing the original puts it away until you reopen it from **Window**.
- The main picture can also move. Drag its header to an edge or use **••• → Change panel** to show another document.

## Save and restore panel layouts

Click the split-window icon between Search and Workspace options on the top bar or choose **Tools → Panel layout**.

- **Save workspace layout** remembers the panels in every Space and the position, size and panel arrangement of each detached window.
- **Save current Space layout** saves only the current Space’s main window panels. Applying it leaves other Spaces and detached windows alone.
- **Layout editor** lets you search, apply, rename, replace or delete a saved layout. For a single Space layout, switch to that Space before applying or replacing it.

![Layout editor showing a Viewer layout and a workspace layout](../images/layout-editor.jpg)

Choose **Window → Reset layout** to restore the current Space’s default panels. Saved layouts stay in the editor.

## Narrow docks and density

Spaces measures the viewer width. Below 1200 px the left sidebar becomes a drawer. Below 900 px the right sidebar does too. Use the left tool strip to open panels and click outside to dismiss. A named layout keeps its arrangement when you load it.

**Pin both sides** with the single pin at the bottom left. Panel widths, active panels and visibility follow you across Spaces. Pinned panels stay docked on narrow screens. Click again to unpin both sides and use each Space’s own layout.

To pin just one side, open **Tools → Workspace options** and choose **Pin left panels across Spaces** or **Pin right panels across Spaces**. When only one side is pinned, hover over the pin to see which side. Clicking it pins both.

Open **Tools → Workspace options** to choose Compact, Standard or Comfortable controls. You can also change the density in **Engine settings → Workspace**. Workspace options let you hide drawing tools, exposure controls, framing controls, media information, thumbnail badges or playback on stills. Sidebar pins and these visibility choices are local to the browser.

## File browser

<img src="../images/file-browser.png" alt="The file browser on a project folder with a preview" width="300" align="right">

Open **Files** with the folder button on the left.

- **Filter** accepts wildcards (`*.exr`, `hero_??.png`) and persists while you change folders; **Kind** limits the list to images, video, audio, 3D and so on.
- Double-click opens a file. Rows can be dragged onto the picture, the canvas (creates a loader node), a cut or the Agent chat.
- Numbered images are folded into one sequence.

Accessible folders are ComfyUI's input, output and temp folders plus those added under **Engine settings ▸ Workspace ▸ Folders** (see [Reference](reference.md#folders)).

## Open, Save as and Export dialogs

Every dialog that opens, saves or exports a file has the same folder browser at the top: **Go to…** (where files of that kind are kept, and every folder the viewer may open), the folder above, the path (type or paste one and press Enter) and, when saving, **New folder**.

- **Save as…** (a comp, a picture in layers, a cut) saves into the folder shown. Files already there are listed dimmed; a click takes the name. A name that is taken asks before it overwrites.
- In 3D renders and playblasts, **Save in** offers **Shot context** and **Select folder**. **Shot context** uses the AYON or agentY shot folder, falling back to the viewer’s folder when no shot is set. In export dialogs, opening another folder clears **Shot context**. The viewer remembers your choice for that export type and saves the next version in either location.
- **Open** and **Add** dialogs that take pictures, films or sound also have **From this computer…**: the system's own file dialog. The files are copied into ComfyUI's input folder (`input/edits`) and used from there.

Folders can only be picked inside ComfyUI's input, output and temp folders and the folders added under **Engine settings ▸ Workspace ▸ Folders**.

## Inspector

Select a ComfyUI node to edit its inputs. Larger forms include a search field. Hover over a label to pin that input to the top of its group. The lock protects its value.

Shows the widgets of the node selected on the canvas; the padlock pins it to one node. While a drawing tool is active it shows the tool's options instead, on a 3D tab the selected item's channels, and on a Comp tab the selected comp nodes. Each parameter row has a small padlock of its own (shown on hover): a locked parameter keeps its value. Its field and its widget on the canvas are greyed out, edits made with several nodes selected pass it by, and it cannot be keyed. The lock is saved with the workflow.

## Settings

Open **Engine settings ▸ Workspace**. Search by name or expand a section to change playback, comparison, folders, History, annotation, 3D, docking or canvas gestures. The reset arrow restores a changed value. See [Hotkeys](hotkeys.md) for keybindings.

Under **Colours**, choose a preset or turn on **Show advanced settings** to edit individual colours. Spaces follows ComfyUI’s active colour scheme by default. Choose **Neutral grey** for an optional grey interface. With **Everywhere** selected, the Agent sidebar, workspace panels, Groups panel, menus and settings share your palette. Moving the Agent into a separate viewer window keeps the same colours. Select **On the Edit page** to limit the palette to that workspace and keep the sidebar’s original colours.

Viewer preferences follow your OS profile through `~/.comfyui_image_viewer/settings.json`. Canvas preferences use ComfyUI’s own settings. Changes to both apply immediately. In **Engine settings → Agent**, choose **Save Agent settings** before closing the page.
