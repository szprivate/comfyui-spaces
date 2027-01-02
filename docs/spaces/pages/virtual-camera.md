# Virtual Camera

Use a phone or Quest as a camera in Image Viewer’s 3D space. Each take is an independent camera with editable position, XYZ rotation and vertical field-of-view curves. Save the scene normally as USD.

![Quest scene and pairing controls](../images/virtual-camera.png) ![Recording controls during simulated Quest tracking](../images/virtual-camera-live.png)

## Virtual Camera panel

Open **Window → Virtual Camera** in 3D. Choose a perspective camera under **Start from**, or use the current view. **Camera rig** creates a moving platform. **Lens** controls the shot and **Tracking** controls smoothing, scale, horizon and axis locks. While paired, the connection and recording controls stay at the top. Expand **Takes** to open a saved camera.

For a Quest, set up **Quest scene** before pairing. Use **Pair Quest via USB** with a data cable or **Pair phone / Quest via Wi-Fi** with trusted HTTPS. In Quest Browser, choose a tracking source and camera view. **Enter AR** opens Passthrough with the frame visible. **Enter VR** opens an immersive workspace.

![Quest setup with a loaded scene and the AR and VR options](../images/quest-start.png)

- **Load scene** transfers the geometry and animation that you enabled in Spaces. Quest renders the virtual scene in stereo. Wait for **Scene ready**.
- **Stream desktop** shows the live camera picture inside the frame. It skips scene transfer and works with large projects. Expect some delay. The picture is flat and the rest of the room stays visible in AR.

### Follow a group or locator

Before entering AR or VR, open **Movement & camera mount → Follow** in Quest Browser, or choose **Follow** beside **Start from** in Spaces. **Camera parent** uses the starting camera’s existing rig. Select a group or locator to follow its animation while keeping your initial framing.

For a car shot, choose a locator on the car and play the timeline. If the camera already has a single full-strength parent constraint to the car body, leave **Follow** on **Camera parent**. Keep the shot inside the range sent to Quest so the car and camera share the same animation frames. The camera moves with the car. Move the controllers to reframe, or disable **Tracking → Track translation** to lock the camera position relative to the car. Spaces saves your take under the selected group or locator and leaves the original camera unchanged.

Exit the immersive session to change the mount, view or tracking source.

## Send an animated scene to Quest

1. Set a short playback range for a first test. Wait for imported models and textures to finish loading.
2. In **Quest scene → Send**, choose **Animated scene**. Under **Include**, choose **Visible scene**, or select objects or groups in the Outliner and choose **Selected objects**. Groups include their visible descendants. A selection with no supported meshes produces a warning.
3. **Texture maps** starts off. Choose **512 px** for a first textured preview. Higher values increase transfer and GPU memory. Full-scene sharing also includes a supported sky panorama when textures are enabled.
4. Pair, choose **Load scene** and wait for **Scene ready** in Quest Browser. Scrub or play the Spaces timeline. The headset renders the transferred motion locally and follows the desktop playhead. Frames outside the transferred range hold the closest end pose.
5. After edits, open **Quest scene → Update scene**. This sends changed data and uses the current selection and playback range. Stop recording before updating. Disconnect to change the transfer mode or texture size.

The headset receives a renderable copy, including indexed meshes, instances, materials, lights, bone poses and blendshape weights. Spaces samples transforms after evaluating constraints, rigs and imported clips. The original project, source paths and scripts stay on the computer. The separate desktop picture can show everything in the viewport, even with selected-object transfer.

### Transfer a larger scene

Under **Virtual Camera → Quest scene**, choose **Animated scene** and turn on **Bypass size limits**. If a transfer already stopped at a limit, click **Update scene** to retry without pairing again. Turn the checkbox off to restore the limits for the next transfer.

**Save your work first.** A large scene can exhaust memory and close Spaces or Quest Browser. If that happens, try **Selected objects**, a shorter playback range or smaller textures.

By default, Spaces limits the encoded scene to 80 MiB, geometry to 32 MiB and motion to 16 MiB. It allows up to one million triangles including instances, 1,024 meshes, 4,096 transforms, 16 lights, 18,000 frames and 32 material maps within a compressed texture budget. The bypass lifts all these transfer limits. Your selection, playback range and texture resolution still apply. Custom shaders, path tracing, baked vertex caches, video playback on surfaces and desktop post effects can differ or be absent.

