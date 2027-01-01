# Spaces field guide

Use this guide when a job spans more than one space. To look up a control while you work, open **Agent** on the right and ask a question. Give the name of the space and what you want to keep, for example “In Edit, how do I shorten one shot without leaving a gap?” Use [the manual search](agent/using-agentY.md#ask-about-spaces) for direct excerpts.

## Get started with Spaces

Launch a build and open **Viewer**. In the ComfyUI Graph panel, connect **Load Image** to **Spaces Save** and queue a picture. Pick another image and queue again. Choose both results in **History** and press **C** over the Viewer to compare. This [first exercise](first-run.md) works without a generation model. Use **Spaces** at the top left to [choose another space](spaces/index.md).

## Where is the ComfyUI Graph panel?

In Spaces Desktop, open **Spaces → Viewer**. The default 2D layout shows **ComfyUI Graph** below the picture. Click **ComfyUI Graph** on the left strip to show it in a saved layout. To restore the original arrangement, choose **Tools → Panel layout → Reset this space’s panels**. This resets the active space’s layout.

For a second monitor, drag the panel header out of the window. Drop it on another panel’s edge to split the area or in the centre to make tabs. Use **••• → Return to main window** to bring it back. The workflow stays live. See [desktop windows](spaces/pages/workspace.md#desktop-windows).

## Keep files beside the Viewer while switching spaces

Open **Files** on the left, drag the divider to set its width and click the pin at the bottom of the strip. Open **Edit** and check that Files is still visible. Closing the pinned sidebar also closes it in the other spaces. Unpin it for independent layouts. The right sidebar has its own pin. See [sidebars and density](spaces/pages/workspace.md#narrow-docks-and-density).

## See ComfyUI outputs in History without Spaces Save

Queue a fresh render with **Save Image** or **Save Video**. Check **History → ComfyUI**. If it’s missing, check **Engine settings → Workspace → Viewing and playback → Show ComfyUI outputs in History**. The node must report a saved file. Temporary previews and cached results are skipped.

Use **Spaces Save** for a specific History group, label, file format or shot path. It writes to disk on every run. To load one of the outputs as a new input, drag its thumbnail onto the graph. [Loading media](spaces/pages/viewer.md#loading-media) · [Spaces Save](spaces/pages/nodes.md#spaces-save)

## Compare two images or videos

Click the first History thumbnail and **Ctrl**-click the other (**Cmd** on Mac). Press **C** over the Viewer and drag the wipe divider. Press **C** again to cycle modes or leave comparison. Videos play frame-locked. To compare a continuous range, click the first thumbnail and **Shift**-click the last. For a contact sheet, select up to 16 items. [Comparing](spaces/pages/viewer.md#comparing)

## Use video as frames in a workflow

Drag the video from Files or History onto the graph. On **Spaces Image Load (OIIO)**, connect the first **VIDEO** output to a video node or use **frames** for an **IMAGE** batch. Set **frame_load_cap** to test a short range. Connect **metadata** to a text display to check the original format. The silent animated preview in Safari and other browsers shows at most 120 frames. It does not determine the loaded range. [Loader controls](tools.md#load-an-image-or-video)

## Choose between Paint and Comp

- To draw a matte for a workflow, select **Image Viewer Roto** on the graph and draw in the 2D Viewer. Connect **roto_mask** where the workflow needs a mask.
- To guide segmentation with points or boxes, use **SAM3** in Viewer with **Image Viewer SAM3 Collector**. The collector supplies prompts to ComfyUI-SAM3.
- For a layered still, right-click the History thumbnail and choose **Edit in Paint**. Save a layered **.ora** before cloning or generating a patch. Export a flat image for the workflow.
- For a foreground over a background, use **Merge** in Comp. Feed the foreground into **A** and the background into **B**. Check the foreground alpha or supply a mask.

[Roto and SAM3](spaces/pages/nodes.md#roto-and-sam3-collector) · [Paint](spaces/pages/paint.md) · [Comp](spaces/pages/comp.md)

## Match a camera to a plate and render a 3D object

Start in **Matchmove**. Choose the plate, mask moving objects and track stationary features. Check that each frame has at least eight tracks. **Solve the camera**, choose **Build in the scene** and **Look through it**. Put a box on a visible surface and scrub to check for drift before importing the final model.

In **3D**, save the scene and render one test frame through the solved camera. Try **Path traced** to check lighting. In **Comp**, combine the rendered foreground with the plate. Save the comp before writing the result so the render can link back to its source. [Camera solve](spaces/pages/matchmove.md) · [3D rendering](spaces/pages/3d.md#rendering-with-threejs) · [Dependencies](spaces/pages/dependencies.md)

## Assemble a cut or animate a title

In **Edit**, use **File → Timeline settings…** to set frame rate and resolution. Drag shots onto V1. Select a clip to adjust it in **Inspector**. **Dual viewer** shows Source and Timeline together. For a separate animated title, add a text layer in **Motion**, key its position with the stopwatch and save the scene. **Render** uses the Agent. Keep the poster PNG to reopen it with **Edit in Motion**. [Edit](spaces/pages/edit.md) · [Motion](spaces/pages/motion.md)

## Set context for a shot

Click **Set context** in the top bar. Check the sequence, shot and task, click **Apply** and save the workflow. The task separates histories. Leave **Route other save nodes to this shot** on to fill plain filename prefixes at queue time. A connected prefix takes priority. **Spaces Save** has a separate **save_in_context** switch.

For an AYON production, start Spaces from the correct task in AYON Launcher. Check the project, folder and task in the context button. Use **AYON → Workfiles** to open a different version. If History looks empty, check the build’s **User folder**. Select the parent of **default** because ComfyUI adds that directory itself. [Shot routing](spaces/pages/nodes.md#other-comfyui-save-nodes) · [AYON](ayon.md)

## Find the original workflow, scene or comp

Right-click the render in History and choose **Show dependencies**. Click the **3D scene** or **Comp** card to open the saved source. For a workflow, right-click the file in the dependency graph and choose **Open its workflow**. Keep the **agent_metadata** directory beside the media. A link points to the saved file as it exists now. Save the scene or comp before rendering to record the link. [Trace a render](spaces/pages/dependencies.md#trace-a-render)

## Configure an API key and choose a model

Open **Engine settings → Agent**. Choose **API keys**, then **Authentication (.env) → + Add API key**. For a custom OpenAI-compatible endpoint, choose **Other service…**, enter the service name, key and base URL, then enable **OpenAI-compatible LLM provider**. Choose the provider and model under **Models**. Save Agent settings and restart the host. Keep credentials out of chat. [Provider setup](agent/using-agentY.md#connect-an-openai-compatible-endpoint)
