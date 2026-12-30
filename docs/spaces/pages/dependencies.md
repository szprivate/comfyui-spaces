# Dependencies

[Home](../index.md)

Shows a file's provenance as a graph: inputs above, files derived from it below. Open it with right-click on a History thumbnail ▸ **Show dependencies**.

![The Dependencies tab of a lookdev frame, with prompts and the renders made from it](../images/dependencies-tab.jpg)

## Trace a render

Save your scene or comp before rendering. In **History**, right-click the result and choose **Show dependencies**. Click a **3D scene** or **Comp** card to open the saved file in its Space. The link opens the file as it exists now. Unsaved changes aren't captured.

- **3D** links render panel images, sequences, movies and playblasts to the saved scene and its referenced scenes.
- **Comp** links Write and Render outputs to the saved comp and the Read, SceneFile3D and DeepRead files feeding that output.
- **Paint** records the original picture, placed pictures, generated layers and source ORA file on save or export.
- **Send To Image Viewer** and **agentY** record their inputs. For Save Image, Save Video and VHS Video Combine, Spaces can reconstruct inputs from an embedded workflow.

Every frame links back to its inputs. Each input lists only the first frame of a sequence. Earlier renders without a recorded scene link need a new render to add it.

## Read the graph

- Each node is a file. Stills have a green frame, videos a blue one; the caption names the model used (hover for the full list). Files without an embedded graph show what their C2PA manifest or download metadata reports.
- Prompts are shown above the files they produced, with a **Copy** button. If the input has changed since the file was built, the file is flagged **out of date**.

| Action | Input |
|---|---|
| Open / centre a file | Click / double-click |
| Create a loader node on the canvas | Right-click ▸ **Drop into canvas** |
| Load the workflow that produced it | Right-click ▸ **Open its workflow** |
| Select several | Drag a box; <kbd>Ctrl</kbd>+click toggles |
| Pan / fit | Middle drag or <kbd>Space</kbd>+drag / <kbd>F</kbd> |
| Pick up files written before recording started | **Look in folder** |

Keep the `agent_metadata` folder beside the media. It holds the dependency records. Spaces can read them without running the Agent.
