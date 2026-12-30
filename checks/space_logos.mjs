// The docs and in-app marks are generated from the same artwork.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { SPACE_COLORS, spaceIconSvg } from "../ComfyUI-ImageViewer/js/imageViewer_spaceIcons.js";

const dir = new URL("../docs/logos/", import.meta.url);
const write = process.argv.includes("--write");
if (write) mkdirSync(dir, { recursive: true });
const master = spaceIconSvg("spaces");
assert.deepEqual([...master.matchAll(/fill="(#[\da-f]{6})"/g)].map(m => m[1]).sort(), Object.values(SPACE_COLORS).sort());

for (const name of ["spaces", ...Object.keys(SPACE_COLORS)]) {
    const path = new URL(name + ".svg", dir);
    const svg = spaceIconSvg(name, 512) + "\n";
    if (write) writeFileSync(path, svg);
    assert.equal(readFileSync(path, "utf8"), svg, `Regenerate ${name} with node checks/space_logos.mjs --write`);
}