For heavy scenes, **Snapshot** shares a static preview of up to 65,000 triangles, with optional 256 px base colour thumbnails. **Monitor only** skips the 3D transfer and uses the desktop picture. Choose **Stream desktop** on Quest when using **Monitor only**.

## Control the timeline from Quest

In AR and full-scene VR, find **Timeline** below the frame. If camera controls are open, press **B** or select **Done** first. With the VR handheld monitor, look just above the centre of your view. Point either hand or controller at the bar. A mint dot shows where you are pointing. Pinch or pull a trigger to open the controls.

![Expanded Quest timeline with the playback range, scrub bar and frame controls](../images/quest-timeline.png)

- **Play / Pause** controls the Spaces playhead. The three numbers show the range start, current frame and range end.
- Hold a pinch or trigger and drag along the bar to scrub. Scrubbing pauses playback. Use **−1** and **+1** for precision or **Start** and **End** to jump.
- Select **Hide** to collapse the controls. Playback can continue with the bar closed.

With camera controls closed and recording stopped, use these Quest Touch shortcuts even when the timeline is collapsed.

| Button | Action |
| --- | --- |
| Click right stick | Play or pause |
| Click left stick | Pause at the start of the playback range |
| X / Y | Pause and step back / forward one frame |

During a take the recording controls the clock. Timeline commands become available again when you stop recording. Use **Animated scene** to see motion in the headset. If you expand the playback range beyond the transferred frames, choose **Update scene** in Spaces.

## Quest 3 AR and VR

Choose **Load scene** and wait for **Scene ready**. Keep the headset’s safety boundary enabled in a clear area.

| View | What you see |
| --- | --- |
| **AR environment → Room-tracked box** (default AR) | Look through the active Spaces camera inside a box anchored in your room. |
| **AR environment → Full scene** | The scene fills your view. Your room shows through gaps. |
| **VR camera → Full scene + frame** (default VR) | The same handheld camera frame in an immersive scene with its own background. |
| **VR camera → Handheld monitor** | A separate viewfinder you can hold and move independently of your head. |

Choose the view **before** entering AR or VR. **Stream desktop** sends a flat image, so it only offers the AR frame or VR monitor.

### Adjust the AR boundary

Select **Room-tracked box** under **AR environment**, then **Enter AR**. The box appears 1.3 metres ahead. It acts as a window into the scene, so you can see distant subjects and preview camera moves, zoom and lens shift. Moving its edges changes the visible area in the headset. The saved shot keeps its full frame.

**Grab an edge** with setup closed and recording stopped. Reach for an edge or point at it from a distance. When it lights up mint, hold the trigger or pinch. The held edge turns amber.

- **One edge** — drag to resize the two faces that meet at the edge. The opposite edge stays put.
- **Two edges** — grab another edge with your other hand. Move both hands together to reposition the box, turn them around each other to rotate it horizontally, or spread them apart to enlarge it. Bring them closer to shrink it.
- Release to leave the box in place. To move the scene separately, start a left-trigger drag away from the edges.

**Recenter** by facing the desired direction and holding the Meta button. When Quest Browser reports the reset, Spaces brings the box and scene together in front of you, keeping the size and rotation. If the browser misses the reset, press **A → Boundary → Recenter**.

![Boundary setup with Recenter, Reset box, Fit scene and Camera view](../images/quest-boundary.png)

Open **Controls → Boundary** for precise adjustments. **Show edges** controls the outline and edge grabs. Turning it off keeps the crop active.

| Command | Result |
| --- | --- |
| **Reset box** | Restore the default box in front of you and leave the scene in place. |
| **Fit scene** | Switch to a tabletop overview. The six sides cut through the geometry so you can inspect a section of the model. |
| **Camera view** | Return to the active camera’s starting pose and lens. Switching cameras also exits the tabletop overview. |

The box lasts for this session. It does not detect walls or replace the Quest safety boundary.

### Frame and record

The small caption above the frame shows the active camera name and Spaces timecode in hours, minutes, seconds and frames. It stays visible during recording. In handheld monitor mode, look above the monitor.

![Camera name, timecode and upper frame controls](../images/quest-camera.png)

1. Hold the controllers comfortably in front of you, even at waist height. The first tracked position centres the frame. To centre it again, point away from the buttons and tap the left trigger. With **Both controllers**, move the pair together to aim and raise one hand to roll. The controls rotate with the frame. Choose **Headset** to follow your gaze or either grip to aim with one hand.
2. Point at **REC** and pull a trigger or pinch. Select **STOP** to save. With camera controls closed, the right trigger away from the buttons is a shortcut for both actions. A red rim indicates recording. Squeeze the left grip to save a still pose.
3. **Hide frame** removes the outline while tracking continues. Select **Show frame** to restore it. In camera view, hold the right grip to magnify the view for inspection. This leaves the recorded focal length unchanged.

