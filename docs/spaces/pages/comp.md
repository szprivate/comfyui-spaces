# Comp

[All spaces](../index.md)

Combine images and effects in a node graph. Open **Spaces → Comp** at the top left of the viewer. Each `.comp.json` has its own graph, separate from the ComfyUI workflow.

![A comp with a lens flare node selected, its parameters on the right and the node graph below](../images/comp.jpg)

## Panels and tools

| Control | What to do here |
| --- | --- |
| **Node Graph** | Build the image from top to bottom. Press **Tab** or double-click empty space to search for a node. |
| **Viewer** | Select a node and press **1** to see its output. |
| **Inspector** | Adjust the selected node at the current frame. |
| **Layers** | Inspect and arrange layer operations. |
| **Dope Sheet and Curve Editor** | Move keys and shape how values change between them. |

## Preview a blur without changing the source

1. In the Node Graph, press **Tab** and add **Read**. In Inspector, choose **Open** beside File and select an image.
2. Add **Blur**. If needed, drag the bottom output of Read to the top input of Blur.
3. Select Blur, press **1** and increase its size. The Viewer should soften.
4. Select Read and press **1** to compare the original. Return to Blur and press **1** again.
5. Connect Blur to **Output** and save the comp. Use **Render…** to write the result at full resolution.

Explore [node shortcuts](comp-reference.md#the-node-graph), [tracking and warps](comp-reference.md#tracking-and-warps), [colour](comp-reference.md#colour) and [output](comp-reference.md#output).

## Add a foreground layer

Load a second image with **Read**. Add **Merge** and connect the foreground to A and the background to B. Press **1** on Merge to check the composite. If the foreground covers everything, check its alpha channel or supply a mask.

Open **Layers** to see how the Merge fits into the stack. For a correction that affects only the foreground, insert **Grade** on the wire feeding A. For a correction that affects both images, put Grade after Merge.

See [footage and relinking](comp-reference.md#footage), [expressions](comp-reference.md#expressions-and-links) and the [node catalogue](comp-reference.md#nodes).

[Full Comp reference](comp-reference.md)
