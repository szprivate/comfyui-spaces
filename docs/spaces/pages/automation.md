# Automation

Turn a workflow or a Spaces document into a single node. Feed it a list of shots, run a test, and review the results before they reach the next stage. Open **Spaces → Automation**. The graph lives in its own tab. You can keep editing the original in its own space.

In **Build**, the five buttons below the divider on the left add **Media**, **ComfyUI Workflow**, **Agent task**, **If / Else** and **Artist approval** nodes. Click to add a node at the end of the graph or drag it to a specific spot. Press **Tab** to search all nodes. The shortcuts disappear in **Run**, where you review results.

Use **File** to save, open, import or export an automation. In **Edit**, add nodes and configure roles. Choose **View → Run history** to review results and **View → Graph** to resume editing. **View** also lets you fit the graph or hide the node library.

## Try a grade match

1. Choose **Match a look** on an empty graph. Drag two or more stills from **History** onto **Plates**. Check that the paths in the inspector are in cut order, one per line.
2. Drop the approved still onto **Look frame**. The same image drives the grade and the review. Select **ColorMatch · stills** to adjust the amount from 0 to 1. This starter Comp renders a 1920 × 1080 still per shot.
3. Choose **Test one** and confirm the jobs. In **Run**, open the first Comp result. Inspect the render or open the editable Comp. Group steps such as Sequence QA and Assemble cut wait for a full run.
4. In **Build**, select **Sequence QA** and edit the brief. For example, “Keep the warm key on faces. Flag a change in shadow colour across a cut. The blue corridor in shot 3 is intentional.” Use **Resume** to process the remaining shots.
5. In **Run**, click a result to see the file and findings. Review each **waiting** shot under **Artist approval**. Approve the ones you want to keep. **Resume** continues downstream work.

Use **Review a sequence** to check existing media without rendering a grade. Start the [Agent](../../agent/using-agentY.md) and enable QA for automated review. Choose a vision model for the built-in judge or use a connected client. Rendering and manual approval can also run alone.

## Turn an environment brief into a 3D scene

![The Environment to 3D template sends the original brief and the generated concept image to a second agent selected in the Inspector.](../images/environment-automation.png)