### Move during a take

Push the left stick to travel forward, back or sideways. Use the right stick to turn or change height. Both sticks keep working while you adjust settings.

Press **A** on the right controller or select **Controls** above the frame. The camera overlays disappear and the scene dims. Setup stays centred in your view even when you roll the controllers. Point either controller at **−** or **+** and pull the trigger. Hold to repeat a numeric adjustment. Move off the button or release to stop. Press **B** or select **Done** to close. With hand tracking, pinch to press a button.

![Quest camera controls with movement and turn speeds](../images/quest-lens.png)

**Move speed** sets travel and height sensitivity. **Turn speed** sets turning sensitivity. Each ranges from **0.1×** to **8×**. Try **0.25×** for a slow push in or **2×** to follow a vehicle. You can also set these under **Movement & camera mount** before entering AR or VR, or under **Tracking** on the desktop.

### Switch cameras and calibrate

Press **A** in AR or VR. Use **‹ Camera** and **Camera ›** to cycle through perspective cameras. In a framed view Spaces switches to the selected camera’s position, orientation and lens. The room-tracked box keeps its placement when you switch cameras. Cameras with an aim target, orthographic cameras and referenced cameras are unavailable for handheld tracking.

Select **+ New** to create a camera at the current framing, including the lens and mount, and start using it immediately. Stop recording before switching or creating cameras. You can stay in the headset.

Select **Calibrate** and hold the controllers level in a comfortable position for the two-second countdown. With a loaded scene and a camera frame this centres the frame. With the handheld monitor or a desktop stream it resets your aim to the starting camera direction. Your current position stays in place. Press **B** to close the controls.

### Position the full scene

Full-scene AR and VR start at the active Spaces 3D camera, including its position, tilt and roll. To use a different camera, choose it under **Start from** before pairing. Set **Units per metre** before entering AR to match your scene scale.

The lens affects the entire virtual scene. Changing focal length zooms the scene while the frame and buttons stay in place. In AR the real room stays visible through gaps.

- While idle, hold the left trigger or pinch with your left hand and drag the model. Add the right trigger or a second pinch to resize and rotate it with both hands. Release to leave it in place.
- While holding the left trigger, turn with the left stick or resize with the right stick. Squeeze a grip while holding the left trigger to fit the scene on a tabletop, about 80 cm across and 1.3 metres ahead.

Placement lasts for this session. It leaves the original scene unchanged.

### Lens settings

Press **A** to adjust the lens on Quest, or use **Virtual Camera → Lens** in Spaces.

Choose the aspect ratio and film back before recording. They stay fixed for the take. Select **Camera** on Quest or **Use camera** on the desktop to restore the source values. Saved takes keep their own format and leave the original camera unchanged.

| Setting | Effect |
| --- | --- |
| Focal length | Changes the field of view using the camera’s film back and resolution. |
| Focus distance | Sets the sharp plane in scene units, even with a miniature model. |
| F-stop | Choose a low number such as 1.8 for shallow focus. Zero disables blur. |
| Exposure | Brightens or darkens the AR or full-scene VR preview in EV. |
| Aspect ratio | Sets the frame shape. The longer pixel dimension stays the same. For example, 1920 × 1080 becomes 1080 × 1920 at 9:16. |
| Film back | Sets the camera aperture in millimetres. Choose a sensor such as Super 35 or full frame to change the field of view at the same focal length. |

With **Load scene**, Passthrough estimates depth of field from the virtual scene depth. Transparent objects and fine edges can look different in a final render. The take records motion and field of view over time. Focus distance, f-stop and preview EV are saved as single values when you stop.

Spaces converts the camera position and orientation back into scene coordinates, including when you turn the model or scale it down to tabletop size. Resizing the model in AR changes how far you travel per physical step. The Quest keeps the room view local. The saved take contains the virtual camera animation, with no passthrough video.

## Camera rigs

Open **Window → Virtual Camera → Camera rig**. Choose a preset and click **Create rig**. This creates ordinary USD transform groups and a perspective camera, selects it under **Start from**, and looks through it. You can scrub, animate and render the rig without pairing a device.

For a car shot, try the following.

