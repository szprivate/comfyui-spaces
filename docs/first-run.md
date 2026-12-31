# Compare two images

This exercise uses ComfyUI’s built-in **Load Image** node and two pictures from your machine. It needs no generation model, Agent credentials or cloud credits.

After [installing Spaces](install.md), open the graph.

- **Desktop** — Launch your build and click **ComfyUI Graph** on the left rail.
- **Browser extension** — Restart ComfyUI and reload the browser.

1. Start a blank workflow.
2. Add **Load Image** and choose the first picture. Add **Spaces Save** from **Spaces → Viewer**.
3. Connect the **IMAGE** output to **input**. Set **group** to `Review`. Leave **save_to_output** off for this temporary comparison.
4. Queue the workflow. In browser mode, click **Spaces**. Find the result in **History** under **Review**.
5. Choose the second image in **Load Image** and queue again. Hold **Shift** and click the two thumbnails. Drag the divider to compare details. Press **C** over the Viewer to cycle comparison modes or exit.

![Wipe comparison between two renders](spaces/images/compare-wipe.jpg)

## Keep the result

History previews can be temporary. To retain future runs, enable **save_to_output** on the Spaces Save node, choose a format and queue again. Save the workflow separately to keep the graph.

For an existing generation graph, branch its final image output into the Spaces Save node. Keep your existing save node connected. You can compare two generations using the same steps.

## Continue

[Tour the spaces](spaces/index.md) to see where each task lives.

- Press **?** over the Viewer for [keyboard shortcuts](spaces/pages/hotkeys.md).
- Open [Paint](spaces/pages/paint.md) for a layered retouch or [Edit](spaces/pages/edit.md) to assemble a sequence.
- With a configured [Agent](agent/using-agentY.md), select thumbnails and refer to “the selected images” in chat. Check the [execution mode](agent/execution_modes.md) before sending private material.
