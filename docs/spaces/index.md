# Tour the spaces

In Spaces Desktop, launch a build. In browser mode, open **Spaces** from the ComfyUI sidebar or action bar. The cyan robot opens **Agent** chat. Open the **Spaces** menu at the top left of the viewer and choose a space to open its tools. Tabs across the top hold your open documents. Switch tabs to return to a cut, canvas or scene.

![Viewer with History on the left and files on the right](images/viewer.jpg)

## Find your way around

- **History** groups results from ComfyUI. Click a thumbnail to view it or right-click for actions.
- **Files** opens media and saved documents from allowed folders.
- **Inspector** follows your selection. In 3D it shows the Channel Box.
- **Window** brings back a missing panel. Drag a panel by its title to [dock it](pages/workspace.md#panels). Press **?** over the workspace for shortcuts.

## Pick an exercise

Start with [two images from your computer](../first-run.md), or jump straight to a task.

| Space | First exercise | What to keep |
| --- | --- | --- |
| <img src="../logos/viewer.svg" width="24" alt=""> [Viewer](pages/viewer.md) | Compare two frames with a wipe | Original images |
| <img src="../logos/paint.svg" width="24" alt=""> [Paint](pages/paint.md) | Retouch a distraction on a copy | Layered picture |
| <img src="../logos/edit.svg" width="24" alt=""> [Edit](pages/edit.md) | Trim two clips on V1 | OTIO cut and source media |
| <img src="../logos/motion.svg" width="24" alt=""> [Motion](pages/motion.md) | Animate a title | Motion scene |
| <img src="../logos/automation.svg" width="24" alt=""> [Automation](pages/automation.md) | Match stills to a reference and review the sequence | Automation JSON and source media |
| <img src="../logos/3d.svg" width="24" alt=""> [3D](pages/3d.md) | Frame a model and render a still | USD scene |
| <img src="../logos/matchmove.svg" width="24" alt=""> [Matchmove](pages/matchmove.md) | Solve a shot and test the camera | Plate, solve and 3D scene |
| <img src="../logos/comp.svg" width="24" alt=""> [Comp](pages/comp.md) | Preview a filter on a source | Comp file and sources |
| [Worlds](pages/worlds/USAGE.md) | Walk a scene and pin a note | Saved world and notes |
| <img src="../logos/farm.svg" width="24" alt=""> [Farm](../agent/setup/farm.md) | Check a render destination and cost limits | Job and output files |

## Move work between spaces

Right-click a History thumbnail and choose **Edit in Paint**, or drag it to the Edit timeline. To reuse a render on disk, open it in **Files**. Save each editable document as well as its rendered output. A movie alone cannot restore the tracks in a cut.

Use the [Agent](../agent/using-agentY.md) to discuss a selection, [Dependencies](pages/dependencies.md) to trace a file to its sources, or [Dataset](pages/dataset.md) to review training images.

## Clean-room implementations

Every Space is a clean-room implementation. We developed the tools independently from observable behaviour, published research and public specifications. Third-party libraries, workflows and assets retain their own licences and credits. See [3D rendering](pages/3d.md#rendering-with-threejs) and [Paint’s clean-room notice](pages/paint-reference.md#clean-room-implementation) for details.
