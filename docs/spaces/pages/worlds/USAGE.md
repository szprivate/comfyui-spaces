# Worlds

[All spaces](../../index.md)

Turn a reference image into a scene you can walk through and review with the [Agent](../../../agent/using-agentY.md).

## Panels and tools

| Control | What to do here |
| --- | --- |
| Agent chat | Attach the reference and describe the scene. The World Builder runs the workflows. |
| World tab | Orbit the scene. Use **Reference** to compare it with the original photo. |
| Outliner and Parameters | Select an object and inspect its placement. |
| Walk and Note | Explore at eye level and attach feedback to a location. |

## Review a scene

1. Ask the Agent to open a saved world, or attach a clear street photo and ask “Build a walkable world from this picture. Check the required models with me first.”
2. In the World tab, start at the **Reference** camera. Compare the horizon and the size of nearby objects with the photo.
3. Press **Shift + J**, click to look around and use **W A S D** to move. Press **F** to pin a note such as “Move this bench back onto the pavement.” Press **Esc** to stop walking.
4. Ask the Agent to review the pinned notes. Return to the same viewpoint and check the change.

## Refine the result

**Note** or **Shift + N** lets you place pins without walking. Each pin keeps a snapshot and viewpoint. Edits made directly in the Channel Box stay in the tab. Ask the Agent to apply changes you want saved with the world.

**Match** adjusts the look against the reference. Keep the tab visible while it runs. The depth projection looks best near the reference camera. If it stretches from another angle, ask for a separate 3D object there.

## Models and storage

Worlds are stored in `output/worlds/<name>/`. The default workflows use Depth Anything V2 Large, SAM 3.1, Hunyuan3D 2.1, Z-Image Turbo, Chord, 4x-ClearRealityV1, RMBG-2.0 and Wan 2.2 Fun Inpaint 14B with lightx2v LoRAs. Check model availability and service charges before generating assets.

## Changing how steps are done

Every generative step is a ComfyUI workflow ("slot"), and you can swap one by asking, e.g. "use SHARP depth" or "use Meshy for 3D"; the choice holds for all worlds until changed back.

| Slot | Default | Alternatives |
| --- | --- | --- |
| depth | Depth Anything V2, 16-bit | SHARP metric depth |
| segment | SAM 3.1 | — |
| image_to_3d | Hunyuan3D 2.1 (textured from the picture) | Meshy with PBR (API credits) |
| texture_refine | Z-Image Turbo img2img | — |
| texture_generate | Z-Image Turbo | — |
| material | 4x upscale + Chord | — |
| sky | Z-Image panorama, 4x upscaled to 8192×4096 (only when no web HDRI fits) | the same at 2048×1024; Qwen-Image 360 (needs its LoRA) |
| scene_model | TRELLIS.2 (but the agent asks you) | Pixal3D, Hunyuan3D 2.1, SHARP, MoGe, Meshy, Tripo, any image-to-3D template |
| object_image | Z-Image + RMBG-2.0 | — |
| motion | Wan 2.2 Fun Inpaint loop | — |

Any workflow can fill a slot, including one of your own or a template from agentY's library. Title its nodes `IN:image`, `IN:prompt.text`, `IN:seed.seed` … for inputs and `OUT:mesh`, `OUT:texture` … on the save nodes. The pack's own are in `ComfyUI-ImageViewer/src/worlds/workflows/`, and `SCHEMA.md` there lists each slot's inputs and outputs. Textures come out tileable by default: diffusion runs through *Image Viewer Seamless Model* and *Image Viewer Seamless VAE Decode*, and a workflow of your own for a texture slot should use them too.

## Tips and current limits

- **Pictures that work best**: eye-level photos with a clear floor or ground, and objects standing on it. Aerials, close-ups and heavy wide-angle distortion build poorly.
- **HDR skies** load at 4K by default; 8K works but takes ~270 MB of graphics memory.
- **Wrong sizes** (a car 0.9 m tall) mean the camera tilt is off: ask the agent to fit the camera from the cars; this rebuilds the world, so objects and materials are added again after.
- **Rebuilds drop additions**: objects, materials, sky and motion added since are not carried over, so the agent rebuilds first and adds after.
- **Generated objects** only know the side the picture shows; their far side is a colour blur. Meshy gives fully textured objects, at a cost.
- **Procedural vegetation** (the trees and rocks the builder scatters) is stylised low-poly; for real-looking trees, ask for props ("scatter 20 pine trees like the ones in the picture").
- **Match** needs the world open in a visible browser tab; the agent's calibrate step waits for it.
- **Not yet here**: the Qwen 360 sky LoRA isn't downloaded, and a world can only be built from one picture at a time.
