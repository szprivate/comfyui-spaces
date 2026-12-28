# Paint

[All spaces](../index.md)

Retouch a still, draw a mask or generate a fill. Right-click a History thumbnail and choose **Edit in Paint**.

![A layered .ora in Paint: tools on the left, tool options on top, Layers, Properties and History on the right](../images/paint.jpg)

## Panels and tools

| Control | What to do here |
| --- | --- |
| **Canvas and toolbar** | Choose a brush, selection or transform tool, then work on the image. |
| **Tool options** | Adjust brush size, flow and pressure. |
| **Layers and Properties** | Choose which pixels or mask to edit and control how layers blend. |
| **History** | Return to an earlier step in this painting. |
| **Effects and Generate** | Apply a filter or run a ComfyUI workflow on a selection. |

## Remove a small distraction

1. Use **File → Save as…** to make a layered `.ora` working copy.
2. In **Layers**, select the pixel layer with the distraction. Press **S** for Clone Stamp.
3. **Alt**-click a clean patch nearby. Paint short strokes over the distraction. Pick a fresh source if the texture starts repeating.
4. Inspect the edges at full size. Use **History** to undo a stroke if needed.
5. Save the layered document, then use **Export…** for a flat PNG.

Continue with [selections and filters](paint-reference.md#selection-transform-filters), [generative fills](paint-reference.md#generate) or [file formats](paint-reference.md#saving).

## Replace a larger area

1. Press **L** and draw a selection around the area. Leave some surrounding texture for the fill.
2. Open **Generate** and choose a configured workflow. Check whether it runs locally or uses a paid service before starting.
3. The result appears on a new masked layer. Toggle its eye to compare it with the original.
4. Click the mask thumbnail and press **B** to brush away hard edges. Select the image thumbnail to return to the pixels.

See [layers and masks](paint-reference.md#layers) and the [tool shortcuts](paint-reference.md#tools).

[Full Paint reference](paint-reference.md)
