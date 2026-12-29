# Motion

[All spaces](../index.md)

Animate text, shapes and media. Choose **Spaces → Motion** at the top left of the viewer to open a scene, or double-click a `.mgscene.json` file.

## Panels and tools

| Control | What to do here |
| --- | --- |
| **Preview** | Drag the handles to position, scale or rotate a layer. |
| **Timeline** | Use **+** to add layers. Drag layer bars to trim them and keys to change timing. |
| **Properties** | Edit the selected layer at the playhead. The stopwatch enables animation. |
| **Transport** | Set the frame rate and duration, then play the scene. |

## Animate a title

1. In Timeline, use **+** to add a text layer. Enter a short title in Properties.
2. Move to the first frame and place the title near the left edge. Enable the stopwatch for position.
3. Move forward one second and drag the title to the centre. Look for a second key in the same row.
4. Play the move. Drag the second key further right to slow it down.
5. Choose **Save** for the editable scene. **Render** asks the [Agent](../../agent/using-agentY.md) to create a movie.

## Refine timing

Double-click a layer name to rename it. Drag a bar end to trim the layer or **Alt**-drag the middle to move it with its keys. Select a key and adjust the easing curve in Properties to soften the stop.

## Reopen a render

Right-click the movie’s poster PNG in Files and choose **Edit in Motion**. The poster contains the scene. See the [motion file format](dev/motion-graphics-design.md) for scripting details.
