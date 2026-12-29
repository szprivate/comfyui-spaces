# Canvas tools and nodes

Use **Spaces → Tools** in the node browser for image and math operations.
The canvas extensions also provide group controls, alignment and connection tools.
Example workflows in `ComfyUI-SZToolset/example_workflows/` include image creation,
video processing and animation. Check model paths before queuing them.

For colour conversion, choose a configuration and source and destination spaces
in SZ Color Transform. If the bundled transform fails, verify the Git LFS download.

## Canvas gestures

Enable gestures under **Settings → Spaces Workspace → Canvas tools**. Search for **SZ Canvas** in **Settings → Keybinding** to bind commands.

- **Align**. Select nodes in order. Hold the assigned key and drag horizontally for a row or vertically for a column. Use the grid command for several rows.
- **Cut links**. Hold the assigned key and drag across the wires to disconnect them.
- **Multi-connect**. Select several source nodes and drag one output to the receiving node. Each remaining source connects to one free input of a compatible type, including Autogrow slots. For example, two IMAGE sources and a VIDEO source can fill two IMAGE inputs and one VIDEO input in a single drag. Existing connections stay in place.
- **Groups**. Use **SZ: Toggle Groups panel** to show the group list. Select groups and use **Group into folder** to organize them.

## Load an image or video

Drag a file from Spaces onto empty canvas to create **SZ Image Load (OIIO)**. Drop another file onto the node to replace it. You can also enter a local path on the ComfyUI machine in **image_path**. Relative paths start in ComfyUI’s input folder.

- **Stills** load as a single image. For a numbered sequence, turn on **load_sequence** and optionally set the first and last frame numbers. Set **fps** for sequence playback.
- **Video** switches the first output to **VIDEO**. Connect it directly to **Save Video** or **Get Video Components**. The clip includes the selected frames, playback rate and available audio. Set **force_rate** to resample before skipping frames, **skip_first_frames** to move the start, **select_every_nth** to sample at intervals and **frame_load_cap** to limit memory use. A cap of zero loads the whole clip. Start with a small cap for long videos.
- **Size** follows the original when both dimensions are zero. Set one dimension to keep the aspect ratio or both for a specific size.
- Use **frames** for an IMAGE batch with any source. Other outputs include mask, frame count, fps, audio when present and VHS-compatible video information. Choose **Inverted alpha (VHS)** for a mask that marks transparent pixels. Connect a VAE to use the latent output.

Connect **metadata** to a text display to read formatted JSON. It includes the filename, original and loaded dimensions, and embedded tags such as ComfyUI prompts when available. Videos also include codec, timing and audio details. Sequences use tags from the first loaded frame and list the first and last filenames. Review tags before sharing them, since they may contain prompts or camera location data.

Use **video_info** for nodes that expect a VideoHelperSuite data connection. Use **fps** or **frame_count** when you only need one number.

The server sends the node a PNG or a looping animated PNG, so Safari and other browsers can preview media without decoding the source format. Previews are silent and show up to 120 frames. Full-resolution output depends on the codecs installed with PyAV and OpenImageIO. VideoHelperSuite is optional and adds its format presets and batch manager.

To change the default loader, open **Settings → Spaces Workspace → Canvas tools**. Choose **Image drop node** and **Video drop node** independently. VHS path loaders reference existing files. Native ComfyUI loaders copy files into the input folder.

## Try a workflow

Open a copy of `SZ_imageCreation.json` or `SZ_FluxRedux.json` from the example folder. Check missing nodes, model names and output paths before running. The supplied templates can reference other node packs. For a test with no model downloads, use the [first workflow](first-run.md).

## Node reference

Saved workflows use the identifiers in the second column. For a sequence, run **SZ Set Path** first and use the same `paths_id` in **SZ Get Path**. For colour operations on premultiplied images, place **Unpremult** before the correction and **Premult** after it.

| Node | Workflow ID | Use |
| --- | --- | --- |
| SZ Nuke Blur | `SZBlur` | Soften an image with a selectable filter |
| SZ Nuke ChannelMerge | `SZChannelMerge` | Combine selected channels from two inputs |
| SZ Nuke ColorCorrect | `SZColorCorrect` | Correct colour by tonal range |
| SZ Color Transform (OCIO) | `SZColorTransform` | Convert colour spaces using an OCIO configuration |
| SZ Nuke Constant | `SZConstant` | Generate a solid image |
| SZ Convert FPS | `SZConvertFPS` | Resample a frame batch using nearest, blend or box filtering |
| SZ Nuke Crop | `SZCrop` | Trim an image to a region |
| SZ Nuke EdgeDetect | `SZEdgeDetect` | Extract edges from an image |
| SZ Float to Int | `SZFloatToInt` | Convert a floating-point value to an integer |
| SZ Get Path | `SZGetPath` | Read a named output path and append a suffix |
| SZ Nuke Grade | `SZGrade` | Adjust levels and colour balance |
| SZ Image Load (OIIO) | `SZImageLoad` | Load stills, numbered sequences and videos with an on-node preview |
| SZ Image Save (OIIO) | `SZImageSave` | Write images through OpenImageIO |
| SZ Int to Float | `SZIntToFloat` | Convert an integer to a floating-point value |
| SZ Math | `SZMath` | Apply a numeric operation |
| SZ Math Expression | `SZMathExpression` | Evaluate a supported arithmetic expression |
| SZ Nuke Merge | `SZMerge` | Composite two images with a merge operation |
| SZ Nuke Premult | `SZPremult` | Multiply colour by alpha |
| SZ Nuke Reformat | `SZReformat` | Change image format and resolution |
| SZ Nuke Retime | `SZRetime` | Change the timing of a frame batch |
| SZ Set Path | `SZSetPath` | Build sequence, shot and version paths under a shared ID |
| SZ Nuke Shuffle | `SZShuffle` | Remap image channels |
| SZ Nuke Transform | `SZTransform` | Move, scale or rotate an image |
| SZ Nuke Unpremult | `SZUnpremult` | Divide premultiplied colour by alpha |
| SZ WAN VACE keyframe generator | `SZVaceKeyframeReplacer` | Build a control video and mask from keyframes. Index -1 selects the last frame |
| SZ Get Path (AYON) | `get_path_ayon` | Derive paths from an AYON context |
