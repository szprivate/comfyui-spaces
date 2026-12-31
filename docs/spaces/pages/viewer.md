# Viewer

[All spaces](../index.md)

Inspect a render without changing its pixels. Choose **Spaces → Viewer** at the top left of the viewer.

![The Viewer with the History panel](../images/viewer.jpg)

## Panels and tools

| Control | What to do here |
| --- | --- |
| **History** | Select a render or compare several results from a group. |
| **Files** | Open a still, sequence, video or audio file. |
| **Image area** | Press **F** to fit the image. Drag to pan. |
| **Top bar** | Check exposure, colour space and individual channels. |
| **Transport** | Scrub a sequence or play a clip. |

## Compare two renders

1. Choose two nearby takes in **History**. If it’s empty, [send two images from ComfyUI](../../first-run.md).
2. Click the first thumbnail, **Ctrl**-click (**Cmd** on Mac) the second, then press **C**. Drag the divider across a detail such as an eye or a textured edge.
3. Hold **E** and drag to inspect shadows. Right-click the exposure slider to reset it.
4. Press **C** to cycle the comparison modes until you return to one image.

Next, [draw a mask](#drawing-masks), [compare more takes](#comparing) or right-click a thumbnail and choose **Edit in Paint** for a [retouch](paint.md).

## Loading media

Queue a workflow with **Save Image**, **Save Video** or another node that reports saved media to ComfyUI. New images, videos, audio and 3D files appear under **ComfyUI** in [History](history.md). Spaces reads the saved files directly. You don’t need an extra node or another copy.

To organize new files by shot, use [Set context](nodes.md#other-comfyui-save-nodes) before you queue.

History follows new outputs from the current session. It skips temporary previews and cached results. To turn it off, go to **Settings → Spaces Workspace → Viewing and playback → Show ComfyUI outputs in History**.

- [Spaces Save](nodes.md#spaces-save) writes to disk on every run. Its results appear once in the node’s chosen History group.
- Right-click a node ▸ **Send to Image Viewer**. A loader opens its file directly. Running another node’s branch saves the result with Spaces Save.
- Double-click or drag files in the [file browser](workspace.md#file-browser), or drop them from the desktop.

A new render replaces the image on screen only while the newest History item is displayed. Otherwise it is added to the History and you stay where you are.

## Viewing

| Action | Input |
|---|---|
| Fit / zoom / pan | <kbd>F</kbd> / zoom menu / drag |
| Full screen | <kbd>Shift</kbd>+<kbd>F</kbd>, <kbd>Esc</kbd> to leave |
| Exposure (±4 EV) | Slider in the top bar, or hold <kbd>E</kbd> and drag; right-click resets |
| Single channel | <kbd>R</kbd> <kbd>G</kbd> <kbd>B</kbd>, press again for RGB |
| Input colourspace | OCIO menu at the end of the exposure bar |
| Hide overlays | <kbd>S</kbd> |
| Framing mask (16:9, 2.39:1, custom …) | <kbd>Shift</kbd>+<kbd>G</kbd>; the ▾ next to the button sets ratio and opacity |

For video, select the input colourspace of the RGB picture decoded by the browser. The Viewer applies the OCIO transform during playback and while paused. Choose **(as is)** to bypass it. Exposure, channel and colourspace only affect the display, never the file.

## Comparing

| Action | Input |
|---|---|
| Wipe between two items | Select two thumbnails and press **C**, or **Shift**-click another tab. Drag the divider. |
| Contact sheet (up to 16) | <kbd>Ctrl</kbd>+click the items in the History, then <kbd>C</kbd> |
| Cycle modes / exit | <kbd>C</kbd> |

Videos in a comparison play frame-locked. A second source of a different size is scaled to the first one's frame.

<p>
<img src="../images/compare-wipe.jpg" alt="Wipe between two renders" width="49%">
<img src="../images/contact-sheet.jpg" alt="Six renders on a contact sheet" width="49%">
</p>

## Playback

| Action | Input |
|---|---|
| Play / pause | <kbd>Space</kbd> |
| Step one frame | <kbd>←</kbd> <kbd>→</kbd> (<kbd>Ctrl</kbd>: first / last frame) |
| Loop a range | <kbd>Ctrl</kbd>+drag on the timeline |
| Drop the current frame onto the graph | <kbd>Shift</kbd>+drag the timeline onto the canvas (creates a Load Image node) |

Audio files show their waveform; click it to seek.

## Drawing tools

The toolbar at the top left of the image holds **Roto** (writes mattes to a Roto node), **SAM3 points / boxes** (writes prompts to a SAM3 Collector node) and **Annotate** (text, arrows, boxes and strokes, stored next to the file as `<name>.annotations.json`). Tool options appear in the Inspector panel. See [Nodes](nodes.md#roto-and-sam3-collector).

### Drawing masks

Roto (in the viewer and in Comp's Roto node), Paint's pen and Matchmove's plate masks all draw shapes the same way:

- Click to place a point. Drag while placing it to pull out its tangents; they show as you drag and stay up for the last points while the shape is open.
- Click the first point, double-click or press <kbd>Enter</kbd> to close the shape. <kbd>Backspace</kbd> takes the last point back, <kbd>Esc</kbd> drops the shape.
- <kbd>Alt</kbd>+click an edge to add a point, right-click a point to remove it.
- In Roto, click a point, <kbd>Shift</kbd>+click more or drag a box round them to select points; <kbd>Delete</kbd> or <kbd>Backspace</kbd> with the pointer over the picture removes them, on every key of the shape. A shape left with fewer than three points goes.

Each shape is **Bezier** (the curve passes through its points, shaped by their tangents) or **B-spline** (the points are control points that pull a smooth curve towards them; no tangents to manage). The switch sits with each tool's options. It turns the selected shape, and new shapes in every tool start as the kind picked last. Turning a B-spline into a Bezier keeps the curve exactly; the other way round the points become control points and the curve gets smoother. Masks render as drawn.