1. Choose **Environment to 3D** on an empty canvas. Select **Environment brief** and type the shot description in the **Inspector**. Include camera height, foreground objects, distances and light direction.
2. **Generate concept** asks the Spaces Agent for one still. Optionally connect **Media** to its **Reference** input. If you have an approved concept, remove **Generate concept** and connect the approved still directly to **Build 3D scene**.
3. Select **Build 3D scene**. The default is **Codex via MCP**. Choose a vision-capable model in [Codex](#use-gpt-in-codex-for-one-stage) or another connected MCP client. The client receives the image and the original brief.
4. Choose **Run all**. When the request appears, copy the prompt from **Run** and paste it into that client. Leave Automation open. Spaces checks the returned layout and saves a new document.
5. Click the completed scene result and choose **3D scene ↗** in the Inspector. Look through **Concept camera** and increase the reference opacity to check the match against the original image.

Double-click the **Build 3D scene** header to see **Design environment → Create scene**. You can connect the same layout to another scene, add lights, or insert a **Render preview** before review.

The result is an editable blockout with a camera, lights and coloured primitives. Use it for framing, scale and staging. Detailed modelling and texturing are separate steps. The camera uses the concept image’s resolution. The reference links to that file, so keep it available.

## Matchmove plates in one environment

1. Choose **Matchmove plates** on an empty canvas. Drag the shots from **History** onto the **Plates** Media node. Use up to 16 distinct plates of the same location with overlapping views. Moving shots need a common frame rate.
2. Select **Matchmove plates**. In the **Inspector**, describe shared landmarks and any known measurements. For example, “The red door is 2.1 m high. Use its threshold as the origin. The columns in A and B are the same pair.” Choose **Auto**, **Free camera** for translation with parallax, or **Tripod** for rotation only.
3. By default, one frame of a numbered sequence brings in the **whole sequence on disk**. For independent numbered photos, choose **Numbered images → Separate stills**. Each still gets an estimated static camera.
4. Choose **Run all**. **Test one** skips this group stage. [Matchmove](matchmove.md) tracks and solves moving plates locally. When the request appears, copy the prompt into [Codex](#use-gpt-in-codex-for-one-stage) or your chosen vision-capable MCP client. The local queue holds labelled JPEG previews of the first and last views, camera data and available 3D landmarks. The agent uses them to build one blockout with lights and place each camera.
5. Click the completed result and choose **3D scene ↗**. Shots start together at frame zero. The timeline spans the longest shot. Look through each camera, enable its **Plate** image plane for comparison and scrub the shot. For stills, raise the camera reference opacity. Adjust the **Placement** group to move or rotate a camera without changing its animation.

![The expanded Matchmove group tracks each plate, collects cameras, asks Codex to reconstruct the environment and saves an aligned scene.](../images/automation-matchmove.png)

Double-click **Matchmove plates** to edit the nine stages. **Group plates** identifies sequences, **Unpack list** starts one row per plate, and **Track features → Solve camera → Evaluate solve** runs locally. **Collect** brings all cameras together. Only **Reconstruct environment** requests an agent. **Create scene → Align cameras** saves the editable result.

**Evaluate solve** reports a pass when the measured RMS is within the limit. A still has no measured error. To require a decision for failures and static cameras, insert **Review gate** before **Collect**, choose **Camera** as the item type and connect both the camera and the pass output to the gate. The supplied group records the measurements and continues by default.

The result is a starting point for layout. **RMS** measures how closely the local solve reprojects tracked features within one plate. Check cross-shot alignment and scale against common landmarks yourself. Low parallax, moving foregrounds and unknown lenses can make the match ambiguous. An incomplete solve stops the stage. Check the named plate in Matchmove, then reset the stage and resume. Reset after replacing source files on disk as well.

## Reuse a group of nodes

1. Drag a marquee around the nodes and choose **Create subgraph** in the Inspector. Name the group. Existing external wires stay connected. If grouping would introduce a cycle, include the intermediate nodes in the selection.
2. Open **Expose ports & parameters** to choose which inputs and results appear on the group. Edit the labels. Disconnect a wired port before hiding it. Fixed controls such as a While limit remain parameters.
3. Choose **Save to library**. Each save under the same name creates a numbered version in this browser. Drag a version from **Subgraphs** to insert an independent copy. **Manage subgraphs…** removes local versions. Existing graphs keep their snapshots.
4. To change the internals, double-click the group header or select **Expand and edit**. Click a node body to inspect just that node. Select the finished nodes and group them again. Grouping and expanding preserve checkpoints. Changes to values invalidate dependent results.
5. **Publish to team** writes a numbered copy to the shared viewer host. Anyone with access to that host can load it with **Load team library…**. Team versions are append-only and numbered separately from your local library. Check paths, prompts and workflow settings before publishing. The media and run history stay outside the snapshot. Inspect shared graphs before running them.

### Two starting points

**Storyboard from script** takes screenplay text. The Storyboard Artist returns an ordered list of prompts. Check the planned number of generations when Automation unpacks the list. The Spaces Agent generates one panel per prompt. Sequence QA checks screen direction, action and lighting across cuts before **Create clip → Create timeline** saves an editable OTIO. Use at least two panels for this review. Expand the group to substitute an approved image workflow or change the reviewer. Set **Seconds per clip** on the group.

**Replace background** takes a background, ordered foreground plates and matching foreground mattes. A single background is reused across shots. The starter thresholds the first frame of each matte, creates an editable Comp and renders a still by default. Review the edges and contact lighting across shots, then approve each shot. For animated mattes or a lighting correction, expand the group and replace the processing steps with the artist’s Comp or approved workflow. The review brief flags lighting issues. It does not relight the plate.

## When does a model run?

The graph runner schedules jobs and enforces your review decisions. The **LLM** label identifies stages where the runner asks the Agent for help. **Agent task** starts a turn for each input row. **Shot QA** asks for a verdict on each result. **Sequence QA** reviews the ordered batch in groups. Completed stages reuse their saved results on resume.

For a grade match with only manual review, remove Sequence QA and connect the Comp result directly to Artist approval. That graph makes no LLM requests. ComfyUI workflows can call their own models, and Motion uses the Agent host for rendering even without an LLM.

### Configure a typed task

Add **Agent task** and choose **Mode → Agent task · typed**, then choose a **Preset**. You can also press **Tab** and search directly for a role such as **Storyboard Artist** or **Colourist**. In the Inspector, edit the role description, instructions, named inputs and named outputs. Choose **Per item** or **Once per collection**. A collection task receives each input in row order and returns one set of results. Choose a provider directly or use a role assigned in **Roles**.

- **Spaces Agent** uses a fresh call to your configured QA model with no tools. Select a vision-capable model for pictures. **Codex via MCP**, **Claude via MCP** and **Other MCP client** use the connected client's model. The automatic Codex CLI option is limited to the original text and QA tasks.
- Enable **Inspect attached media** for images or masks. Each request accepts up to 16 media attachments. Video evidence uses one sampled frame. Use **Extract frames** for explicit sampling. Scene, Comp and timeline inputs supply a document name. Connect a rendered preview to let the model see the result.
- Enable the relevant capability for a layout, geometry, transforms or camera placements. The host checks returned fields and types. Connect a separate node to apply the result. For example, connect **Colourist → Apply grade** and feed the same plate to both nodes. The task proposes gain, offset and gamma.
- For a custom review, connect the **Continuity Supervisor** preset to **Read report**. Connect its **Pass** and **Summary** outputs to **Review gate**, and the original media to **Item**. A failed verdict holds the items for a person. Choose **Artist approval** when every shot needs a decision.

## Use GPT in Codex for one stage

1. In **Engine settings → Builds & engine → Build settings → Connect MCP clients…**, connect Codex. Start the local Spaces build and Agent host. Restart Codex after installing or updating the tools. In a terminal, `codex mcp list` shows the configured servers. Sign into Codex with your ChatGPT account and select a model that can see images.
2. In **Automation → Match a look**, add the stills and reference. Select **Sequence QA** and choose **Reviewer → Codex via MCP**. You can also choose a client on **Shot QA** or select **Agent** on an **Agent task** for a text response. Existing graphs default to **Spaces Agent**.
3. Use **Run all**. When the run says **Waiting for Codex**, click **Copy Codex prompt** and paste it into your Codex conversation. Keep the Automation tab open. The prompt identifies this run and provider. Confirm the MCP calls in the client if asked.
4. Codex retrieves the brief and labelled frames through Spaces MCP. The client supplies the model. The local Agent host holds requests and results without starting its own model turn. Your client plan and limits apply. A client handoff never switches to a paid API if the client is missing.
5. Spaces picks up the findings and advances passing work. Open a result to inspect the numbered shots and notes. Failed or unavailable reviews need attention. **Artist approval** still waits for you. If another external stage starts after the client stops checking, use its copy button again.

The same flow works with **Claude via MCP** and **Other MCP client**. Choose a trusted client with image support. The provider label helps the client find its work. Any client with the same local Agent identity can access that user's pending work. Review the brief and files before running, especially when using a cloud model. The client receives the brief, names, resized stills, reference images and sampled video frames. Personal credentials stay with the client.

For Shot QA, Spaces also measures supported technical requirements such as aspect ratio on the original file. A visual pass cannot override a failed measurement.

Use **Roles** in the Build toolbar to map Creative Director, Continuity Supervisor, Technical QA, Production Assistant and Compositing Supervisor to providers in this browser. Assign a role from the same dropdown on a node. Each collaborator can set their own mapping. An unassigned role stops the run before work starts. A submitted request keeps its original provider when you resume.

**Pause** leaves posted requests open. Use **Resume** after a pause or reload. Resetting a stage or starting a new run withdraws its outstanding requests when the host is reachable. It cannot recall frames already sent or stop an active model call. Requests expire after seven days. The local queue is in `agentY/.cache/automation/`. For a custom Agent port, set `AGENTY_HOST_URL` in the MCP client's environment. See the [MCP guide](../../mcp.md).

### Optional automatic Codex

Select **Codex CLI · automatic** to run a separate local `codex exec` job for each task or review group. This option is off by default. Enable it only on a trusted, single-user workstation where the plan permits automated use.

1. Install the Codex CLI on the Agent host. Sign in with ChatGPT under the account running the host. Check `codex login status`. A CLI with `--ignore-user-config`, `--ephemeral`, image input and structured output support is required.
2. Start the Agent host with `AGENTY_AUTOMATION_CODEX=1` in its environment. Confirm the node's automatic provider in the run summary.
3. No conversation or MCP prompt is needed. The worker uses the CLI default model in a temporary read-only workspace with the brief and review images, without loading user configuration. A missing login, unsupported CLI, invalid response or timeout holds the stage. Check the original job before resetting. Usage limits still apply.

## Build a graph

Drag a thumbnail from **History** onto empty canvas to create a **Media** node. Click to select without leaving Automation. Use **Shift** for a range or **Ctrl** / **Cmd** to add individual items. Double-click a thumbnail to open it.

One file works as a shared reference. Drag a selection together for an ordered batch. Each frame in a History image sequence becomes a separate row. A movie stays one file. Select the node to check or reorder paths in the inspector. You can also add **Media** from the library and choose **Browse…**.

Drop onto an existing media source to replace its contents. Its position and connections stay in place. Results for that source and its downstream nodes are cleared. Saved graphs with **Shots** and **Reference** still open. An old **Reference** takes one file.

Automation stores file paths. It copies browser-only History media into ComfyUI input and saves temporary ComfyUI previews in the output folder so they survive a restart.

In **Build**, the node library on the left starts with all sections collapsed. Click a heading to expand or close it. Drag the right edge to resize the library. Click the small arrow on that edge to hide it or bring it back at the same width.

Double-click empty canvas or press **Tab** with the canvas focused to add a node at the pointer. Type to filter the menu. Click a result or use **↑** and **↓** followed by **Enter**. **Esc** dismisses the menu. You can also use **+ Add node** in the toolbar or drag a node from the library. The node search includes collapsed sections.

### Choose a node mode

An ellipsis on a library node marks a choice of modes. Hover to see the choices. Add the node, then choose **Mode** in the Inspector. The canvas shows the selected operation. To insert a particular mode directly, press **Tab** and type its name, such as **Sequence QA**. When dragging from a socket, the menu starts with the first compatible mode for each node. Search for another mode to see its compatible sockets.

| Library node | When to use each mode |
| --- | --- |
| Quality review | **Shot QA** checks each result inside a loop. **Sequence QA** waits for the collection and compares neighbouring shots. |
| Approval | **Artist approval** always pauses for a person. **Review gate** pauses only when its **Pass** input is false. |
| Agent task | Choose a text reply for a prompt or a typed task for named inputs, outputs and role presets. |
| Plan environment | Design a layout from a concept image or reconstruct one from solved cameras. |
| Checkpoint | Name a saved result or choose **Cache** to reuse completed upstream work. |
| Extract frames | Choose a single frame by number or sample a list of frames. |
| Grade | Match a reference or apply supplied grade settings. |
| Composite | Create a Comp with a foreground and optional mask, or apply a masked layer to a still. |
| Add to scene | Add a shape, insert an existing object, add a camera or add a light. |
| Clip | **Create clip** sets a clip ID, in point and duration for an image or video. **Trim clip** narrows that range. **Clip media** returns the original source file. |
| Timeline | Create a timeline from clips, add clips or arrange the cut. |

Switching mode keeps compatible connections. Disconnect wires that need a different socket first. **Undo** restores the previous mode and settings. **For**, **For Each** and **While** have separate entries because each defines how a loop runs. **Switch** chooses between two computed values. **If / Else** controls which branch runs.

Select a node to edit its parameters in **Window → Inspector**. A connected input shows the name of the node supplying its value. Closing the dock keeps the controls beside the graph. In **Run**, select a result to inspect it.

Drag between sockets in either direction. Compatible ports light up. Drop on a node body to use a free compatible port, or on a specific input to replace its connection. You can also click an output and then an input.

| To | Gesture |
| --- | --- |
| Add a connected node | Drag from a free socket to empty canvas. Search the compatible choices and pick a port. |
| Move a wire | Drag its connected input to another input. Press **Esc** to cancel. |
| Disconnect | Click the wired input or drag it to empty canvas. |
| Cut several wires | Hold **Y** and drag a stroke across the wires. Release the mouse to cut them in one edit. |
| Swap inputs | Press **Shift+X** to swap the first two eligible inputs on each selected node. Incompatible swaps leave both wires in place. |
| Insert a node | Drag a free node by its header until its centre is over a compatible wire. Release when the wire highlights. |

Use **Undo** and **Redo** in the toolbar or the **Edit** menu. With the canvas focused, press **Ctrl/Cmd+Z** to undo and **Ctrl/Cmd+Shift+Z** or **Ctrl+Y** to redo. Each open Automation tab keeps up to 80 graph edits. Changes to processing or wiring clear affected checkpoints. Undo leaves rendered files, submitted jobs and review actions outside graph history.

Navigation matches the [Comp node graph](comp-reference.md#the-node-graph). Drag empty space to pan, or hold **Alt** and drag empty space. A middle-button drag pans even over a node. Scroll to zoom around the pointer. Press **F** or click **Fit** to frame all nodes. Panning keeps your selection. Clicking empty space clears it.

**Shift-click** a node to add it to the selection or remove it. **Shift-drag** from empty canvas to draw a marquee. Nodes highlight as the box touches or encloses them. Hold **Ctrl** or **Cmd** with **Shift** to add to the selection. Press **Esc** during the drag to restore the previous selection.

Drag any selected node to move the group. Click a node body to inspect just that node, or click empty canvas to clear the selection.

**Alt-drag** a node or selected group to duplicate it. Press **Esc** during the drag to cancel. With the canvas focused, use the **Edit** menu or the shortcuts below. Copies retain parameters and wires between selected nodes. They start with fresh run history.

| Action | Shortcut |
| --- | --- |
| Copy selected nodes | **Ctrl/Cmd+C** |
| Cut selected nodes | **Ctrl/Cmd+X** |
| Paste at the pointer, including in another Automation tab | **Ctrl/Cmd+V** |
| Paste with incoming wires from the same graph | **Ctrl/Cmd+Shift+V** |
| Duplicate in place with a small offset | **Ctrl/Cmd+D** |

Select one or more nodes and press **Delete** or **Backspace**, or choose **Remove** in its inspector. This removes its wires and clears results that depend on it. The original source files and approved library copies stay intact.

- Right-click a History selection or selected Edit clips to create an automation from them. Edit supplies whole source files in cut order. Trims, retimes and transitions stay in the original cut.
- **Variations** supplies one value per line, such as a prompt, title or number. Lists of equal length pair by position. A single value, such as one file or a **String**, applies to every row.
- **Agent task** takes a brief and an optional reference. Its reply is text. To storyboard a scene, ask for one self-contained image prompt per line in edit order. Open the reply, choose **Use lines as variations**, check the shot list and wire it to the prompt of an image workflow. Answer any follow-up questions in the Agent panel.
- Send the boards through **Sequence QA** and **Artist approval** to **Assemble cut**. Choose seconds per clip and FPS. Open the resulting OTIO in [Edit](edit.md) to refine timing and cuts.

### Values and operations

Press **Tab** to search for a node by name or category. Hover over a socket for its type. These nodes run locally without a model call.

| Category | Nodes | Example |
| --- | --- | --- |
| Values | Int, Float, Boolean, String, Combo | Set a seed, strength, switch, prompt or list choice. Combo selects a line by number, starting at 1. |
| Math & comparison | Math, Round to Int, Compare, Boolean Logic (including Not) | Multiply a width by a scale factor, then round the result before connecting it to an integer input. |
| Values → String tools | Join Strings, Replace String, String Length, String Case | Combine a shared style with a shot description and replace a placeholder in a prompt. |

For a conditional variation, connect **For → Value** to **Compare → A**, set the operation to **>** and B to 3. Wire the Boolean result to **If / Else → Test instead of item**. Choose **Equals** and enter `true` in **Compare with**. Connect the items to be routed to **Item**.

When adding a workflow, Spaces reads ComfyUI’s registered input definitions and saved socket types. **INT** accepts safe whole numbers, **FLOAT** accepts finite numbers, **BOOLEAN** accepts true or false, and **STRING** carries text. **COMBO** uses the installed choices where available. An integer can feed a float. Use **Round to Int** for the reverse. Without type metadata, numeric widgets retain the generic number type. Reimport older workflow snapshots to pick up the new types.

Media passes between workflow nodes as files. Keep in-memory objects such as MODEL, CLIP, VAE, CONDITIONING and LATENT inside a ComfyUI workflow.

### Collections and native operations

An item travels down a wire once per row. **Collect** turns the ordered rows into a single list. **Sort list**, **Filter list** and **List item** work on a list. **Unpack list** turns one list back into rows. Choose the item type before wiring. A single value is shared across rows. Two batches must have equal lengths. **Test one** skips collection stages and their dependents.

| Task | Example |
| --- | --- |
| Check plates | Use **Metadata** for dimensions and frame rate. **Extract frame** starts at zero. **Contact sheet** packs the first frames into one image. |
| Prepare a paint pass | Use **Create mask** with an alpha or colour channel. **Inpaint · Heal** uses the local Paint smoothing tool. **Extend canvas** supplies transparent padding and a mask for a separate generative workflow. |
| Reuse a scene | Connect **Load scene → Add object → Set transform → Add camera → Render preview**. Use a unique item name for transforms. The preview creates an editable Comp. |
| Track an object | Connect separate **Track features** nodes for the background and the object. Set the object region in pixels. Feed the camera solve and object tracks from the same moving plate to **Solve object**, then **Apply object motion**. |
| Build a cut | Connect **Create clip → Trim clip → Create timeline**. **Arrange timeline** takes each clip number once, starting at 1. **Add clips** and **Arrange timeline** save copies. Open the OTIO in Edit to refine it. |

Still proxy, masks, Paint operations and RGB difference use display-referred images. Use Comp for HDR finishing. **Measure difference** compares equal-size images pixel by pixel. It measures a change in the same framing and cannot judge continuity across camera angles.

### Connect multiple clips

Choose **Edit → Clip** in the node library to add **Create clip**. Connect its output to **Clip 1** on **Create timeline**. Connect another clip to **Clip 2** and a new socket appears. You can also drag a wire onto the node header to fill the first free compatible input.

The cut follows socket order from top to bottom. Empty sockets are skipped. Each socket accepts a single clip or a batch from **Create clip**. For example, connect a title card to **Clip 1**, five storyboard panels to **Clip 2** and an end card to **Clip 3** for a seven-clip timeline. **Shift+X** swaps the first two clip connections.

To extend a cut, choose **Add clips** as the Timeline node’s mode. Connect the existing cut to **Timeline** and the new clips to the numbered inputs. The result is a new timeline with the original clips first.

### Logic and loops

Press **Tab** and search for **Logic**. These nodes run locally. A loop produces an ordered batch for the connected nodes. Each iteration has its own checkpoint. Keep the graph flowing forward without wiring an output back to an earlier node.

- **For** produces a range. Set Start to 10, Count to 3 and Step to 5 to send 10, 15 and 20 to a workflow seed. Iteration counts from 1.
- **For Each** takes a connected batch or one item per line. Set **Repeats per item** to 3 to generate three variations for each plate. Connect **Item** to the image loader and **Iteration** to the seed. **Item number** stays the same across repeats. Each loop supports up to 10,000 output rows.
- **While** emits a numeric counter while it stays below the limit. Set a positive step and an iteration cap. The planner rejects a range that exceeds the cap.
- **Switch** selects one of two available values. Both inputs run. Use **If / Else** ahead of expensive work to skip a branch.
- **If / Else** routes each item to **Then** or **Else**. Compare the item itself or wire a separate text value into **Test instead of item**. Text comparisons are case sensitive. Greater than and Less than compare numbers. Inactive branches show **skipped** and submit no jobs.
- **Merge** combines two branches in the original order. Connect both inputs. Exactly one branch must supply each row. Failed reviews and pending approvals still block that row. Merge split batches before **Sequence QA** or **Assemble cut**.

**For**, **For Each** and **While** draw brackets around the nodes that run per iteration. The brackets follow the wires through both branches of **If / Else** and through **Merge**. They stop before **Sequence QA** and **Assemble cut**, which take the batch together.

![Plates feed a For Each loop around Shot QA and Artist approval. Sequence QA sits outside the closing bracket.](../images/automation-loop.png)

Each member has a matching color mark on its header. A node in two loops shows both marks. Hover over the header to see the loop names. To move a loop, click its **For** or **For Each** node, choose **Select loop** in the inspector, then drag a selected header. Unconnected nodes stay in place even if they sit inside the brackets.

For example, connect **Media** to **If / Else**, choose **Contains** and enter `_night_`. Wire **Then** to a night grade and **Else** to a daylight grade. Feed both results into **Merge**, then check the full sequence with **Sequence QA**. For prompts and other strings, set **Item type** to **Text** before wiring the logic nodes.

### Build a ComfyUI workflow inside Automation

Automation switches on **Pin** beside the context selector. Opening a ComfyUI working copy keeps your [History](history.md) and open tabs in place. Leaving Automation releases the automatic pin. Click **Pin** to override it.

1. Press **Tab** and choose **ComfyUI Workflow**. Double-click the node to open a working copy in the **ComfyUI Graph** panel.
2. Select **+ Image**, **+ Video**, **+ Audio** or **+ Mask** in the Automation Inspector. You can also find these inputs in ComfyUI under **Spaces → Automation**. Give each a name such as *Plate* or *Background*. Each name becomes an input socket. **Image** provides both image and mask outputs. **Mask** reads the red channel of a grayscale matte.
3. Wire the placeholders into the ComfyUI graph. Finish with a save or preview node that returns one file per item. While that ComfyUI tab is active, choose **Apply workflow** in the Inspector. Apply again after editing to update the Automation snapshot.
4. Connect **Media → For Each → ComfyUI Workflow**, using the item output for the plate. Wire a single shared background directly to the second input. Use **Test one** before running the batch. Automation fills the placeholders for each iteration and leaves the editable graph intact.

For a shortcut, drag a media output into empty space and choose **ComfyUI Workflow · Image** or another media type. The workflow starts with the matching placeholder already connected on the Automation canvas.

Run graphs with placeholders from **Automation**. ComfyUI’s own Run button has no media to supply to those placeholders. Ordinary file loaders also work. To start from an existing graph instead, choose **Use current canvas** on a new workflow node.

### Reuse a workflow or document

In **Build → ComfyUI Workflows / Apps**, choose **Current canvas** or **Import JSON…** to add a workflow once. To reuse a saved workflow, open **Manage workflows…**, search by filename or folder and click **Approve**. Click or drag the approved entry into any automation. Saving a workflow in ComfyUI or generating one with the Agent never adds it to this list automatically.

To start from an example, expand **Official ComfyUI templates**. Browse a category or search by title, tag or model. The catalogue loads on first expansion. Choosing a template adds a node without running it or approving it. Templates may require additional models, nodes or an API account.

For a Spaces document, choose an entry under **Open documents**. In [Comp](comp.md), [Motion](motion.md) or [3D](3d.md), you can also start with **File → Create automation…**.

Select the new node and open **Expose inputs & outputs**. Expose just what changes between shots. **Lock value** fixes a control and prevents wiring it. Double-click the node header to open a source copy. After editing, return to Automation and choose **Apply workflow** or the matching open document. Use **Update from canvas** to capture an existing canvas without opening a working copy. This replaces the snapshot and resets dependent results. Disconnect changed controls first.

Choose **Approve for library** on a workflow node to keep its current settings and exposed controls. Approvals save a snapshot in this browser for the current ComfyUI user. Later edits to the source file leave the approved version unchanged. **Manage workflows… → Remove** takes the copy out of the library and leaves the original file and existing automations intact. To use a newer version of a saved file, approve it again after removing the old copy.

| Source | Controls and results |
| --- | --- |
| ComfyUI | App inputs and outputs are used where available. Expose scalar widgets and file loaders as needed. Each selected output must return one media file per shot. A single native subgraph with free IMAGE ports gets load and save nodes automatically. Wrap other socket types in a runnable workflow. |
| Comp | Connect plates, scene files and static controls. Keep the editable Comp, its output or individual Write inputs. Renders use fresh destinations. Stills use PNG and movies use MP4. |
| Motion | Vary assets, text and static layer properties. Keep the editable document or render an MP4. |
| 3D | Vary supported camera, transform, light and material values. Feed the resulting scene into a Comp SceneFile node and set Render3D to the 3D space renderer. |

For a background replacement, drag the plates from History onto the canvas and wire their **Media** output to the plate loader in the artist’s workflow. Drop the approved matte painting separately and connect it to a second loader. Lock the look settings. Check edges and ground lighting with **Shot QA**, then compare neighbouring shots with **Sequence QA**. Existing Agent hooks still run on the ComfyUI canvas. Use a processing workflow without live hook control nodes inside Automation.

## Review and recover

- **Shot QA** evaluates one output at a time. **Sequence QA** waits for the full input list and checks overlapping groups in order, sharing a shot across each boundary. It uses one sampled frame per video. Review playback separately for flicker and timing. A brief can cite a saved team briefing with `@name`. The QA host needs access to the files at the same paths.
- Wire **Reviewed** to the next stage and **Report** to **Review notes**. A failed or unavailable review holds that branch. Inspect the finding, reset the stage or accept an exception. Accepting a sequence exception applies to the whole sequence. **Artist approval** always waits for a decision.
- For an extra generation on a failed **Shot QA**, choose **Retry once on failure** and an exposed, unlocked prompt with no incoming wire. The workflow must feed only that QA node. The correction appends findings to the prompt and keeps the original result for comparison. An unavailable verdict never triggers a correction.
- **Reset this stage** clears the selected result and its dependents. **Reset source for this shot** also clears its immediate media source. Changing a shared source or resetting a sequence can affect the entire batch. **New run** clears checkpoints and decisions while leaving output files on disk.
- **Pause** takes effect after the current job. Keep the tab open for the batch to advance. After interruption, **Resume** uses saved job IDs when available. Check the original queue before resetting an unconfirmed submission to avoid duplicate charges.

**Checkpoint** gives a result a named place in Run. To start over while keeping expensive upstream work, insert **Cache** and use **Reuse cache**. This retains completed inputs to the cache and clears later steps. Reviews and manual decisions must run again. Reset the sources if files changed on disk.

To retry a typed task, give it an item output and a Boolean pass output. Connect both directly to one **Retry** node and leave the task's other outputs disconnected. Select the matching item type and set one to five additional attempts. When the task returns false every time, the last result waits for a decision. A missing or invalid reply stops the task. **Notify** shows a message in Spaces.

## Save and share

Graphs, checkpoints and decisions autosave in this browser for the current ComfyUI user. Choose **File → Open automation…** to search saved graphs by name. Click a result or press **Enter** to open the first match. In Build mode, expand **Reuse a document** under a saved graph to add a copy of one of its document nodes to the current graph.

**Export** saves a `.automation.json` with snapshots, prompts, settings and paths. Media, model files, run history and approvals stay local. Check for private information before sharing. Import only trusted graphs, verify file paths and inspect the planned work before confirming. Workflows and agent calls can incur charges.
