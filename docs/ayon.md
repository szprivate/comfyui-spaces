# Spaces for AYON

Launch **Spaces** from a task in AYON Launcher. The context button shows the project, folder and task. Spaces uses that context for History and output routing, even if the workflow contains an AYON node from another shot.

The **AYON** menu beside the context button opens AYON’s own tools. It appears only when you launch through AYON. The integration uses a local ComfyUI build and your Launcher login.

## Work on a shot

1. Close any running copy of Spaces. In AYON Launcher, choose the project, shot and task, then start **Spaces**.
2. Spaces opens the highest numbered JSON workfile available on this workstation for that task. If there is none, it opens a blank graph. Use **AYON → Workfiles** to open an earlier version.
3. Choose **AYON → Load asset**. In Loader, choose a published image, numbered image sequence or movie and select **Load into Spaces**. A Spaces Load node appears in the root graph with the resolved path and AYON representation ID.
4. Choose **AYON → Save next workflow version**. Spaces saves the active graph using the studio’s workfile template and registers the version with AYON. Keep using this command for each new version. Ordinary ComfyUI exports stay separate.
5. To switch tasks, save your work, quit Spaces and launch again from the new task. You can still change the relative output folder and output routing in the context editor.

## Publish

| To publish | In Spaces |
| --- | --- |
| A still, image sequence or video | Click one saved item in Viewer History, then choose **AYON → Publish History selection**. Temporary previews cannot be published. |
| The active workflow | Choose **AYON → Save and publish workflow**. This creates a new workfile version even if you cancel the publish. |

Check the task and file list in the confirmation dialog. In Publisher, review the product and version, run your studio’s validators and click **Publish**. Media uses the `render` product type and workflows use `workfile`. Publishing a workflow stores the graph JSON. Publish its media separately.

## Studio setup

This first version targets AYON Core 1.11.0+ and Applications 1.4.0+. Try it in a staging bundle and a test project before enabling it for artists.

1. [Install Spaces Desktop](install.md#spaces-desktop) on the workstation. Start the intended local ComfyUI build once, verify the Graph panel opens and quit Spaces. The addon reuses the last selected build.
2. Upload [spaces-0.1.0.zip](https://github.com/szprivate/comfyui-spaces/raw/standalone/ayon/package/spaces-0.1.0.zip) from `ayon/package/` to AYON Server under **Addons**. Add **Spaces 0.1.0** to the staging bundle. Use the outer ZIP as supplied. The client inside it runs under AYON Launcher.
3. In **Applications → Additional applications**, add a group with name `spaces`, label **Spaces** and host name `spaces`. Add a variant such as `desktop`. Enable the variant for the test project.
4. Set `SPACES_ROOT` in the application environment to the absolute path of the Spaces checkout. Set the variant executable to the installed Electron binary under that folder. Leave arguments empty. The launch hook starts the AYON host and passes it the task.
5. Configure a versioned workfile template for the `spaces` host with a JSON extension. Restart Launcher with the updated bundle and test the shot workflow above.

| Platform | Example SPACES_ROOT | Executable relative to SPACES_ROOT |
| --- | --- | --- |
| macOS | `/Users/artist/Apps/comfyui-spaces` | `desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron` |
| Windows | `C:\Apps\comfyui-spaces` | `desktop\node_modules\electron\dist\electron.exe` |
| Linux | `/opt/comfyui-spaces` | `desktop/node_modules/electron/dist/electron` |

For example, the macOS application environment can contain

```json
{
  "SPACES_ROOT": "/Users/artist/Apps/comfyui-spaces"
}
```

**Existing ComfyUI workfiles** need to be visible to AYON Workfiles for the selected task. If your template uses the host name, map Spaces to the existing ComfyUI work folder and naming pattern to pick up those versions. Use ComfyUI workflow JSON containing a `nodes` array. API prompts and Viewer History files are separate formats.

**Shared storage** must be mounted or synced before launch. The Loader references local files directly. For sequences, keep the frame number immediately before the extension, for example `plate.1001.exr`. Make sure the project paths are accessible to the selected ComfyUI build and allowed under **Engine settings → Workspace → Files & access**.

**Check the integration** by saving two versions on a test task, relaunching it and confirming that the second graph and the correct History return. Verify a loaded plate survives reopening, then publish a test render and check its version in Loader. Launch a second task and confirm it has its own History.

## Build the addon from source

From the repository root, run `python3 ayon/create_package.py` (Windows `py ayon/create_package.py`). This builds the server package with its embedded client using the Python standard library. The Spaces application stays installed separately on each workstation.
