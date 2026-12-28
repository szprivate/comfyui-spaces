# Historical standalone release process

For the bundled checkout use [Spaces updates](../../docs/install.md#update-or-recover).

## Releases

agentY is five repositories that only work as a set. A release pins that set:

- every repository gets the tag `v<version>` and a GitHub release;
- each repository's **`main`** (`master` in agentY-core and ComfyUI-ImageViewer) and **`stable`** branch
  are moved to that commit;
- `release.toml` in agentY records the version and each sibling's commit;
- `requirements.lock` records the Python package versions it was tested with.
  The installers and the launcher install with it as constraints.

**Channels.** `update_channel` (Settings ▸ Updates, or `AGENTY_UPDATE_CHANNEL`):

| channel | follows | for |
|---|---|---|
| `stable` (default) | each repository's `stable` branch | everyone using agentY |
| `dev` | each repository's `dev` branch, every commit | working on agentY itself |

**Branches.** New work goes to `dev` first. `main` and `stable` only move when a
release is made, and a release always covers all five repositories under one
version number. The rules for coding agents are in `AGENTS.md` in each repository.

A stable machine never goes backwards: a checkout that is already past the
release is left where it is, and says so. If the repositories are not the
released set, the launcher prints one `[release]` line naming which.

**Rolling back.** `git checkout v1.0.0` in each repository, and start with
`-NoUpdate` / `--no-update`.

**Making a release** (from a `dev` machine, with every repository on its `dev`
branch, pushed, and the tests run):

```powershell
.venv\Scripts\python.exe scripts\make_release.py 1.1.0 --dry-run   # what it would do
.venv\Scripts\python.exe scripts\make_release.py 1.1.0             # do it
.venv\Scripts\python.exe scripts\make_release.py --show            # the current release
.venv\Scripts\python.exe scripts\make_release.py --check           # is this machine on it?
```

**From a cloud session**, which may push to `dev` but not push tags:
`.venv/bin/python scripts/make_release.py 1.1.0 --via-actions`. It stops after pushing
`release.toml` to agentY's `dev`, and the **Release** workflow
(`.github/workflows/release.yml`) does the rest on that push: tags, `main` / `master` and
`stable`, GitHub releases, for all five repositories. The workflow needs the repository
secret `RELEASE_TOKEN`, a fine-grained token with *Contents: read and write* on the five
repositories. `--via-actions` keeps the committed `requirements.lock` unless `--lock` is
given.
The workflow acts only on a `release.toml` that says `via = "actions"` (only
`--via-actions` writes it), so a release made on a dev machine is never tagged twice. Every
run first checks that the token can write to all five repositories, so a push that changes
only the workflow is a check that publishes nothing.

It releases each repository at the commit it has checked out, writes
`release.toml` and `requirements.lock`, tags, moves `main` and `stable`, and
creates the GitHub releases (needs the `gh` CLI).

Before any of that it checks what is committed, not what is on the disk:
`scripts/check_committed_tree.py --stack` exports each repository's HEAD with
`git archive`, compiles every `.py`, runs `node --check` on every `.js`/`.mjs`,
checks that agentY's skill folders are named (case included) as their skills,
and imports `src.pipeline` and `src.agenty_ui_server` against the exported
agentY-core. A working tree can hold the uncommitted half of a change that the
tests then pass on; v1.8.7–v1.8.10 shipped a `src/pipeline.py` that did not
parse that way. A failing check stops the release, `--dry-run` too.
`tests/test_committed_tree.py` runs the agentY part with the test suite.

**The Claude Code plugin.** agentY-mcp is also a Claude Code plugin (tools, skills,
agents, commands; audit in `docs/plugin_audit.md` there). Its `skills/` is a mirror of
agentY's `skills/`, made by `scripts/sync_plugin_skills.py` (host-only skills are listed
with a reason in `config/plugin_skills.json`; a shipped skill that names a tool the MCP
server lacks needs a note there, a test checks). A release does this first, for
`--dry-run` too (reported, nothing written): it syncs the skills, sets the plugin,
marketplace and `.mcpb` versions to the release version, refreshes the `.mcpb` tool list,
runs `claude plugin validate`, and commits and pushes that on agentY-mcp's branch before
tagging, so the tagged commit is the plugin as released. It refuses to start when
agentY-mcp has uncommitted changes in those files, and stops if the manifest is invalid.
Between releases, `scripts/sync_plugin_skills.py --check` says whether the plugin is
stale; agentY-mcp's tests fail on drift too.

Users set the plugin up with the installer's optional step "Set up agentY for Claude
Code" (off by default; it runs `claude plugin marketplace add <agentY-mcp>` and
`claude plugin install agenty@agentY`, or prints those two commands when the `claude`
CLI is not on PATH). The marketplace is the local checkout, read in place, so the
launcher's `git pull` of agentY-mcp updates the plugin.

**The tool layer's name.** The repository and folder are `agentY-core`; the
Python package inside is `agenty_core`. An install from before the rename is
moved over on its next start: the folder is renamed and a link is left under the
old name.
