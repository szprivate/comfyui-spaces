# Nodes

[Home](../index.md)

## Spaces Save

Find **Spaces Save** under **Spaces → Viewer**. Every run writes the result to disk and adds it to History. This also applies to workflows saved with writing disabled. A failed write stops the run and reports the error in ComfyUI. The `image` output passes the input through.

Choose a format and filename prefix for images, masks, videos or 3D models. Standalone audio saves as one 16-bit WAV per batch item. Files go to ComfyUI’s output folder unless you use a [shot path](#saving-into-the-shot).

If your workflow already saves files, [History can display those outputs automatically](viewer.md#loading-media). Use Spaces Save when you want to control the group, label, format or shot path.

The workflow ID remains `ImageViewerSend`. Existing workflows using the deprecated **Spaces Image Save (OIIO)** keep their original writer and its `path` output.

Its settings come in groups, in this order: **In the viewer** (group, label), **Save**, **Format**, **Image sequence** and **Destutter**. In the Inspector panel each group is a heading you can fold; what is folded is remembered.

| Input | What it does |
|---|---|
| `group` | The History group its renders go into. Empty: named after the node feeding it |
| `label` | Shown on the thumbnail |
| `file_format` | png, exr, tiff, jpg, dpx, tga, webp, psd, ora, mp4, mov, webm; for 3D: glb, gltf, obj, ply, stl, usd |
| `filename_prefix` | Where and under what name it saves, e.g. `shots/shotA`. With a shot context (below) the shot's path takes its place |
| `save_in_context`, `path_key`, `version`, `suffix` | Only with a shot in the viewer. See [Saving into the shot](#saving-into-the-shot) |
| `is_sequence` | Name still frames for a VFX pipeline: `shotA_v001.1001.png`. Each run is a new version, never overwritten |
| `first_frame_number`, `padding` | With `is_sequence`: the first frame's number (1001) and its digits (4) |
| `codec` | For films. MP4: H.264, H.265, AV1. MOV: ProRes 422 (Proxy, LT, 422, HQ), ProRes 4444 and 4444 XQ, H.264, H.265, DNxHR, PNG. WebM: VP9, AV1. `auto` is H.264 in an MP4, ProRes 422 in a MOV, VP9 in a WebM |
| `bit_depth` | Stills: 16-bit PNG and TIFF, 10/12/16-bit DPX, half or float EXR. Films: 10-bit H.264, H.265, AV1, VP9, DNxHR (HQX); ProRes is always 10-bit; 16-bit for PNG in a MOV |
| `alpha` | Save with an alpha channel. `auto` keeps the picture's own alpha, or takes the `mask` input when one is wired (white = opaque). The other choices read the mask either way round, or leave alpha out |
| `mask` | A matte for the alpha, e.g. a background remover's. Socket only |
| `destutter`, `destutter_sensitivity` | Mend a stuttering film before it is shown, saved and passed on. See [Destutter](#destutter) |

Only the settings the chosen format has are shown (bit depth, compression, quality, codec, alpha), and for a film only the codecs this install can write, the bit depths the codec takes, and alpha only for ProRes 4444, PNG and VP9. A codec, bit depth or alpha a film cannot have falls back to what it can (the console says so). H.265 needs pictures at least 64 pixels a side, DNxHR at least 256 x 120; smaller ones get H.264 or ProRes. Films with these settings are written with PyAV, and a video input keeps its sound. EXR alpha is premultiplied.

**Layered files**: with psd or ora, the whole batch becomes one file, one layer per picture, the first at the bottom. That is the order a layer split answers in (Nano Banana 3's background plate comes first), so its batch, with its alpha as the mask, saves as a layered file you can open in Paint or any program that reads .psd / .ora. The History shows how it looks; Edit in Paint opens the layers. Saved PNGs carry the workflow, like Save Image; a video gets a PNG beside it that does. What the node writes is reported to ComfyUI like a save node's output, so it shows in the queue history and the Assets panel.

A video input keeps its own frame rate and its sound in every film format (mp4, mov, webm), so `fps` is hidden while a video is wired in; it only sets the rate of a film made from pictures. A 3D input opens as a [3D tab](3d.md). A video with an odd width or height is padded by one pixel so it can be encoded.

Workflows saved with the old `tab_name` field still load; its value is used as the group.

### Saving into the shot

Click **Set context** in the top bar. Enter a shot, an optional sequence and task, and an optional base folder relative to ComfyUI's output directory. To reuse an AYON History, select it from **Saved AYON History**. Apply saves these settings with the workflow. Clear sequence, shot and task to return to shared history. An active AYON context supplies sequence and shot. Task separates histories without changing the output path. Muting or bypassing AYON restores the manual selection.

#### Other ComfyUI save nodes

Leave **Route other save nodes to this shot** checked in **Set context**. The menu previews the image prefix. Queue the workflow as usual. Spaces fills in each save or output node’s plain `filename_prefix` when you queue, even if the widget contains a custom name. The original widget value stays in the workflow.

For example, set **Base** to `Reel`, **Sequence** to `rel` and **Shot** to `rel_0050`. Under ComfyUI’s output folder, **Save Image** gets `Reel/rel/rel_0050/images/v001/rel_0050_v001` and **Save Video** gets `Reel/rel/rel_0050/videos/v001/rel_0050_v001`. Each writer adds its own counter and extension.

Spaces recognizes common video, matte, audio, 3D, model, latent and text writers. Unrecognized output types use `images`. A wired prefix takes priority. Nodes without `filename_prefix` keep their own naming rules.

To use the original names again, clear the shot or uncheck **Route other save nodes to this shot** and click **Apply**. This choice belongs to the workflow. Spaces Save has its own controls.

#### Spaces Save options

When a shot is active, Spaces Save offers these controls.

| Input | What it does |
|---|---|
| `save_in_context` | On (the default): save into the shot. Off: use `filename_prefix` |
| `path_key` | `pathImages`, `pathVideo`, `pathMatte` or `pathRoot`. `auto`: videos for a film, images for everything else |
| `version` | The `v###` in the folder and the file name |
| `suffix` | Added to the file name |

The path is `<base>/<sequence>/<shot>/images/v001/<shot>_v001_<suffix>` under ComfyUI's output folder. From AYON the sequence and shot are the last two parts of the active instance's folder path (`/03_sequences/spec/spec_0210` gives `spec/spec_0210`). The Save heading in the Inspector panel shows the path before you run. An image sequence drops the trailing `_` (`spec_0210_v001.1001.exr`) and, like any sequence, moves to the next version rather than write over one. The node only reads the context; it changes nothing in AYON or agentY.

API clients posting to `/prompt` should include the workflow in `extra_data.extra_pnginfo.workflow`. Manual settings live in `workflow.extra.imageViewerContext`. Set `routeOutputs` to `false` there to keep other nodes’ prefixes.

## Destutter

Generated films often stutter: a frame repeats, or barely moves, and the next one jumps to catch up. **Image Viewer Destutter** finds those frames and rebuilds only them. Everything else is left exactly as it was. It takes a video or an image batch and gives back the same kind, with the same frame count. A video keeps its frame rate and sound.

| Input | What it does |
|---|---|
| `sensitivity` | 0 to 1. Higher finds smaller stalls. 0.5 catches repeated frames and clear stalls |
| `max_run` | Runs of stalled frames longer than this are only reported (default 8) |
| `method` | `auto` uses RIFE or FILM when the Frame Interpolation nodes are installed, otherwise optical flow. `flow`, `rife`, `film`, `blend` (a plain cross-fade) |
| `mode` | `rebuild`, or `find only` to just list the frames |

Outputs: the mended `output`, a `report` (which frames stuttered and what was done with each run; frames counted from 0) and `stutter_frames`, the original stalled frames as a batch to look at.

How it works: each frame's motion against the one before it is measured on a small grey copy, as a pixel difference and an optical-flow length. A frame counts as stalled when its motion is far below the motion on both sides of it, or when it repeats the previous frame. Stalled frames next to each other form a run, held between the good frame before and the good frame after. A run of N frames gets N new frames in the same places. They are made from both good frames, and their timing follows the speed of the film going into the run and coming out of it (the good frames' own neighbours), so the motion neither brakes nor jumps through the gap.

These are left as they are and reported: a run longer than `max_run`, a run that reaches the last frame, a run with a cut inside it, and a hold of three or more frames that the motion does not catch up after (that is a pause, not a stutter). A film that slows down on its own, or turns round, is not flagged.

Optical flow uses OpenCV when it is installed and a slower built-in flow otherwise. RIFE and FILM give cleaner in-betweens on large motion. Install the Frame Interpolation node pack (it brings both), and `auto` picks it up.

The same is on **Spaces Save** as `destutter` with its sensitivity, and on a film in the History: right-click it › **Destutter…** (see [History](history.md)).

## Roto and SAM3 Collector

**Image Viewer Roto** takes an `image` and outputs `roto_mask` (the matte you draw) and the `image`. **Image Viewer SAM3 Collector** takes an `image` and outputs positive and negative points and boxes, shaped for ComfyUI-SAM3.

You draw with the viewer's Roto and SAM3 tools (Roto shapes are Bezier or B-spline, see [Drawing masks](viewer.md#drawing-masks)); the shapes are stored on the node and travel with the workflow. The tool works on the node selected on the graph. With none, pressing the tool's button adds one, wired to the selected node or to the picture on screen.

## Image Viewer 3D Scene (Previz)

Holds a [previz scene](3d.md) and hands its render to the workflow.

| | |
|---|---|
| Inputs | `render_name` (the render's folder under `output/previz`), `model` (optional, added to the scene) |
| Outputs | `images`, `frame_count`, `fps` |

**Open in Spaces** on the node opens its scene. Until you render (**Export ▸ Render…**), it outputs one black frame.
