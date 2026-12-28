# Developer checks

`SOURCES` records the component commits. The root package registers the nodes, connector schemas and three web roots.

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
