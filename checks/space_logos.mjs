// The docs and in-app marks are generated from the same artwork.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { SPACE_COLORS, spaceIconSvg, standaloneLogo } from "../ComfyUI-ImageViewer/js/imageViewer_spaceIcons.js";

const dir = new URL("../docs/logos/", import.meta.url);
const write = process.argv.includes("--write");
if (write) mkdirSync(dir, { recursive: true });
const master = spaceIconSvg("spaces");
assert.equal(master.match(/fill="currentColor"/g)?.length, 4);
assert.doesNotMatch(master, /#[0-9a-f]{6}/i);

function asset(name, artwork, folder = dir) {
    const path = new URL(name + ".svg", folder);
    const svg = artwork + "\n";
    if (write) writeFileSync(path, svg);
    assert.equal(readFileSync(path, "utf8"), svg, `Regenerate ${name} with node checks/space_logos.mjs --write`);
}

asset("spaces", standaloneLogo(512));
asset("spaces-white", standaloneLogo(512, true));
for (const name of Object.keys(SPACE_COLORS)) asset(name, spaceIconSvg(name, 512));
// The Agent is served as its own ComfyUI extension, including on standalone installs.
asset("spaces-agent", spaceIconSvg("agent", 512), new URL("../agentY-comfyuiConnect/web/", import.meta.url));
