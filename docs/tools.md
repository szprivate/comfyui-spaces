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
| SZ Image Load (OIIO) | `SZImageLoad` | Read an image or sequence with OpenImageIO |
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
