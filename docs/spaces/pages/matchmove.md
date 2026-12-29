# Matchmove

[All spaces](../index.md)

Recover a camera move from footage so a 3D object appears fixed in the shot. Choose **Spaces → Matchmove** at the top left of the viewer. The solve lives alongside your 3D scene.

## Panels and tools

| Control | What to do here |
| --- | --- |
| **Plate** | Scrub the source footage and inspect the points that follow it. |
| **Matchmove guide** | Choose the footage, track features, solve the camera and build the result. |
| **Mask tools** | Exclude people, vehicles or reflections that move independently of the camera. |
| **3D viewport** | Look through the solved camera and check objects against the plate. |

## Track a moving camera

1. Pick a short shot with textured, stationary features at different distances. A sideways camera move gives you parallax.
2. Click **Choose the plate…** to load a file, or use **Open ▾ → From the History**. Check that the plate covers the shot.
3. Use **Draw Mask** if a moving subject fills the frame. Click **Track the plate**.
4. Scrub from start to finish. Check that points follow the same details. The solver needs at least eight tracks on every frame.
5. Click **Solve the camera**, then **Build in the scene** and **Look through it**.
6. Place a box on a visible surface. Scrub the shot. Its base should stay on that surface as the camera moves.

## Refine the solve

| Symptom | Next step |
| --- | --- |
| Tracking thins out mid-shot | Use **Find new points on the thin frames** or **Add a track by hand**. Solve again. |
| The box follows a moving subject | Mask the subject and track stationary background features. |
| The ground tilts | Select at least three points on the floor and choose **Ground from picked**. |
| Straight edges bend near the frame border | Check the lens step. Use a filmed chart or **Draw lines** and **Straighten the lines**. |

## Keep the shot editable

Keep the plate and the `.mm.json` tracking file together. Use **Open matchmove…** to revisit the solve. Save the built scene separately in [3D](3d.md). To transfer an orbiting camera’s motion to an object, see [Reverse a matchmove](3d-reference.md#reverse-a-matchmove).
