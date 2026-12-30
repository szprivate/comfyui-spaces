// D2 aperture family. Regenerate the standalone SVGs with node checks/space_logos.mjs --write.
export const SPACE_COLORS = {
    "viewer": "#5b9bf0",
    "3d": "#79b84e",
    "matchmove": "#a5f254",
    "motion": "#a487ea",
    "comp": "#3bb8a6",
    "paint": "#e06c8c",
    "edit": "#e0a53c",
    "farm": "#8fa6c4",
};

const glyphs = {
    "viewer": '<path d="M30 50 Q50 26 70 50 Q50 74 30 50Z"/><circle cx="50" cy="50" r="6" fill="currentColor" stroke="none"/>',
    "3d": '<path d="M50 31 66 40.5V59.5L50 69 34 59.5V40.5ZM34 40.5 50 50 66 40.5 M50 50V69"/>',
    "matchmove": '<circle cx="50" cy="50" r="13"/><path d="M50 29V37M50 63V71M29 50H37M63 50H71"/>',
    "motion": '<circle cx="61" cy="50" r="10.5"/><path d="M34 42H46M28 50H43M34 58H46"/>',
    "comp": '<path d="M40 43 50 50 60 43M50 50V60"/><circle cx="36" cy="40" r="5.3"/><circle cx="64" cy="40" r="5.3"/><circle cx="50" cy="65" r="5.3"/>',
    "paint": '<path d="M46 50Q54 40 65 32C69 29 71 32 68 36Q61 47 52 55Q50 51 46 50Z"/><path fill="currentColor" stroke="none" d="M30 68C38 64 32 57 40 54C50 50 55 64 43 68Q37 70 30 68Z"/>',
    "edit": '<path d="M50 29V71"/><rect x="29" y="38" width="31" height="9" rx="2"/><rect x="40" y="53" width="31" height="9" rx="2"/>',
    "farm": '<g transform="translate(30 36)"><rect width="40" height="11" rx="3"/><path d="M26 5.5h.1M33 5.5h.1" stroke-width="4"/></g><g transform="translate(30 53)"><rect width="40" height="11" rx="3"/><path d="M26 5.5h.1M33 5.5h.1" stroke-width="4"/></g>',
};

const blade = "M1 50C1 28 16 9 36 3 C49 -1 61 10 70 27 C51 12 16 22 1 50Z";
// The second facet follows the blade's outer edge and half of its inner Bézier.
const facet = "M1 50C1 28 16 9 36 3 Q25 11 34 22.375 C21 26.5 8.5 36 1 50Z";
const pairs = [["viewer","farm"], ["paint","motion"], ["matchmove","edit"], ["comp","3d"]];

export function spaceColor(kind) {
    return SPACE_COLORS[kind] || "";
}

function aperture(color) {
    return pairs.map(([a, b], i) => {
        const second = color ? "" : `<path fill="${spaceColor(b)}" d="${facet}"/>`;
        return `<g transform="rotate(${i * 90} 50 50)"><path fill="${color || spaceColor(a)}" d="${blade}"/>${second}</g>`;
    }).join("");
}

export function spaceIconSvg(kind, size = 24) {
    const master = kind === "spaces";
    if (!master && !Object.hasOwn(glyphs, kind)) return "";
    const color = spaceColor(kind);
    const glyph = master ? "" : `<g stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none">${glyphs[kind]}</g>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">`
        + aperture(color) + (glyph ? `<g color="${color}">${glyph}</g>` : "") + "</svg>";
}

export const spacesLogoUrl = "data:image/svg+xml," + encodeURIComponent(spaceIconSvg("spaces", 64));

export function brandSpacesWindow(doc) {
    doc.title = "ComfyUI Spaces";
    const icon = doc.createElement("link");
    icon.rel = "icon";
    icon.href = spacesLogoUrl;
    doc.head.append(icon);
}

// The emoji the spaces' tab labels have carried in front of the name. The
// labels keep them (they are saved, and agentY reads them); the tab draws the
// icon in their place.
const SPACE_EMOJI = ["\u{1F5A5} ", "\u{1F5BC}️", "\u{1F5BC}", "✂️", "✂", "\u{1F58C}️", "\u{1F58C}", "\u{1F3AC}", "\u{1F39E}\u{FE0F}", "\u{1F39E}", "\u{1F9CA}"];

/** A space tab's label without the emoji in front of it. */
export function stripSpaceEmoji(label) {
    const s = String(label == null ? "" : label);
    for (const e of SPACE_EMOJI) if (s.startsWith(e)) return s.slice(e.length).replace(/^\s+/, "");
    return s;
}
