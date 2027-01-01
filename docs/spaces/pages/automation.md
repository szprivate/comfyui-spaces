# Automation

Turn a workflow or a Spaces document into a single node. Feed it a list of shots, run a test, and review the results before they reach the next stage. Open **Spaces → Automation**. The graph lives in its own tab. You can keep editing the original in its own space.

## Try a grade match

1. Choose **Match a look** on an empty graph. Click **Shots** and browse for two or more stills. Check that the paths are in cut order, one per line.
2. Select **Reference** and choose the approved look frame. The same image drives the grade and the review. Select **ColorMatch · stills** to adjust the amount from 0 to 1. This starter Comp renders a 1920 × 1080 still per shot.
3. Choose **Test one** and confirm the jobs. In **Run**, open the first Comp result. Inspect the render or open the editable Comp. Group steps such as Sequence QA and Assemble cut wait for a full run.
4. In **Build**, select **Sequence QA** and edit the brief. For example, “Keep the warm key on faces. Flag a change in shadow colour across a cut. The blue corridor in shot 3 is intentional.” Use **Resume** to process the remaining shots.
5. In **Run**, click a result to see the file and findings. Review each **waiting** shot under **Artist approval**. Approve the ones you want to keep. **Resume** continues downstream work.

Use **Review a sequence** to check existing media without rendering a grade. Start the [Agent](../../agent/using-agentY.md) and enable QA with a vision model for automated review. Rendering and manual approval can also run alone.

## When does a model run?

The graph runner schedules jobs and enforces your review decisions. The **LLM** label identifies stages where the runner asks the Agent for help. **Agent task** starts a turn for each input row. **Shot QA** asks for a verdict on each result. **Sequence QA** reviews the ordered batch in groups. Completed stages reuse their saved results on resume.

For a grade match with only manual review, remove Sequence QA and connect the Comp result directly to Artist approval. That graph makes no LLM requests. ComfyUI workflows can call their own models, and Motion uses the Agent host for rendering even without an LLM.

## Build a graph

Click or drag nodes from the library. Click an output socket, then a matching input. Click a wired input to disconnect it. Drag the header to move a node, drag empty space to pan and scroll to zoom. **Fit** brings the graph back into view.

- **Shots** takes full file paths. Right-click a History selection or selected Edit clips to create an automation from them. Edit supplies whole source files in cut order. Trims, retimes and transitions stay in the original cut.
- **Variations** supplies one value per line, such as a prompt, title or number. Lists of equal length pair by position. A single value, such as a **Reference** or **Text / brief**, applies to every row.
- **Agent task** takes a brief and an optional reference. Its reply is text. To storyboard a scene, ask for one self-contained image prompt per line in edit order. Open the reply, choose **Use lines as variations**, check the shot list and wire it to the prompt of an image workflow. Answer any follow-up questions in the Agent panel.
- Send the boards through **Sequence QA** and **Artist approval** to **Assemble cut**. Choose seconds per shot and FPS. Open the resulting OTIO in [Edit](edit.md) to refine timing and cuts.

### Reuse a workflow or document

Choose **Current canvas**, a saved workflow, **Import JSON…** or an entry under **Open documents**. In [Comp](comp.md), [Motion](motion.md) or [3D](3d.md), you can also start with **File → Create automation…**.

Select the new node and open **Expose inputs & outputs**. Expose just what changes between shots. **Lock value** fixes a control and prevents wiring it. Double-click the node header to open a source copy. After editing, return to Automation and choose **Update from canvas** or the matching open document. This replaces the snapshot and resets dependent results. Disconnect changed controls first.

| Source | Controls and results |
| --- | --- |
| ComfyUI | App inputs and outputs are used where available. Expose scalar widgets and file loaders as needed. Each selected output must return one media file per shot. A single native subgraph with free IMAGE ports gets load and save nodes automatically. Wrap other socket types in a runnable workflow. |
| Comp | Connect plates, scene files and static controls. Keep the editable Comp, its output or individual Write inputs. Renders use fresh destinations. Stills use PNG and movies use MP4. |
| Motion | Vary assets, text and static layer properties. Keep the editable document or render an MP4. |
| 3D | Vary supported camera, transform, light and material values. Feed the resulting scene into a Comp SceneFile node and set Render3D to the 3D space renderer. |

For a background replacement, wire **Shots** to the plate loader in the artist’s workflow and an approved matte painting to a second loader. Lock the look settings. Check edges and ground lighting with **Shot QA**, then compare neighbouring shots with **Sequence QA**. Existing Agent hooks still run on the ComfyUI canvas. Use a processing workflow without live hook control nodes inside Automation.

## Review and recover

- **Shot QA** evaluates one output at a time. **Sequence QA** waits for the full input list and checks overlapping groups in order, sharing a shot across each boundary. It uses one sampled frame per video. Review playback separately for flicker and timing. A brief can cite a saved team briefing with `@name`. The QA host needs access to the files at the same paths.
- Wire **Reviewed** to the next stage and **Report** to **Review notes**. A failed or unavailable review holds that branch. Inspect the finding, reset the stage or accept an exception. Accepting a sequence exception applies to the whole sequence. **Artist approval** always waits for a decision.
- For an extra generation on a failed **Shot QA**, choose **Retry once on failure** and an exposed, unlocked prompt with no incoming wire. The workflow must feed only that QA node. The correction appends findings to the prompt and keeps the original result for comparison. An unavailable verdict never triggers a correction.
- **Reset this stage** clears the selected result and its dependents. **Reset source for this shot** also clears its immediate media source. Changing a shared source or resetting a sequence can affect the entire batch. **New run** clears checkpoints and decisions while leaving output files on disk.
- **Pause** takes effect after the current job. Keep the tab open for the batch to advance. After interruption, **Resume** uses saved job IDs when available. Check the original queue before resetting an unconfirmed submission to avoid duplicate charges.

## Save and share

Graphs, checkpoints and decisions autosave in this browser for the current ComfyUI user. Reopen them under **Saved automations**. Click an indented document to reuse that single node in another graph.

**Export** saves a `.automation.json` with snapshots, prompts, settings and paths. Media, model files, run history and approvals stay local. Check for private information before sharing. Import only trusted graphs, verify file paths and inspect the planned work before confirming. Workflows and agent calls can incur charges.