1. Animate a vehicle. Select **Russian arm** and choose the car under **Mount on**. Use **Offset XYZ** for the mounting point in the car’s local coordinates. Set arm length, swing and elevation. Optionally select another vehicle under **Subject** and enable **Aim at subject**.
2. Create the rig. In the Outliner key the Swing group’s Y rotation, Elevation’s X rotation and Extension’s negative Z position. For instance, animate Z from −4 to −2 to retract the arm. Use the Head group for additional tilt, pan and roll.
3. Pair a phone or Quest. Disable **Track translation** to operate just the head, or leave it on to move inside the rig. **Horizon lock** compensates for roll while tracking. Set the first frame and record a take.
4. Select the saved take, then scrub. The take stores the local operator motion under the same head. Adjusting the arm affects all its takes. For an independent copy select the take under **Start from** and click **Bake start camera**. This samples the full scene timeline into a new world-space camera and leaves the rig intact.

| Preset | Starting behaviour |
|---|---|
| Free camera | Returns to the current view without creating groups |
| Camera cage | Rigid mount on a vehicle or any animated transform |
| Follower car | Samples a subject’s position and orientation with a time delay and local offset |
| Russian arm / Technocrane | Separate swing, elevation and telescoping extension groups |
| Dolly / Cable cam | Straight travel between offset and offset plus travel over the shot |
| Drone | Elevated travel with a downward tilt |
| Steadicam | Horizon lock and 180 ms tracking smoothing |
| Turntable | One orbit about the mount’s origin |

Distances use scene units and angles use degrees. **Travel XYZ** is relative to the mount. Edit the Platform position curves for a curved path or changes in speed. To combine a follower and crane, set a positive arm length on the follower. Use unscaled mounts for predictable physical distances.

**Mount on** follows its parent live. Follower delay and subject aim generate editable keys when you create the rig. Recreate those keys by creating a new rig after changing the subject path or the arm geometry. Sampled subject motion uses scene transforms before viewport-only effects such as terrain corrections. Baking samples the rendered camera pose and can take time on complex scenes. Sampled rigs and baking support up to 18,000 frames.

## Quest USB on macOS

This option uses Quest Browser on localhost through a USB cable. It needs no Wi-Fi or HTTPS certificate. The browser treats localhost as a secure context for WebXR.

Running `python install.py install --devices` checks for an existing Android Debug Bridge (ADB) on PATH, in Android SDK locations and in Homebrew. If missing, it downloads Google Platform Tools 36.0.2, checks the archive SHA-256 and installs only ADB, support libraries and notices under `~/.imageviewer/platform-tools`. Supported downloads cover Apple Silicon and Intel Macs, Windows and x86-64 Linux. The private copy does not change PATH. If the host is offline, Wi-Fi pairing remains available. Run `python install.py` from the viewer folder to retry or click **Pair Quest via USB** when back online.

1. Enable Developer Mode for your headset in the Meta Horizon app. Meta may require developer account verification.
2. Connect the Quest with a USB data cable. Put on the headset and allow USB debugging for your own Mac when prompted, which can happen on the first **Pair Quest via USB** click. If prompted during pairing, click **Pair Quest via USB** again after approval. Leave only the Quest connected as an Android device. For diagnostics with the private Mac copy, run `~/.imageviewer/platform-tools/36.0.2-darwin/adb devices`.
3. In a 3D scene, choose **Window → Virtual Camera**. Choose what to send under **Quest scene** and click **Pair Quest via USB**. The viewer forwards only the controller service and asks the headset to open it. If needed, open **http://localhost:9443** manually in Quest Browser.
4. Enter the six digits on the Mac, press **Connect**, choose a camera view, then select **Enter AR** or **Enter VR**. Keep the cable connected and clear of your feet. Click **Disconnect** when finished.

On subsequent sessions start at step 3. For the following commands substitute the full path above if using the private copy. If port 9443 is occupied, check `adb -d reverse --list`. Image Viewer will not overwrite an existing mapping. If an interrupted session left its own mapping behind, remove it with `adb -d reverse --remove tcp:9443`.

## Wi-Fi pairing

