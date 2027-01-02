# Hotkeys

[Home](../index.md)

## Desktop

| Action | Windows and Linux | macOS |
|---|---|---|
| Engine settings | <kbd>Ctrl</kbd>+<kbd>,</kbd> | <kbd>Cmd</kbd>+<kbd>,</kbd> |
| Close the focused window | <kbd>Ctrl</kbd>+<kbd>W</kbd> | <kbd>Cmd</kbd>+<kbd>W</kbd> |
| Show or hide ComfyUI Graph | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> | <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> |

In Paint and the Comp node graph, **Ungroup** takes priority. Use **Window → ComfyUI Graph** there.

## Viewer

Viewer shortcuts are active while the pointer is over the viewer and no text field has focus. <kbd>?</kbd> lists the current bindings.

| Key | Action |
|---|---|
| <kbd>Space</kbd> | Play / pause |
| <kbd>←</kbd> <kbd>→</kbd> | A frame back / on (<kbd>Ctrl</kbd>: first / last) |
| <kbd>↑</kbd> <kbd>↓</kbd> | Newer / older History snapshot |
| <kbd>1</kbd>–<kbd>9</kbd> | Switch tab |
| <kbd>F</kbd> | Fit to screen |
| <kbd>S</kbd> | Toggle overlays |
| <kbd>Shift</kbd>+<kbd>G</kbd> | Framing mask on / off |
| <kbd>Shift</kbd>+<kbd>F</kbd> | Full screen in the 2D Viewer (<kbd>Esc</kbd> leaves) |
| <kbd>C</kbd> | Compare on / off, then through the modes |
| <kbd>R</kbd> <kbd>G</kbd> <kbd>B</kbd> | One channel (again for RGB) |
| <kbd>E</kbd> + drag | Exposure |
| <kbd>Shift</kbd>+<kbd>Delete</kbd> | Remove the selected snapshots |
| <kbd>Shift</kbd>+<kbd>D</kbd> | Cycle the dock between right, left and bottom |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> | Queue the workflow (also from the undocked window) |
| <kbd>?</kbd> | Show the keys |

## In the spaces

Each space has its own keys, active only on its tabs:

- [Edit](edit-reference.md#editing): <kbd>A</kbd> <kbd>T</kbd> <kbd>B</kbd> modes, <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd>, <kbd>I</kbd> / <kbd>O</kbd>, <kbd>Ctrl</kbd>+<kbd>B</kbd>, <kbd>N</kbd> snapping…
- [Paint](paint-reference.md#tools): one letter per tool, <kbd>Ctrl</kbd>+<kbd>Z</kbd>, <kbd>Ctrl</kbd>+<kbd>T</kbd>…
- [3D](3d-reference.md#navigation): <kbd>Q</kbd> <kbd>W</kbd> <kbd>E</kbd> <kbd>R</kbd>, <kbd>Alt</kbd>+drag, <kbd>Ctrl</kbd>+<kbd>Z</kbd>…
- [Comp](comp-reference.md#the-node-graph): <kbd>Tab</kbd> adds a node, <kbd>1</kbd> views, <kbd>D</kbd>, <kbd>A</kbd> / <kbd>Y</kbd> + drag…
- [Dependencies](dependencies.md): <kbd>F</kbd> fits the graph

A key can therefore mean different things per space: <kbd>R</kbd> is scale on a 3D tab and the red channel in the Viewer.

## Rebinding

Open **Engine settings → Hotkeys** or choose **Help → Edit keyboard shortcuts** in the Viewer.

![Keyboard editor with shortcut indicators and a searchable command list](../images/engine-hotkeys.png)

- Click a key to list its actions. Toggle modifiers to inspect another combination. Blue marks Spaces commands and green marks ComfyUI commands.
- Use **Clear filter**, then search for an action or choose **Spaces** or **ComfyUI**. Select the command you want to change.
- Click the modifiers and key on screen, or select **Record** and press the shortcut on your keyboard. **Esc** cancels recording. Choose **Assign** to save.
- **Unbind** removes one shortcut. **Reset** restores all default shortcuts for the selected command.

A factory shortcut may have several actions in different contexts. If a new combination is already assigned, choose another or unbind the existing shortcut first. Changes use the active ComfyUI profile. The editor lists registered commands and Spaces viewer actions. Tool-specific gestures and keys handled directly by individual tools are outside this list.
