# Integration trial

The import commit has six parents. The root file `SOURCES` lists the original
commit IDs. The five agent components match the agentY 1.42.0 manifest.
SZToolset was added at its local checkout revision. All component directories
retain their original names for imports, relative links and editable installs.

The root exports one node mapping. ComfyUI skips its V3 entry point for packages
with legacy mappings, so the root initializes the connector's schemas directly.
Three web roots preserve relative imports. The extra roots depend on ComfyUI's
EXTENSION_WEB_DIRS interface. Recheck this when updating ComfyUI.

## Build the searchable documentation

Run these commands from the repository root in a separate documentation environment. No frontend or Agent installation is needed for the site.

```sh
python -m pip install -r requirements-docs.txt
python -m mkdocs build --strict
python checks/check_docs.py
python -m mkdocs serve
```

Open the local address printed by MkDocs. The site uses the Markdown files in `docs/`. Edit those files directly, keep older component links pointing to them, and add new pages to `mkdocs.yml`. Generated files in `site/` stay out of Git.

## Verify installation

Run `python -m unittest discover -s checks` from the repository root. Tests use
temporary directories and a local Git upstream. Git LFS is needed for the
fast-forward test. The Agent dependency tests run separately with
`python -m unittest discover -s agentY/tests -p test_sync_deps.py`.

The [installer](install.md) verifies the tracked LUT manifest. When intentionally
updating those LFS assets, regenerate `checks/luts.sha256` from the staged
`git lfs ls-files -l` object IDs and paths, then run `python install.py check`.
Do not regenerate the manifest to resolve a damaged checkout.

## Reproduce the smoke test

From a clean ComfyUI source checkout with its Python dependencies and the Spaces
requirements installed, run the following command on Linux or macOS.

```sh
PYTHONPATH=. python /path/to/comfyui-spaces/checks/load_spaces.py
```

The test uses the real ComfyUI loader and an in-memory aiohttp app. It checks
63 nodes, the three sets of frontend assets and routes, and default OCIO processing.
The baseline host commit is f0c5e28. No web server or inference job is started.

## Before release

- Validate the full Agent dependency install and GPU setup on Linux, Windows
  and macOS. Replace the legacy release automation.
  Resolve the Comfy Registry identity before registry publication.
- Test saved workflows, host startup, MCP clients, and existing installations.
  Extend the duplicate check to renamed installs. Add backup, migration and rollback.
- Validate inline settings with a live Agent and the full ComfyUI dialog,
  including theme changes and persistence across restarts.
- Refresh screenshots and tutorial recordings that show standalone branding.