Connect both devices to the same trusted Wi-Fi. Quest WebXR and browser motion require [trusted HTTPS](#browser-setup). If Quest shows a certificate warning, use **Pair Quest via USB** until you have a trusted certificate. The iPhone ARKit app accepts the temporary certificate.

1. In 3D, open **Window → Virtual Camera**. Choose **Start from** and **Quest scene → Send**. Select **Monitor only** to keep geometry on the computer.
2. Click **Pair phone / Quest via Wi-Fi**. If prompted, select the computer’s Wi-Fi address and allow the local network connection in the firewall.
3. In Quest Browser, open the short address shown under **Quest Browser** and bookmark it. **Copy address** copies just the address. To skip typing it, connect a USB data cable, approve USB debugging and click **Open Wi-Fi page via USB**. Unplug once the page opens. Tracking uses Wi-Fi.
4. Enter the six-digit code on the headset and select **Connect**. Choose a camera view, then **Enter AR** or **Enter VR**.

![Quest Browser address and example pairing code in Spaces](../images/quest-wifi.png)

**Next time** click **Pair phone / Quest via Wi-Fi** in Spaces first. Keep the Quest tab open after disconnecting or reopen the bookmark. Enter the new code. If the address or port changes, update the bookmark.

**On a phone** expand **Phone QR code & private link** and scan the QR code or choose **Copy pairing link**. This link pairs immediately. Keep it and the code private. One device can connect per session. Pair within three minutes. After five incorrect codes, disconnect and pair again.

**Recording** — Set the playhead to the first frame and press **Recenter** with the device in the starting position. Try **Save pose** for one camera, or **Record take** and **Stop & save** for animation. Stay on this 3D tab until the take is saved. Disconnect before switching projects or rendering.

For a custom node install, install the extension requirements in ComfyUI’s Python environment and restart ComfyUI. The listener uses `cryptography>=41` for session certificates and OpenCV for QR codes. Leave ComfyUI bound to loopback and open it locally, for example on [localhost port 8188](http://127.0.0.1:8188/).

## iPhone with position and rotation

Open `ComfyUI-ImageViewer/vcam/ios/VirtualCamera.xcodeproj` on a Mac with Xcode. Select the VirtualCamera target, choose your development team under Signing & Capabilities, and give it a unique bundle identifier. Choose a connected ARKit-capable iPhone running iOS 16 or later, enable Developer Mode if prompted, then build and run. The project is source code and needs your signing identity.

In the app, scan the QR code or paste the entire pairing link. Allow camera and local network access. The app checks the server certificate against the fingerprint in the link. Walk slowly in a well-lit area with visible details. The phone transmits poses and controls. Its physical camera image stays on the phone. The preview is the computer’s 3D viewport. Rotating the interface recenters tracking. Moving the app into the background disconnects it.

## Browser setup

The temporary HTTPS service listens on the selected private IPv4 address. It only serves the controller, bundled Three.js and the pairing socket. The automatically generated certificate changes with each session. If a browser reports a certificate warning, set up a trusted certificate before using browser tracking.

Provide a PEM certificate chain and its private key through the environment that starts ComfyUI. For example, on macOS, with a certificate already trusted by the target device and issued for the Wi-Fi address or a local hostname:

```sh
export IMAGEVIEWER_VCAM_CERT="$HOME/.imageviewer/camera.crt"
export IMAGEVIEWER_VCAM_KEY="$HOME/.imageviewer/camera.key"
export IMAGEVIEWER_VCAM_PORT=9443
```

By default the service tries port 9443 and falls back to a temporary port if busy. A bookmark works while the address and port stay the same. Setting a port explicitly disables fallback. If using a DNS name, also set `IMAGEVIEWER_VCAM_HOST` to that hostname without a port. It must resolve to the selected address on the phone or headset. Otherwise the certificate must cover the selected IP address. Restart ComfyUI from that environment. Keep the key on the host. A guest Wi-Fi network or VPN may prevent local device connections. Restrict any firewall rule to your private network. Do not forward the port to the internet.

### Phone browser

Open the pairing link on the phone and turn it sideways. If the rotation prompt stays visible, turn off Portrait Orientation Lock in Control Center. The 16:9 viewfinder fills the available landscape space. Tap **Fit** to see the whole source image when its edges are cropped, or **Fill** to return. This only changes the phone preview. Tap **Lens** to show or hide focal length, focus and aperture.

Drag the **Move** and **Look** sticks together to travel and turn. Release either stick to center it. Use the arrows for height. For sensor control, tap **Motion** and grant orientation access. **Hold** freezes sensor orientation. Browser mode uses touch for translation even when motion tracking is on. The viewfinder is a compressed 480-pixel-wide preview at up to ten frames per second.

**Recenter** returns the camera to its position and direction at pairing. Hold the phone where you want neutral to be and tap the button. **Centered** confirms that the viewer applied the reset. On a moving rig this returns to the starting pose relative to the mount. During recording the reset becomes part of the take. Enabling Motion or changing screen orientation recalibrates without returning to the starting pose.

### Hide browser tabs on iPhone

Tap **⛶** for full screen. If Safari restricts page fullscreen, use its Home Screen web app mode.

1. With the controller open in Safari, tap **Share → Add to Home Screen**. Enable **Open as Web App** if offered and tap **Add**.
2. Finish any recording. In Image Viewer click **Disconnect**, then **Pair phone / Quest via Wi-Fi**.
3. Open **Virtual Camera** from the Home Screen and enter the new six-digit code. Pair on the Mac before opening the icon each time.

The icon opens the controller address without the previous pairing token. Keep the same host and port. If the address changes, add the current page again. Web app mode still needs a trusted HTTPS connection for Motion.

![Landscape browser viewfinder with Move and Look sticks](../images/virtual-camera-phone.png)

### Quest 3 handheld monitor in VR

1. In **Window → Virtual Camera**, choose the starting camera and set **Quest scene → Send** to **Animated scene**. Pair over USB or Wi-Fi.
2. In Quest Browser, select **Both controllers** and **Load scene**. Under **VR camera**, select **Handheld monitor**. Wait for **Scene ready**, select **Enter VR** and allow immersive VR. Keep the headset boundary enabled in a clear play area.
3. Hold both controllers or tracked hands in front of you, level and about 32 cm apart. The first pose sets the starting camera and neutral wrist angle. Use the left trigger to recenter.
4. Look around the scene with your head. Frame the shot with your hands. Move both together to move the camera, turn the pair to pan, tip both wrists to tilt, or lift one hand to roll. The monitor stays the same physical size when you spread your hands. Bring it closer to see it larger.
5. Keep both hands visible. If tracking drops, the monitor hides and the camera stops receiving poses. A gap over 1.5 seconds ends a take. Use controllers for the buttons and sticks below.

Choose **Headset** to film where you look, or **Left grip** or **Right grip** to use a single controller. In these modes the monitor faces you and can sit above one grip.

| Control | Action |
| --- | --- |
| Left trigger | Recenter |
| Right trigger | Start or stop recording when camera controls are closed |
| Left grip button | Save a camera pose |
| Left thumbstick | Move through the scene |
| Right thumbstick | Turn or change height |
| A / B | Open or close camera controls. Aim either controller at **−** or **+** and pull the trigger to adjust a setting. |
| Right grip button | When enabled, point and hold to translate a static object. Release to commit. |

#### Which monitor should I use?

- **Load scene** draws the monitor from the current pose on the headset each VR frame. Use it for responsive framing. Set **Smoothing (ms)** to **0** for direct tracking on the desktop too.
- **Stream desktop** streams the camera gate from Spaces. Choose it to check desktop shading, axis locks, horizon lock or the smoothed take. Encoding and transport add delay. The surrounding VR space stays empty.

Both use the shot’s aspect ratio and lens. A free perspective view uses the active pane. Use **Animated scene** to see motion in the VR world and on the local monitor. A static **Snapshot** requires pairing again to refresh.

Moving objects is limited to eligible unlocked, unparented primitives, meshes and models without animated position. It is disabled while recording. Undo the move in Image Viewer.

## Camera controls and takes

Recordings use the source camera’s name. For example, **Chase** produces **Chase_take001**, **Chase_take002** and so on. Recording from an existing take continues the same sequence. Open **Takes** to review them.

- **Units per metre** scales physical movement from 0.1 to 100 scene units per metre. Smoothing is in milliseconds. Use zero for direct tracking. The six axis locks constrain position and rotation independently.
- **Focal length** controls the lens. Focus distance and f-stop are static settings on the resulting camera, used by USD and Blender. Set f-stop to zero to disable depth of field. The streamed raster preview does not simulate focus blur.
- Set the timeline to **Loop** before recording to capture repeated takes. Recording uses the selected playback range or the full timeline. The first pass starts at the playhead if it is in range. Each wrap saves the completed take and starts another at the first frame of the range. **Stop & save** keeps the last partial pass. The shot length stays unchanged.
- Other playback modes record one continuous take and extend the shot when saved if needed. Recording uses the scene frame rate. Each take supports up to 18,000 frames. A tracking gap over 1.5 seconds ends the recording.
- Select a saved take to disconnect and look through its camera. Scrub or edit it in the Curve Editor. Save the USD scene to retain the cameras. The Blender export’s separate animation limits still apply.
