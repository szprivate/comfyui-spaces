# Compare two images

This exercise uses ComfyUI’s built-in **Load Image** node and two pictures from your machine. It needs no generation model, Agent credentials or cloud credits.

After [installing Spaces](install.md), open the graph.

- **Desktop** — Launch your build. **ComfyUI Graph** opens below the Viewer by default. If hidden, click **ComfyUI Graph** on the left rail.
- **Browser extension** — Restart ComfyUI and reload the browser.

1. Start a blank workflow.
2. Add **Load Image** and choose the first picture. Add **Spaces Save** from **Spaces → Viewer**.
3. Connect the **IMAGE** output to **input**. Set **group** to `Review`. Choose **png** and set **filename_prefix** to `Review/image`.
4. Queue the workflow. In browser mode, click **Spaces**. Find the result in **History** under **Review**.
5. Choose the second image in **Load Image** and queue again. Click the first thumbnail, **Shift**-click the second and press **C**. Drag the divider to compare details. Press **C** over the Viewer to cycle comparison modes or exit.

![Wipe comparison between two renders](spaces/images/compare-wipe.jpg)

## Where the files go

Spaces Save writes a file on every run. Look in `Review` under ComfyUI’s output folder. If **Save in context** is on, the shot path takes precedence. Save the workflow separately to keep the graph.

Already using **Save Image** or another save node? Queue it as usual. Spaces shows new saved media under **ComfyUI** in History. Adding a second save node would write a second copy.

## Continue

[Tour the spaces](spaces/index.md) to see where each task lives.

- Press **?** over the Viewer for [keyboard shortcuts](spaces/pages/hotkeys.md).
- Open [Paint](spaces/pages/paint.md) for a layered retouch or [Edit](spaces/pages/edit.md) to assemble a sequence.
- With a configured [Agent](agent/using-agentY.md), select thumbnails and refer to “the selected images” in chat. Check the [execution mode](agent/execution_modes.md) before sending private material.
